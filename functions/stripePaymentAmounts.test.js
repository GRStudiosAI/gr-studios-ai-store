import test from "node:test";
import assert from "node:assert/strict";

import {
    validatePurchasedLineItems
} from "./stripePaymentAmounts.js";

function fixture() {
    const intentId = "a".repeat(64);

    const item = {
        itemId: "product_test",
        category: "Music",
        stripeProductId: "prod_Example123",
        stripePriceId: "price_Example123",
        quantity: 2,
        unitAmount: 500,
        currency: "usd",
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null
    };

    const record = {
        version: 1,
        intentId,
        uid: "customer_test",
        expectedLiveMode: false,
        stripeCustomerId: "cus_Example123",
        stripeSessionId: "cs_test_Example123",
        status: "session_created",
        mode: "payment",
        currency: "usd",
        subtotal: 1000,
        requiresShipping: false,
        items: [item],

        parameters: {
            line_items: [{
                price: item.stripePriceId,
                quantity: item.quantity
            }]
        }
    };

    const session = {
        object: "checkout.session",
        id: record.stripeSessionId,
        customer: record.stripeCustomerId,
        livemode: false,
        client_reference_id: intentId,
        mode: "payment",
        currency: "usd",
        amount_subtotal: 1000,
        amount_total: 1000,

        metadata: {
            system: "store",
            uid: record.uid,
            checkoutIntentId: intentId
        },

        total_details: {
            amount_discount: 0,
            amount_tax: 0,
            amount_shipping: 0
        }
    };

    const price = {
        object: "price",
        id: item.stripePriceId,
        product: item.stripeProductId,
        livemode: false,
        currency: "usd",
        unit_amount: 500,
        type: "one_time",
        billing_scheme: "per_unit",
        custom_unit_amount: null,
        transform_quantity: null,
        tax_behavior: "exclusive",
        recurring: null,
        active: true
    };

    const line = {
        object: "item",
        id: "li_Example123",
        quantity: 2,
        currency: "usd",
        amount_subtotal: 1000,
        amount_discount: 0,
        amount_tax: 0,
        amount_total: 1000,
        price
    };

    const input = {
        record,
        session,
        lineItems: [line],
        inventoryComplete: true,
        expectedLiveMode: false
    };

    return {
        input,
        record,
        session,
        item,
        price,
        line
    };
}

const validate = validatePurchasedLineItems;

function reject(f) {
    assert.throws(
        () => validate(f.input),
        error => error.status === 409
    );
}

test("original purchased amounts verified", () => {
    const f = fixture();
    const result = validate(f.input);

    assert.equal(result.subtotal, 1000);
    assert.equal(result.total, 1000);
    assert.equal(result.totalQuantity, 2);
    assert.equal(result.lineItemsVerified, true);
    assert.equal(result.paymentVerified, false);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.ok(Object.isFrozen(result));
});

test("historical inactive Stripe price remains valid", () => {
    const f = fixture();

    f.price.active = false;

    assert.equal(
        validate(f.input).lineItemsVerified,
        true
    );
});

test("incomplete Stripe inventory rejected", () => {
    const f = fixture();

    f.input.inventoryComplete = false;

    reject(f);
});

test("missing purchased line rejected", () => {
    const f = fixture();

    f.input.lineItems = [];

    reject(f);
});

test("unexpected purchased line rejected", () => {
    const f = fixture();

    f.input.lineItems.push(
        structuredClone(f.line)
    );

    reject(f);
});

for (const [field, value] of [
    ["id", "price_Other123"],
    ["product", "prod_Other123"],
    ["currency", "eur"],
    ["unit_amount", 501],
    ["livemode", true],
    ["type", "recurring"],
    ["billing_scheme", "tiered"],
    ["custom_unit_amount", {}],
    ["transform_quantity", {}],
    ["tax_behavior", "inclusive"]
]) {
    test(`invalid Stripe price ${field}`, () => {
        const f = fixture();

        f.price[field] = value;

        reject(f);
    });
}

for (const [field, value] of [
    ["id", "../invalid"],
    ["quantity", 3],
    ["currency", "eur"],
    ["amount_subtotal", 999],
    ["amount_discount", -1],
    ["amount_discount", 1001],
    ["amount_tax", -1],
    ["amount_total", 999],
    ["amount_total", 1000.5]
]) {
    test(`invalid Stripe line ${field}`, () => {
        const f = fixture();

        f.line[field] = value;

        reject(f);
    });
}

for (const [field, value] of [
    ["category", "Membership"],
    ["category", "Donation"],
    ["quantity", 0],
    ["quantity", 100],
    ["unitAmount", 0],
    ["unitAmount", Number.MAX_SAFE_INTEGER],
    ["currency", "eur"],
    ["billingType", "membership"],
    ["billingInterval", "month"]
]) {
    test(`invalid stored item ${field}: ${value}`, () => {
        const f = fixture();

        f.item[field] = value;

        reject(f);
    });
}

for (const [field, value] of [
    ["id", "cs_test_Other123"],
    ["customer", "cus_Other123"],
    ["livemode", true],
    ["currency", "eur"],
    ["mode", "subscription"],
    ["amount_subtotal", 999],
    ["amount_total", 999],
    ["client_reference_id", "incorrect"],
    ["total_details", null]
]) {
    test(`invalid session ${field}`, () => {
        const f = fixture();

        f.session[field] = value;

        reject(f);
    });
}

test("stored parameter price mismatch rejected", () => {
    const f = fixture();

    f.record.parameters.line_items[0].price =
        "price_Other123";

    reject(f);
});

test("stored parameter quantity mismatch rejected", () => {
    const f = fixture();

    f.record.parameters.line_items[0].quantity = 3;

    reject(f);
});

test("discount arithmetic verified but review required", () => {
    const f = fixture();

    f.line.amount_discount = 100;
    f.line.amount_total = 900;

    f.session.total_details.amount_discount = 100;
    f.session.amount_total = 900;

    const result = validate(f.input);

    assert.equal(result.discount, 100);
    assert.equal(result.total, 900);
    assert.equal(
        result.additionalPricingReviewRequired,
        true
    );
    assert.equal(result.fulfillmentAuthorized, false);
});

test("discount summary mismatch rejected", () => {
    const f = fixture();

    f.session.total_details.amount_discount = 100;

    reject(f);
});

test("exclusive tax arithmetic verified", () => {
    const f = fixture();

    f.line.amount_tax = 80;
    f.line.amount_total = 1080;

    f.session.total_details.amount_tax = 80;
    f.session.amount_total = 1080;

    const result = validate(f.input);

    assert.equal(result.tax, 80);
    assert.equal(result.total, 1080);
    assert.equal(
        result.additionalPricingReviewRequired,
        true
    );
});

test("shipping charge requires merchandise checkout", () => {
    const f = fixture();

    f.session.total_details.amount_shipping = 100;
    f.session.amount_total = 1100;

    reject(f);
});

test("merchandise shipping arithmetic verified", () => {
    const f = fixture();

    f.item.category = "Merch";
    f.record.requiresShipping = true;

    f.session.total_details.amount_shipping = 100;
    f.session.amount_total = 1100;

    const result = validate(f.input);

    assert.equal(result.shipping, 100);
    assert.equal(result.total, 1100);
    assert.equal(
        result.additionalPricingReviewRequired,
        true
    );
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`recurring ${interval} purchased price`, () => {
        const f = fixture();

        f.record.mode = "subscription";
        f.session.mode = "subscription";

        f.item.billingType = "recurring";
        f.item.billingInterval = interval;
        f.item.billingIntervalCount = 1;

        f.price.type = "recurring";

        f.price.recurring = {
            interval,
            interval_count: 1,
            usage_type: "licensed"
        };

        const result = validate(f.input);

        assert.equal(result.recurringCount, 1);
        assert.equal(result.fulfillmentAuthorized, false);
    });
}

test("recurring interval mismatch rejected", () => {
    const f = fixture();

    f.record.mode = "subscription";
    f.session.mode = "subscription";

    f.item.billingType = "recurring";
    f.item.billingInterval = "month";
    f.item.billingIntervalCount = 1;

    f.price.type = "recurring";

    f.price.recurring = {
        interval: "year",
        interval_count: 1,
        usage_type: "licensed"
    };

    reject(f);
});

function mixedFixture() {
    const f = fixture();

    f.record.mode = "subscription";
    f.session.mode = "subscription";

    const recurringItem = {
        ...f.item,
        itemId: "product_second",
        stripeProductId: "prod_Second123",
        stripePriceId: "price_Second123",
        billingType: "recurring",
        billingInterval: "month",
        billingIntervalCount: 1
    };

    const recurringLine = {
        ...f.line,
        id: "li_Second123",

        price: {
            ...f.price,
            id: recurringItem.stripePriceId,
            product: recurringItem.stripeProductId,
            type: "recurring",

            recurring: {
                interval: "month",
                interval_count: 1,
                usage_type: "licensed"
            }
        }
    };

    f.record.items.push(recurringItem);

    f.record.parameters.line_items.push({
        price: recurringItem.stripePriceId,
        quantity: recurringItem.quantity
    });

    f.input.lineItems.push(recurringLine);

    f.record.subtotal = 2000;
    f.session.amount_subtotal = 2000;
    f.session.amount_total = 2000;

    return f;
}

test("mixed one-time and recurring cart verified", () => {
    const f = mixedFixture();

    const result = validate(f.input);

    assert.equal(result.total, 2000);
    assert.equal(result.oneTimeCount, 1);
    assert.equal(result.recurringCount, 1);
});

test("line-item order does not affect verification", () => {
    const f = mixedFixture();

    f.input.lineItems.reverse();

    assert.equal(
        validate(f.input).lineItemsVerified,
        true
    );
});

test("duplicate Stripe line identifier rejected", () => {
    const f = mixedFixture();

    f.input.lineItems[1].id =
        f.input.lineItems[0].id;

    reject(f);
});

test("duplicate stored price rejected", () => {
    const f = mixedFixture();

    f.record.items[1].stripePriceId =
        f.record.items[0].stripePriceId;

    reject(f);
});

test("duplicate stored product identifier rejected", () => {
    const f = mixedFixture();

    f.record.items[1].itemId =
        f.record.items[0].itemId;

    reject(f);
});

test("live environment remains isolated", () => {
    const f = fixture();

    f.input.expectedLiveMode = true;
    f.record.expectedLiveMode = true;
    f.session.livemode = true;
    f.price.livemode = true;

    f.record.stripeSessionId =
        "cs_live_Example123";

    f.session.id =
        f.record.stripeSessionId;

    assert.equal(
        validate(f.input).lineItemsVerified,
        true
    );
});

test("validation does not modify purchase snapshot", () => {
    const f = fixture();

    const before = JSON.stringify(f.input);

    validate(f.input);

    assert.equal(
        JSON.stringify(f.input),
        before
    );
});

test("private payment information not returned", () => {
    const f = fixture();

    f.item.downloadUrl =
        "https://example.com/private";

    const result = validate(f.input);

    for (const field of [
        "items",
        "lineItems",
        "downloadUrl",
        "metadata",
        "stripeCustomerId",
        "parameters"
    ]) {
        assert.equal(result[field], undefined);
    }
});