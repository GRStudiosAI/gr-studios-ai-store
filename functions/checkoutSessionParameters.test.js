import test from "node:test";
import assert from "node:assert/strict";
import {
    buildCheckoutSessionParameters
} from "./checkoutSessionParameters.js";

function product(overrides = {}) {
    return {
        kind: "product",
        itemId: "product1",
        stripePriceId: "price_test1",
        quantity: 1,
        unitAmount: 1000,
        currency: "usd",
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null,
        requiresShipping: false,
        ...overrides
    };
}

function fixture(items = [product()]) {
    return {
        billing: {
            uid: "customer-test",
            stripeCustomerId: "cus_test123"
        },
        intentId: "checkout_test_123456",
        verified: {
            catalog: {
                items,
                currency: "usd",
                subtotal: items.reduce(
                    (sum, item) =>
                        sum + item.unitAmount * item.quantity,
                    0
                ),
                mode: items.some(
                    item => item.billingType === "recurring"
                ) ? "subscription" : "payment",
                requiresShipping: items.some(
                    item => item.requiresShipping
                ),
                successUrl:
                    "https://store.grstudios.shop/?checkout=success",
                cancelUrl:
                    "https://store.grstudios.shop/"
            },
            lineItems: items.map(item => ({
                price: item.stripePriceId,
                quantity: item.quantity
            }))
        }
    };
}

function recurring(interval = "month", overrides = {}) {
    return product({
        billingType: "recurring",
        billingInterval: interval,
        billingIntervalCount: 1,
        ...overrides
    });
}

test("one-time payment parameters", () => {
    const result = buildCheckoutSessionParameters(fixture());

    assert.equal(result.mode, "payment");
    assert.equal(result.customer, "cus_test123");
    assert.equal(result.line_items[0].price, "price_test1");
    assert.equal(result.metadata.system, "store");
    assert.equal(result.metadata.uid, "customer-test");
    assert.equal(
        result.client_reference_id,
        "checkout_test_123456"
    );
    assert.deepEqual(
        result.payment_intent_data.metadata,
        result.metadata
    );
    assert.equal(result.subscription_data, undefined);
});

for (const interval of ["day", "week", "month", "year"]) {
    test(`recurring ${interval} parameters`, () => {
        const result = buildCheckoutSessionParameters(
            fixture([recurring(interval)])
        );

        assert.equal(result.mode, "subscription");
        assert.deepEqual(
            result.subscription_data.metadata,
            result.metadata
        );
        assert.equal(result.payment_intent_data, undefined);
    });
}

test("mixed one-time and recurring cart", () => {
    const result = buildCheckoutSessionParameters(
        fixture([
            product(),
            recurring("month", {
                itemId: "product2",
                stripePriceId: "price_test2"
            })
        ])
    );

    assert.equal(result.mode, "subscription");
    assert.equal(result.line_items.length, 2);
});

test("matching recurring intervals", () => {
    const result = buildCheckoutSessionParameters(
        fixture([
            recurring(),
            recurring("month", {
                itemId: "product2",
                stripePriceId: "price_test2"
            })
        ])
    );

    assert.equal(result.line_items.length, 2);
});

test("different recurring intervals rejected", () => {
    assert.throws(() => buildCheckoutSessionParameters(
        fixture([
            recurring("month"),
            recurring("year", {
                itemId: "product2",
                stripePriceId: "price_test2"
            })
        ])
    ));
});

const invalidCases = [
    ["missing verified catalog", f => delete f.verified.catalog],
    ["empty lines", f => f.verified.lineItems = []],
    ["incorrect price", f =>
        f.verified.lineItems[0].price = "price_wrong"],
    ["incorrect quantity", f =>
        f.verified.lineItems[0].quantity = 2],
    ["incorrect subtotal", f =>
        f.verified.catalog.subtotal = 1],
    ["incorrect mode", f =>
        f.verified.catalog.mode = "subscription"],
    ["invalid customer", f =>
        f.billing.stripeCustomerId = "invalid"],
    ["missing customer UID", f =>
        delete f.billing.uid],
    ["invalid intent", f => f.intentId = "bad"],
    ["foreign success URL", f =>
        f.verified.catalog.successUrl = "https://example.com"],
    ["foreign cancel URL", f =>
        f.verified.catalog.cancelUrl = "https://example.com"],
    ["donation item", f =>
        f.verified.catalog.items[0].kind = "donation"],
    ["membership item", f =>
        f.verified.catalog.items[0].kind = "subscription"],
    ["invalid currency", f =>
        f.verified.catalog.items[0].currency = "eur"],
    ["invalid amount", f =>
        f.verified.catalog.items[0].unitAmount = -100],
    ["invalid billing type", f =>
        f.verified.catalog.items[0].billingType = "unknown"],
    ["shipping mismatch", f =>
        f.verified.catalog.requiresShipping = true]
];

for (const [name, mutate] of invalidCases) {
    test(`rejects ${name}`, () => {
        const input = fixture();
        mutate(input);

        assert.throws(() =>
            buildCheckoutSessionParameters(input)
        );
    });
}

test("immutable session parameters", () => {
    const result = buildCheckoutSessionParameters(fixture());

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.line_items));
    assert.ok(Object.isFrozen(result.line_items[0]));
    assert.ok(Object.isFrozen(result.metadata));
});

test("subscription line limit enforced", () => {
    const items = Array.from({ length: 21 }, (_, index) =>
        recurring("month", {
            itemId: `product${index}`,
            stripePriceId: `price_test${index}`
        })
    );

    assert.throws(() =>
        buildCheckoutSessionParameters(fixture(items))
    );
});

test("duplicate product rejected", () => {
    assert.throws(() =>
        buildCheckoutSessionParameters(
            fixture([product(), product()])
        )
    );
});