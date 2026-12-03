import test from "node:test";
import assert from "node:assert/strict";

import {
    executePaymentIdentityAcquisition,
    acquirePaymentIdentity
} from "./stripePaymentIdentityAcquisition.js";

function fixture(recurring = false) {
    return {
        action: recurring
            ? "verify_persistent_payment_identity"
            : "prepare_transactional_fulfillment",
        eventId: "evt_Example123",
        livemode: false,
        mode: recurring ? "subscription" : "payment",
        intentId: "a".repeat(64),
        stripeSessionId: "cs_test_Example123",
        stripePaymentIntentId: "pi_Example123",
        stripeChargeId: "ch_Example123",
        stripeInvoiceId: recurring
            ? "in_Example123"
            : null,
        stripeSubscriptionId: recurring
            ? "sub_Example123"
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

function mockDatabase() {
    const records = new Map();

    let queue = Promise.resolve();
    let transactionCount = 0;
    let createCount = 0;

    const db = {
        collection(name) {
            assert.ok([
                "store_payment_events",
                "store_checkout_intents"
            ].includes(name));

            return {
                doc(id) {
                    return `${name}/${id}`;
                }
            };
        },

        runTransaction(callback) {
            transactionCount++;

            const operation = queue.then(async () => {
                const pending = new Map();

                let writing = false;

                const transaction = {
                    async get(reference) {
                        assert.equal(writing, false);

                        return {
                            exists: records.has(reference),
                            data: () => records.get(reference)
                        };
                    },

                    create(reference, data) {
                        writing = true;

                        if (
                            records.has(reference) ||
                            pending.has(reference)
                        ) {
                            throw new Error(
                                "Document already exists"
                            );
                        }

                        pending.set(reference, data);
                    }
                };

                const result = await callback(transaction);

                for (const [key, value] of pending) {
                    records.set(key, value);
                    createCount++;
                }

                return result;
            });

            queue = operation.catch(() => {});

            return operation;
        }
    };

    function seed(settlement) {
        records.set(
            `store_checkout_intents/${settlement.intentId}`,
            {
                version: 1,
                status: "session_created",
                intentId: settlement.intentId,
                stripeSessionId:
                    settlement.stripeSessionId,
                expectedLiveMode: settlement.livemode,
                mode: settlement.mode,
                currency: settlement.currency,
                subtotal: settlement.subtotal,
                sessionLockToken: null,
                sessionLockAcquiredAt: null
            }
        );
    }

    return {
        db,
        records,
        seed,
        get transactionCount() {
            return transactionCount;
        },
        get createCount() {
            return createCount;
        }
    };
}

function execute(f, settlement, expectedLiveMode = false) {
    return executePaymentIdentityAcquisition({
        db: f.db,
        settlement,
        expectedLiveMode
    });
}

function setup(recurring = false) {
    const f = mockDatabase();
    const settlement = fixture(recurring);

    f.seed(settlement);

    return { f, settlement };
}

function identityEntries(f) {
    return [...f.records.entries()].filter(
        ([key]) => key.startsWith(
            "store_payment_events/identity_v1_"
        )
    );
}

test("one-time payment creates three identity records", async () => {
    const { f, settlement } = setup();

    const result = await execute(f, settlement);

    assert.equal(result.identityCreated, true);
    assert.equal(result.persistenceCompleted, true);
    assert.equal(result.duplicatePayment, false);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.equal(f.createCount, 3);
    assert.equal(identityEntries(f).length, 3);
    assert.ok(Object.isFrozen(result));
});

test("recurring payment creates four identity records", async () => {
    const { f, settlement } = setup(true);

    const result = await execute(f, settlement);

    assert.equal(result.identityCreated, true);
    assert.equal(f.createCount, 4);
    assert.equal(identityEntries(f).length, 4);
    assert.equal(result.fulfillmentAuthorized, false);
});

test("duplicate delivery creates no additional records", async () => {
    const { f, settlement } = setup();

    await execute(f, settlement);

    const result = await execute(f, {
        ...settlement,
        eventId: "evt_Other123"
    });

    assert.equal(result.identityCreated, false);
    assert.equal(result.duplicatePayment, true);
    assert.equal(result.persistenceCompleted, true);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.equal(f.createCount, 3);
});

test("twenty concurrent one-time deliveries register once", async () => {
    const { f, settlement } = setup();

    const results = await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
            execute(f, {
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

    assert.equal(f.createCount, 3);

    assert.ok(
        results.every(
            r => r.fulfillmentAuthorized === false
        )
    );
});

test("twenty concurrent recurring deliveries register once", async () => {
    const { f, settlement } = setup(true);

    const results = await Promise.all(
        Array.from({ length: 20 }, () =>
            execute(f, settlement)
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

    assert.equal(f.createCount, 4);
});

for (const [name, changes] of [
    [
        "same payment with another checkout",
        {
            intentId: "b".repeat(64),
            stripeSessionId: "cs_test_Other123"
        }
    ],
    [
        "same charge with another payment",
        {
            stripePaymentIntentId: "pi_Other123"
        }
    ],
    [
        "same checkout with another payment and charge",
        {
            stripePaymentIntentId: "pi_Other123",
            stripeChargeId: "ch_Other123"
        }
    ],
    [
        "same payment with conflicting amount",
        {
            subtotal: 800,
            total: 800,
            amountReceived: 800
        }
    ]
]) {
    test(`rejects ${name}`, async () => {
        const { f, settlement } = setup();

        await execute(f, settlement);

        const changed = {
            ...settlement,
            ...changes
        };

        f.seed(changed);

        await assert.rejects(
            () => execute(f, changed),
            error => error.status === 409
        );

        assert.equal(f.createCount, 3);
    });
}

test("same invoice cannot register another payment", async () => {
    const { f, settlement } = setup(true);

    await execute(f, settlement);

    const changed = {
        ...settlement,
        intentId: "b".repeat(64),
        stripeSessionId: "cs_test_Other123",
        stripePaymentIntentId: "pi_Other123",
        stripeChargeId: "ch_Other123"
    };

    f.seed(changed);

    await assert.rejects(
        () => execute(f, changed),
        error => error.status === 409
    );

    assert.equal(f.createCount, 4);
});

test("partial identity records require reconciliation", async () => {
    const { f, settlement } = setup();

    await execute(f, settlement);

    const [key] = identityEntries(f)[0];

    f.records.delete(key);

    await assert.rejects(
        () => execute(f, settlement),
        error => error.status === 409
    );

    assert.equal(f.createCount, 3);
    assert.equal(identityEntries(f).length, 2);
});

test("conflicting stored fingerprint is rejected", async () => {
    const { f, settlement } = setup();

    await execute(f, settlement);

    const [key, value] = identityEntries(f)[0];

    f.records.set(key, {
        ...value,
        fingerprint: "invalid"
    });

    await assert.rejects(
        () => execute(f, settlement),
        error => error.status === 409
    );

    assert.equal(f.createCount, 3);
});

test("missing checkout record is rejected", async () => {
    const f = mockDatabase();

    await assert.rejects(
        () => execute(f, fixture()),
        error => error.status === 409
    );

    assert.equal(f.createCount, 0);
});

for (const [field, value] of [
    ["version", 2],
    ["status", "creating"],
    ["intentId", "invalid"],
    ["stripeSessionId", "cs_test_Other123"],
    ["expectedLiveMode", true],
    ["mode", "subscription"],
    ["currency", "eur"],
    ["subtotal", 999],
    ["sessionLockToken", "residual-lock"],
    ["sessionLockAcquiredAt", 123]
]) {
    test(`rejects changed checkout ${field}`, async () => {
        const { f, settlement } = setup();

        const key =
            `store_checkout_intents/${settlement.intentId}`;

        f.records.set(key, {
            ...f.records.get(key),
            [field]: value
        });

        await assert.rejects(
            () => execute(f, settlement),
            error => error.status === 409
        );

        assert.equal(f.createCount, 0);
    });
}

test("unverified payment rejected before transaction", async () => {
    const { f, settlement } = setup();

    settlement.paymentVerified = false;

    await assert.rejects(
        () => execute(f, settlement),
        error => error.status === 409
    );

    assert.equal(f.transactionCount, 0);
    assert.equal(f.createCount, 0);
});

test("maintenance blocks acquisition before transaction", async () => {
    const { f, settlement } = setup();

    await assert.rejects(
        () => acquirePaymentIdentity({
            db: f.db,
            settlement,
            expectedLiveMode: false
        }),
        error => error.status === 503
    );

    assert.equal(f.transactionCount, 0);
    assert.equal(f.createCount, 0);
});

test("database errors do not expose internal information", async () => {
    const { f, settlement } = setup();

    f.db.runTransaction = async () => {
        throw new Error("Private database information");
    };

    await assert.rejects(
        () => execute(f, settlement),
        error =>
            error.status === 503 &&
            !error.message.includes(
                "Private database information"
            )
    );

    assert.equal(f.createCount, 0);
});

test("historical records remain unchanged", async () => {
    const { f, settlement } = setup();

    const historical = {
        status: "completed",
        amount: 500
    };

    f.records.set(
        "store_payment_events/evt_Historical123",
        historical
    );

    const checkoutKey =
        `store_checkout_intents/${settlement.intentId}`;

    const before = structuredClone(
        f.records.get(checkoutKey)
    );

    await execute(f, settlement);

    assert.deepEqual(
        f.records.get(
            "store_payment_events/evt_Historical123"
        ),
        historical
    );

    assert.deepEqual(
        f.records.get(checkoutKey),
        before
    );
});

test("private credentials are never persisted", async () => {
    const { f, settlement } = setup();

    settlement.webhookSecret = "synthetic-secret";
    settlement.client_secret = "synthetic-client-secret";
    settlement.downloadUrl =
        "https://example.invalid/private";

    await execute(f, settlement);

    for (const [, record] of identityEntries(f)) {
        for (const field of [
            "webhookSecret",
            "client_secret",
            "downloadUrl",
            "rawBody",
            "signature",
            "eventId"
        ]) {
            assert.equal(record[field], undefined);
        }
    }
});

test("test and live identity records remain separate", async () => {
    const { f, settlement } = setup();

    await execute(f, settlement);

    const live = {
        ...settlement,
        intentId: "c".repeat(64),
        livemode: true,
        stripeSessionId: "cs_live_Example123"
    };

    f.seed(live);

    const result = await execute(f, live, true);

    assert.equal(result.identityCreated, true);
    assert.equal(f.createCount, 6);
    assert.equal(identityEntries(f).length, 6);
});