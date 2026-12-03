import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import {
    initializeApp,
    deleteApp
} from "firebase-admin/app";

import {
    getFirestore
} from "firebase-admin/firestore";

import {
    executePaymentIdentityAcquisition,
    acquirePaymentIdentity
} from "./stripePaymentIdentityAcquisition.js";

import {
    preparePersistentPaymentIdentity
} from "./stripePersistentPaymentIdentity.js";

const PROJECT = "demo-gr-store-security";

assert.equal(
    process.env.FIRESTORE_EMULATOR_HOST,
    "127.0.0.1:8089",
    "Local Firestore emulator required"
);

assert.ok(PROJECT.startsWith("demo-"));

const app = initializeApp(
    { projectId: PROJECT },
    "store-payment-identity-emulator"
);

const db = getFirestore(app);

after(async () => {
    await db.terminate();
    await deleteApp(app);
});

function fixture(recurring = false) {
    const suffix = randomBytes(12).toString("hex");

    return {
        action: recurring
            ? "verify_persistent_payment_identity"
            : "prepare_transactional_fulfillment",

        eventId: `evt_${suffix}`,
        livemode: false,
        mode: recurring ? "subscription" : "payment",
        intentId: randomBytes(32).toString("hex"),
        stripeSessionId: `cs_test_${suffix}`,
        stripePaymentIntentId: `pi_${suffix}`,
        stripeChargeId: `ch_${suffix}`,
        stripeInvoiceId: recurring
            ? `in_${suffix}`
            : null,
        stripeSubscriptionId: recurring
            ? `sub_${suffix}`
            : null,
        currency: "usd",
        subtotal: 500,
        total: 500,
        amountReceived: 500,
        sessionStatus: "complete",
        paymentStatus: "paid",
        ownershipVerified: true,
        lineItemsVerified: true,
        settlementVerified: true,
        paymentVerified: true,
        fulfillmentAuthorized: false
    };
}

async function seed(settlement) {
    await db.collection("store_checkout_intents")
        .doc(settlement.intentId)
        .create({
            version: 1,
            status: "session_created",
            intentId: settlement.intentId,
            stripeSessionId: settlement.stripeSessionId,
            expectedLiveMode: false,
            mode: settlement.mode,
            currency: settlement.currency,
            subtotal: settlement.subtotal,
            sessionLockToken: null,
            sessionLockAcquiredAt: null
        });
}

function execute(settlement) {
    return executePaymentIdentityAcquisition({
        db,
        settlement,
        expectedLiveMode: false
    });
}

function references(settlement) {
    const identity = preparePersistentPaymentIdentity({
        settlement,
        expectedLiveMode: false
    });

    const keys = [
        ["payment", identity.paymentIdentityId],
        ["charge", identity.chargeIdentityId],
        ["checkout", identity.checkoutIdentityId]
    ];

    if (identity.invoiceIdentityId !== null) {
        keys.push([
            "invoice",
            identity.invoiceIdentityId
        ]);
    }

    return keys.map(([kind, id]) =>
        db.collection("store_payment_events")
            .doc(`identity_v1_${kind}_${id}`)
    );
}

async function verifyRecords(settlement, expectedCount) {
    const refs = references(settlement);

    assert.equal(refs.length, expectedCount);

    const snapshots = await db.getAll(...refs);

    for (const snapshot of snapshots) {
        assert.equal(snapshot.exists, true);

        const record = snapshot.data();

        assert.equal(record.status, "identity_registered");
        assert.equal(record.livemode, false);
        assert.equal(record.amountReceived, 500);
        assert.ok(record.createdAt);
        assert.equal(record.webhookSecret, undefined);
        assert.equal(record.downloadUrl, undefined);
    }
}

test("one-time payment persists atomically", async () => {
    const settlement = fixture();

    await seed(settlement);

    const result = await execute(settlement);

    assert.equal(result.identityCreated, true);
    assert.equal(result.persistenceCompleted, true);
    assert.equal(result.fulfillmentAuthorized, false);

    await verifyRecords(settlement, 3);
});

test("initial recurring payment persists atomically", async () => {
    const settlement = fixture(true);

    await seed(settlement);

    const result = await execute(settlement);

    assert.equal(result.identityCreated, true);
    assert.equal(result.fulfillmentAuthorized, false);

    await verifyRecords(settlement, 4);
});

for (const recurring of [false, true]) {
    test(
        `20 concurrent ${recurring ? "recurring" : "one-time"} deliveries`,
        async () => {
            const settlement = fixture(recurring);

            await seed(settlement);

            const results = await Promise.all(
                Array.from({ length: 20 }, (_, index) =>
                    execute({
                        ...settlement,
                        eventId: `evt_Concurrent${index}`
                    })
                )
            );

            assert.equal(
                results.filter(r => r.identityCreated).length,
                1
            );

            assert.equal(
                results.filter(r => r.duplicatePayment).length,
                19
            );

            assert.ok(
                results.every(
                    r => r.fulfillmentAuthorized === false
                )
            );

            await verifyRecords(
                settlement,
                recurring ? 4 : 3
            );
        }
    );
}

test("duplicate delivery preserves original timestamps", async () => {
    const settlement = fixture();

    await seed(settlement);
    await execute(settlement);

    const refs = references(settlement);
    const before = await db.getAll(...refs);

    const result = await execute({
        ...settlement,
        eventId: "evt_Duplicate123"
    });

    const after = await db.getAll(...refs);

    assert.equal(result.duplicatePayment, true);

    for (let i = 0; i < before.length; i++) {
        assert.ok(
            before[i].data().createdAt.isEqual(
                after[i].data().createdAt
            )
        );

        assert.ok(
            before[i].updateTime.isEqual(
                after[i].updateTime
            )
        );
    }
});

test("conflicting checkout cannot reuse payment", async () => {
    const settlement = fixture();

    await seed(settlement);
    await execute(settlement);

    const changed = {
        ...settlement,
        intentId: randomBytes(32).toString("hex"),
        stripeSessionId: "cs_test_Conflicting123"
    };

    await seed(changed);

    await assert.rejects(
        () => execute(changed),
        error => error.status === 409
    );

    await verifyRecords(settlement, 3);

    const changedRefs = references(changed);

    assert.equal(
        (await changedRefs[2].get()).exists,
        false
    );
});

test("conflicting payment cannot reuse charge", async () => {
    const settlement = fixture();

    await seed(settlement);
    await execute(settlement);

    const changed = {
        ...settlement,
        stripePaymentIntentId: "pi_Conflicting123"
    };

    await assert.rejects(
        () => execute(changed),
        error => error.status === 409
    );

    assert.equal(
        (await references(changed)[0].get()).exists,
        false
    );

    await verifyRecords(settlement, 3);
});

test("conflicting payment cannot reuse invoice", async () => {
    const settlement = fixture(true);

    await seed(settlement);
    await execute(settlement);

    const changed = {
        ...fixture(true),
        stripeInvoiceId: settlement.stripeInvoiceId
    };

    await seed(changed);

    await assert.rejects(
        () => execute(changed),
        error => error.status === 409
    );

    const refs = references(changed);

    for (const reference of refs.slice(0, 3)) {
        assert.equal(
            (await reference.get()).exists,
            false
        );
    }

    await verifyRecords(settlement, 4);
});

test("partial identity cannot silently recover", async () => {
    const settlement = fixture();

    await seed(settlement);
    await execute(settlement);

    const refs = references(settlement);

    // Deliberately damage synthetic emulator data only.
    await refs[1].delete();

    await assert.rejects(
        () => execute(settlement),
        error => error.status === 409
    );

    assert.equal((await refs[0].get()).exists, true);
    assert.equal((await refs[1].get()).exists, false);
    assert.equal((await refs[2].get()).exists, true);
});

test("missing checkout creates no identities", async () => {
    const settlement = fixture();

    await assert.rejects(
        () => execute(settlement),
        error => error.status === 409
    );

    for (const reference of references(settlement)) {
        assert.equal(
            (await reference.get()).exists,
            false
        );
    }
});

test("unverified payment creates no identities", async () => {
    const settlement = fixture();

    await seed(settlement);

    await assert.rejects(
        () => execute({
            ...settlement,
            paymentVerified: false
        }),
        error => error.status === 409
    );

    for (const reference of references(settlement)) {
        assert.equal(
            (await reference.get()).exists,
            false
        );
    }
});

test("maintenance blocks payment persistence", async () => {
    const settlement = fixture();

    await seed(settlement);

    await assert.rejects(
        () => acquirePaymentIdentity({
            db,
            settlement,
            expectedLiveMode: false
        }),
        error => error.status === 503
    );

    for (const reference of references(settlement)) {
        assert.equal(
            (await reference.get()).exists,
            false
        );
    }
});

test("checkout record remains unchanged", async () => {
    const settlement = fixture();

    await seed(settlement);

    const reference = db
        .collection("store_checkout_intents")
        .doc(settlement.intentId);

    const before = await reference.get();

    await execute(settlement);

    const after = await reference.get();

    assert.deepEqual(before.data(), after.data());

    assert.ok(
        before.updateTime.isEqual(after.updateTime)
    );
});