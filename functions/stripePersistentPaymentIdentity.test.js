import test from "node:test";
import assert from "node:assert/strict";

import {
    preparePersistentPaymentIdentity
} from "./stripePersistentPaymentIdentity.js";

function fixture(recurring = false) {
    return {
        action: recurring
            ? "verify_persistent_payment_identity"
            : "prepare_transactional_fulfillment",

        eventId: "evt_Example123",
        eventType: "checkout.session.completed",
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

function prepare(settlement = fixture()) {
    return preparePersistentPaymentIdentity({
        settlement,
        expectedLiveMode: false
    });
}

function rejected(operation) {
    assert.throws(
        operation,
        error =>
            error.status === 409 &&
            error.message ===
                "Persistent payment identity verification failed"
    );
}

test("one-time payment identity", () => {
    const result = prepare();

    assert.equal(result.version, 1);
    assert.equal(result.mode, "payment");
    assert.equal(result.environment, "test");
    assert.equal(result.amountReceived, 500);
    assert.equal(result.invoiceIdentityId, null);
    assert.equal(result.identityPrepared, true);
    assert.equal(result.persistenceCompleted, false);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.ok(Object.isFrozen(result));

    for (const field of [
        "paymentIdentityId",
        "chargeIdentityId",
        "checkoutIdentityId",
        "fingerprint"
    ]) {
        assert.match(result[field], /^[a-f0-9]{64}$/);
    }
});

test("initial recurring product identity", () => {
    const result = prepare(fixture(true));

    assert.equal(result.mode, "subscription");
    assert.equal(
        result.stripeInvoiceId,
        "in_Example123"
    );

    assert.match(
        result.invoiceIdentityId,
        /^[a-f0-9]{64}$/
    );

    assert.equal(result.fulfillmentAuthorized, false);
});

test("duplicate webhook deliveries share identity", () => {
    const first = fixture();
    const second = fixture();

    second.eventId = "evt_Different123";
    second.eventType =
        "checkout.session.async_payment_succeeded";

    assert.deepEqual(
        prepare(first),
        prepare(second)
    );
});

test("different recurring event IDs share identity", () => {
    const first = fixture(true);
    const second = fixture(true);

    second.eventId = "evt_Duplicate123";

    assert.deepEqual(
        prepare(first),
        prepare(second)
    );
});

test("payment identity is independent of checkout ID", () => {
    const first = prepare();

    const changed = fixture();

    changed.intentId = "b".repeat(64);
    changed.stripeSessionId = "cs_test_Other123";

    const second = prepare(changed);

    assert.equal(
        first.paymentIdentityId,
        second.paymentIdentityId
    );

    assert.notEqual(
        first.checkoutIdentityId,
        second.checkoutIdentityId
    );

    assert.notEqual(
        first.fingerprint,
        second.fingerprint
    );
});

test("same charge has a stable duplicate-detection key", () => {
    const first = prepare();

    const changed = fixture();
    changed.stripePaymentIntentId = "pi_Other123";

    const second = prepare(changed);

    assert.equal(
        first.chargeIdentityId,
        second.chargeIdentityId
    );

    assert.notEqual(
        first.paymentIdentityId,
        second.paymentIdentityId
    );
});

test("same invoice has a stable duplicate-detection key", () => {
    const first = prepare(fixture(true));

    const changed = fixture(true);

    changed.stripePaymentIntentId = "pi_Other123";
    changed.stripeChargeId = "ch_Other123";

    const second = prepare(changed);

    assert.equal(
        first.invoiceIdentityId,
        second.invoiceIdentityId
    );

    assert.notEqual(
        first.paymentIdentityId,
        second.paymentIdentityId
    );
});

test("same checkout cannot hide a different payment", () => {
    const first = prepare();

    const changed = fixture();
    changed.stripePaymentIntentId = "pi_Other123";
    changed.stripeChargeId = "ch_Other123";

    const second = prepare(changed);

    assert.equal(
        first.checkoutIdentityId,
        second.checkoutIdentityId
    );

    assert.notEqual(
        first.fingerprint,
        second.fingerprint
    );
});

test("test and live payment identities are isolated", () => {
    const first = prepare();

    const live = fixture();
    live.livemode = true;
    live.stripeSessionId = "cs_live_Example123";

    const second = preparePersistentPaymentIdentity({
        settlement: live,
        expectedLiveMode: true
    });

    assert.notEqual(
        first.paymentIdentityId,
        second.paymentIdentityId
    );

    assert.notEqual(
        first.chargeIdentityId,
        second.chargeIdentityId
    );

    assert.notEqual(
        first.checkoutIdentityId,
        second.checkoutIdentityId
    );
});

test("amount changes produce a different fingerprint", () => {
    const first = prepare();

    const changed = fixture();

    changed.amountReceived = 800;
    changed.subtotal = 800;
    changed.total = 800;

    const second = prepare(changed);

    assert.equal(
        first.paymentIdentityId,
        second.paymentIdentityId
    );

    assert.notEqual(
        first.fingerprint,
        second.fingerprint
    );
});

for (const [field, value] of [
    ["ownershipVerified", false],
    ["lineItemsVerified", false],
    ["settlementVerified", false],
    ["paymentVerified", false],
    ["fulfillmentAuthorized", true],
    ["livemode", true],
    ["currency", "eur"],
    ["amountReceived", 0],
    ["amountReceived", -1],
    ["amountReceived", 1.5],
    ["amountReceived", Number.MAX_SAFE_INTEGER + 1],
    ["amountReceived", 499],
    ["subtotal", 499],
    ["total", 499],
    ["sessionStatus", "open"],
    ["sessionStatus", "expired"],
    ["paymentStatus", "unpaid"],
    ["paymentStatus", "no_payment_required"],
    ["intentId", "invalid"],
    ["stripeSessionId", "cs_live_Example123"],
    ["stripeSessionId", "invalid"],
    ["stripePaymentIntentId", "invalid"],
    ["stripeChargeId", "invalid"],
    ["stripeChargeId", null],
    ["mode", "setup"],
    ["action", "ignore_unrelated_checkout"],
    ["action", "await_payment_settlement"],
    ["stripeInvoiceId", "in_Unexpected123"],
    ["stripeSubscriptionId", "sub_Unexpected123"]
]) {
    test(`rejects ${field}: ${String(value)}`, () => {
        const settlement = fixture();
        settlement[field] = value;

        rejected(() => prepare(settlement));
    });
}

for (const field of [
    "stripeInvoiceId",
    "stripeSubscriptionId"
]) {
    test(`recurring payment requires ${field}`, () => {
        const settlement = fixture(true);
        settlement[field] = null;

        rejected(() => prepare(settlement));
    });
}

test("recurring settlement requires correct action", () => {
    const settlement = fixture(true);

    settlement.action =
        "prepare_transactional_fulfillment";

    rejected(() => prepare(settlement));
});

test("explicit environment is required", () => {
    rejected(() =>
        preparePersistentPaymentIdentity({
            settlement: fixture()
        })
    );
});

test("missing settlement is rejected", () => {
    rejected(() =>
        preparePersistentPaymentIdentity({
            expectedLiveMode: false
        })
    );
});

test("private data is not copied into identity", () => {
    const settlement = {
        ...fixture(),
        uid: "private-user",
        metadata: { system: "store" },
        webhookSecret: "synthetic-secret",
        client_secret: "synthetic-client-secret",
        downloadUrl: "https://example.invalid/private",
        rawBody: Buffer.from("mock"),
        signature: "mock-signature"
    };

    const result = prepare(settlement);

    for (const field of [
        "uid",
        "metadata",
        "webhookSecret",
        "client_secret",
        "downloadUrl",
        "rawBody",
        "signature",
        "eventId",
        "eventType"
    ]) {
        assert.equal(result[field], undefined);
    }
});

test("settlement input remains unchanged", () => {
    const settlement = fixture(true);
    const before = structuredClone(settlement);

    Object.freeze(settlement);

    prepare(settlement);

    assert.deepEqual(settlement, before);
});