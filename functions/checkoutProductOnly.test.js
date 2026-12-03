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

function rejected(body) {
    assert.throws(
        () => validateCheckoutRequest(body),
        error => error.status === 400
    );
}

test("Regular product checkout accepted", () => {
    const result = validateCheckoutRequest({
        kind: "product",
        itemId: "product_123"
    });

    assert.equal(result.kind, "product");
    assert.equal(result.itemId, "product_123");
    assert.equal(result.quantity, 1);
});

test("Regular cart checkout accepted", () => {
    const result = validateCheckoutRequest({
        kind: "cart",
        items: [
            { itemId: "product_123", quantity: 2 },
            { itemId: "product_456", quantity: 1 }
        ]
    });

    assert.equal(result.kind, "cart");
    assert.equal(result.items.length, 2);
});

for (const amount of [5, 10, 25, 50, 100]) {
    test("Legacy donation denied: " + amount, () => {
        rejected({
            kind: "donation",
            donationAmount: amount
        });
    });
}

for (const kind of [
    "subscription",
    "membership",
    "vip",
    "recurring",
    "donate"
]) {
    test("Unsupported checkout denied: " + kind, () => {
        rejected({
            kind,
            itemId: "product_123"
        });
    });
}

test("Donation field cannot enter product checkout", () => {
    rejected({
        kind: "product",
        itemId: "product_123",
        donationAmount: 25
    });
});

test("Recurring field cannot enter product checkout", () => {
    rejected({
        kind: "product",
        itemId: "product_123",
        isRecurring: true
    });
});

test("Subscription mode cannot enter product checkout", () => {
    rejected({
        kind: "product",
        itemId: "product_123",
        mode: "subscription"
    });
});

test("Client supplied amount denied", () => {
    rejected({
        kind: "product",
        itemId: "product_123",
        amount: 1
    });
});

test("Client supplied Stripe price denied", () => {
    rejected({
        kind: "product",
        itemId: "product_123",
        priceId: "price_123"
    });
});

test("Donation cannot enter cart item fields", () => {
    rejected({
        kind: "cart",
        items: [{
            itemId: "product_123",
            quantity: 1,
            donationAmount: 25
        }]
    });
});

test("Subscription cannot enter cart item fields", () => {
    rejected({
        kind: "cart",
        items: [{
            itemId: "product_123",
            quantity: 1,
            kind: "subscription"
        }]
    });
});

test("Payment maintenance preserved", () => {
    for (const enabled of Object.values(
        getPaymentAvailability()
    )) {
        assert.equal(enabled, false);
    }
});

console.log("Product-only checkout tests passed: " + passed + "/20");
