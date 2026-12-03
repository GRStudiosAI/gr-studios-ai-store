import assert from "node:assert/strict";

import {
    validateCheckoutRequest
} from "./checkoutValidation.js";

import {
    getPaymentAvailability
} from "./paymentMaintenance.js";

let passed = 0;

function test(name, callback) {
    callback();
    passed++;
    console.log("[PASS] " + name);
}

function reject(body) {
    assert.throws(
        () => validateCheckoutRequest(body),
        error => error.status === 400
    );
}

const product = {
    kind: "product",
    itemId: "product_123"
};

const cartItem = {
    itemId: "product_123",
    quantity: 1
};

test("Default product selection preserved", () => {
    const result = validateCheckoutRequest(product);

    assert.equal(result.itemId, "product_123");
    assert.equal(result.quantity, 1);
    assert.equal(
        Object.hasOwn(result, "billingOptionId"),
        false
    );
});

test("Explicit product billing option accepted", () => {
    const result = validateCheckoutRequest({
        ...product,
        billingOptionId: "price_123"
    });

    assert.equal(result.billingOptionId, "price_123");
    assert.equal(result.kind, "product");
});

test("Default cart selection preserved", () => {
    const result = validateCheckoutRequest({
        kind: "cart",
        items: [cartItem]
    });

    assert.deepEqual(result.items, [cartItem]);
});

test("Explicit cart billing option accepted", () => {
    const result = validateCheckoutRequest({
        kind: "cart",
        items: [{
            ...cartItem,
            billingOptionId: "price_456"
        }]
    });

    assert.equal(
        result.items[0].billingOptionId,
        "price_456"
    );
});

test("Independent product billing options preserved", () => {
    const result = validateCheckoutRequest({
        kind: "cart",
        items: [
            {
                itemId: "product_123",
                quantity: 1,
                billingOptionId: "price_123"
            },
            {
                itemId: "product_456",
                quantity: 2,
                billingOptionId: "price_456"
            }
        ]
    });

    assert.equal(
        result.items[0].billingOptionId,
        "price_123"
    );

    assert.equal(
        result.items[1].billingOptionId,
        "price_456"
    );
});

for (const value of [
    null,
    undefined,
    "",
    123,
    true,
    {},
    [],
    "prod_123",
    "price_",
    "price_123 ",
    " price_123",
    "price_../users",
    "price_123/456",
    "price_123\n",
    "price_" + "a".repeat(129)
]) {
    test(
        "Invalid product billing option denied: " +
        JSON.stringify(value),
        () => reject({
            ...product,
            billingOptionId: value
        })
    );

    test(
        "Invalid cart billing option denied: " +
        JSON.stringify(value),
        () => reject({
            kind: "cart",
            items: [{
                ...cartItem,
                billingOptionId: value
            }]
        })
    );
}

for (const field of [
    "amount",
    "price",
    "priceId",
    "stripePriceId",
    "currency",
    "mode",
    "billingType",
    "billingInterval",
    "billingIntervalCount",
    "interval",
    "intervalCount",
    "isRecurring",
    "isMembership",
    "isVIP",
    "grantVIP",
    "donationAmount",
    "downloadUrl"
]) {
    test("Untrusted product field denied: " + field, () => {
        reject({
            ...product,
            billingOptionId: "price_123",
            [field]: "untrusted"
        });
    });

    test("Untrusted cart field denied: " + field, () => {
        reject({
            kind: "cart",
            items: [{
                ...cartItem,
                billingOptionId: "price_123",
                [field]: "untrusted"
            }]
        });
    });
}

for (const kind of [
    "subscription",
    "membership",
    "vip",
    "donation",
    "recurring"
]) {
    test("Legacy checkout type denied: " + kind, () => {
        reject({
            kind,
            itemId: "product_123",
            billingOptionId: "price_123"
        });
    });
}

test("Duplicate product cannot bypass cart restrictions", () => {
    reject({
        kind: "cart",
        items: [
            {
                ...cartItem,
                billingOptionId: "price_123"
            },
            {
                ...cartItem,
                billingOptionId: "price_456"
            }
        ]
    });
});

test("Cart-level billing option denied", () => {
    reject({
        kind: "cart",
        items: [cartItem],
        billingOptionId: "price_123"
    });
});

test("Validated billing option request immutable", () => {
    const result = validateCheckoutRequest({
        ...product,
        billingOptionId: "price_123"
    });

    assert.equal(Object.isFrozen(result), true);
});

test("Validated cart billing option immutable", () => {
    const result = validateCheckoutRequest({
        kind: "cart",
        items: [{
            ...cartItem,
            billingOptionId: "price_123"
        }]
    });

    assert.equal(Object.isFrozen(result.items), true);
    assert.equal(Object.isFrozen(result.items[0]), true);
});

test("Payment maintenance preserved", () => {
    const availability = getPaymentAvailability();

    assert.deepEqual(
        Object.keys(availability).sort(),
        [
            "billingPortal",
            "checkout",
            "shipping",
            "webhookProcessing"
        ]
    );

    for (const enabled of Object.values(availability)) {
        assert.equal(enabled, false);
    }
});

console.log(
    "\nBilling option request tests passed: " + passed
);
