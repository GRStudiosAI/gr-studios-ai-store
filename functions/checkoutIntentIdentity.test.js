import test from "node:test";
import assert from "node:assert/strict";

import {
    prepareCheckoutIntentIdentity
} from "./checkoutIntentIdentity.js";

function fixture() {
    const item = {
        kind: "product",
        itemId: "product_test",
        name: "Test product",
        category: "Music",
        quantity: 1,
        unitAmount: 500,
        currency: "usd",
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null,
        stripeProductId: "prod_Test123",
        stripePriceId: "price_Test123",
        hasDownload: true,
        storageCapacityGB: null,
        requiresShipping: false
    };

    return {
        requestId: "request_test_123456789",
        expectedLiveMode: false,
        billing: {
            uid: "customer_test",
            stripeCustomerId: "cus_Test123"
        },
        verified: {
            catalog: {
                kind: "product",
                mode: "payment",
                currency: "usd",
                subtotal: 500,
                items: [item],
                requiresShipping: false,
                successUrl:
                    "https://store.grstudios.shop/?checkout=success",
                cancelUrl:
                    "https://store.grstudios.shop/"
            },
            lineItems: [{
                price: "price_Test123",
                quantity: 1
            }]
        }
    };
}

const prepare = prepareCheckoutIntentIdentity;

test("identity is deterministic", () => {
    assert.deepEqual(
        prepare(fixture()),
        prepare(fixture())
    );
});

test("identity uses SHA-256", () => {
    const result = prepare(fixture());

    assert.match(
        result.intentId,
        /^[a-f0-9]{64}$/
    );

    assert.match(
        result.fingerprint,
        /^[a-f0-9]{64}$/
    );
});

test("idempotency key is deterministic", () => {
    const result = prepare(fixture());

    assert.equal(
        result.idempotencyKey,
        `store-checkout-v1-${result.intentId}`
    );
});

test("different request creates separate intent", () => {
    const input = fixture();
    const original = prepare(input);

    input.requestId = "different_request_123456";

    const changed = prepare(input);

    assert.notEqual(
        original.intentId,
        changed.intentId
    );

    assert.notEqual(
        original.idempotencyKey,
        changed.idempotencyKey
    );
});

test("different customer creates separate intent", () => {
    const input = fixture();
    const original = prepare(input);

    input.billing.uid = "another_customer";

    assert.notEqual(
        original.intentId,
        prepare(input).intentId
    );
});

test("live and test identities are isolated", () => {
    const input = fixture();
    const original = prepare(input);

    input.expectedLiveMode = true;

    assert.notEqual(
        original.intentId,
        prepare(input).intentId
    );
});

test("price changes preserve identity but change fingerprint", () => {
    const input = fixture();
    const original = prepare(input);

    input.verified.catalog.items[0].unitAmount = 700;
    input.verified.catalog.subtotal = 700;

    const changed = prepare(input);

    assert.equal(
        original.intentId,
        changed.intentId
    );

    assert.notEqual(
        original.fingerprint,
        changed.fingerprint
    );
});

test("quantity changes alter fingerprint", () => {
    const input = fixture();
    const original = prepare(input);

    input.verified.catalog.items[0].quantity = 2;
    input.verified.lineItems[0].quantity = 2;
    input.verified.catalog.subtotal = 1000;

    assert.notEqual(
        original.fingerprint,
        prepare(input).fingerprint
    );
});

test("billing customer changes alter fingerprint", () => {
    const input = fixture();
    const original = prepare(input);

    input.billing.stripeCustomerId = "cus_Other123";

    const changed = prepare(input);

    assert.equal(
        original.intentId,
        changed.intentId
    );

    assert.notEqual(
        original.fingerprint,
        changed.fingerprint
    );
});

test("selected Stripe price changes alter fingerprint", () => {
    const input = fixture();
    const original = prepare(input);

    input.verified.catalog.items[0].stripePriceId =
        "price_Other123";

    input.verified.lineItems[0].price =
        "price_Other123";

    assert.notEqual(
        original.fingerprint,
        prepare(input).fingerprint
    );
});

test("fulfillment changes alter fingerprint", () => {
    const input = fixture();
    const original = prepare(input);

    input.verified.catalog.items[0].hasDownload = false;

    assert.notEqual(
        original.fingerprint,
        prepare(input).fingerprint
    );
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`supports recurring ${interval} billing`, () => {
        const input = fixture();
        const original = prepare(input);
        const item = input.verified.catalog.items[0];

        item.billingType = "recurring";
        item.billingInterval = interval;
        item.billingIntervalCount = 1;

        input.verified.catalog.mode = "subscription";

        const changed = prepare(input);

        assert.equal(
            original.intentId,
            changed.intentId
        );

        assert.notEqual(
            original.fingerprint,
            changed.fingerprint
        );
    });
}

for (const invalid of [
    undefined,
    null,
    "",
    "short",
    "../invalid/request",
    "x".repeat(129),
    123
]) {
    test(`rejects invalid request ID: ${String(invalid)}`, () => {
        const input = fixture();
        input.requestId = invalid;

        assert.throws(() => prepare(input));
    });
}

test("rejects missing payment environment", () => {
    const input = fixture();

    delete input.expectedLiveMode;

    assert.throws(() => prepare(input));
});

test("rejects invalid customer identity", () => {
    const input = fixture();

    input.billing.uid = "";

    assert.throws(() => prepare(input));
});

test("rejects mismatched verified price", () => {
    const input = fixture();

    input.verified.lineItems[0].price =
        "price_Mismatch123";

    assert.throws(() => prepare(input));
});

test("rejects mismatched subtotal", () => {
    const input = fixture();

    input.verified.catalog.subtotal = 1;

    assert.throws(() => prepare(input));
});

test("identity result is immutable", () => {
    assert.equal(
        Object.isFrozen(prepare(fixture())),
        true
    );
});

test("identity excludes private fulfillment links", () => {
    const input = fixture();

    input.verified.catalog.items[0].downloadUrl =
        "https://example.com/private";

    const result = prepare(input);

    assert.equal(
        JSON.stringify(result).includes(
            "https://example.com/private"
        ),
        false
    );
});

test("idempotency key does not expose customer UID", () => {
    const input = fixture();

    assert.equal(
        prepare(input).idempotencyKey.includes(
            input.billing.uid
        ),
        false
    );
});