import assert from "node:assert/strict";

import {
    validateCheckoutRequest
} from "./checkoutValidation.js";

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

const subscription = {
    kind: "subscription",
    itemId: "plan_123"
};

const cart = {
    kind: "cart",
    items: [
        { itemId: "product_123", quantity: 2 },
        { itemId: "product_456", quantity: 3 }
    ]
};

test("Product checkout accepted", () => {
    const result = validateCheckoutRequest(product);
    assert.equal(result.itemId, "product_123");
    assert.equal(result.quantity, 1);
});

test("Subscription checkout denied", () => {
    reject(subscription);
});

for (const amount of [5, 10, 25, 50, 100]) {
    test("Legacy donation denied: $" + amount, () => {
        reject({
            kind: "donation",
            donationAmount: amount
        });
    });
}

test("Shopping cart accepted", () => {
    assert.deepEqual(
        validateCheckoutRequest(cart).items,
        cart.items
    );
});

test("Default return URLs preserved", () => {
    const result = validateCheckoutRequest(product);

    assert.equal(
        result.successUrl,
        "https://store.grstudios.shop/?checkout=success"
    );

    assert.equal(
        result.cancelUrl,
        "https://store.grstudios.shop/"
    );
});

test("Same-origin return URL accepted", () => {
    const url = "https://store.grstudios.shop/account";

    assert.equal(
        validateCheckoutRequest({
            ...product,
            cancelUrl: url
        }).cancelUrl,
        url
    );
});

for (const value of [
    null,
    [],
    "checkout",
    123
]) {
    test("Malformed request denied: " + JSON.stringify(value), () => {
        reject(value);
    });
}

for (const field of [
    "amount",
    "price",
    "priceId",
    "stripePriceId",
    "currency",
    "userId",
    "grantVIP",
    "storageCapacityGB",
    "downloadObjectKey",
    "isRecurring",
    "interval",
    "planName",
    "quantity"
]) {
    test("Untrusted field denied: " + field, () => {
        reject({
            ...product,
            [field]: "untrusted"
        });
    });
}

for (const amount of [
    0, -5, 1, 7, 500, "5", null
]) {
    test("Invalid donation denied: " + JSON.stringify(amount), () => {
        reject({
            kind: "donation",
            donationAmount: amount
        });
    });
}

for (const quantity of [
    0, -1, 1.5, 100, "2", null
]) {
    test("Invalid quantity denied: " + JSON.stringify(quantity), () => {
        reject({
            kind: "cart",
            items: [
                { itemId: "product_123", quantity }
            ]
        });
    });
}

test("Empty shopping cart denied", () => {
    reject({
        kind: "cart",
        items: []
    });
});

test("Duplicate cart items denied", () => {
    reject({
        kind: "cart",
        items: [
            { itemId: "product_123", quantity: 1 },
            { itemId: "product_123", quantity: 2 }
        ]
    });
});

test("Excessive cart size denied", () => {
    reject({
        kind: "cart",
        items: Array.from(
            { length: 51 },
            (_, index) => ({
                itemId: "product_" + index,
                quantity: 1
            })
        )
    });
});

test("Excessive combined quantity denied", () => {
    reject({
        kind: "cart",
        items: [
            { itemId: "product_123", quantity: 99 },
            { itemId: "product_456", quantity: 2 }
        ]
    });
});

test("Cart price manipulation denied", () => {
    reject({
        kind: "cart",
        items: [{
            itemId: "product_123",
            quantity: 1,
            price: 0.01
        }]
    });
});

test("Invalid catalog identifier denied", () => {
    reject({
        ...product,
        itemId: "../users"
    });
});

test("Unknown checkout type denied", () => {
    reject({
        kind: "unknown"
    });
});

test("External success URL denied", () => {
    reject({
        ...product,
        successUrl: "https://example.com/"
    });
});

test("Insecure return URL denied", () => {
    reject({
        ...product,
        cancelUrl: "http://store.grstudios.shop/"
    });
});

test("Return URL credentials denied", () => {
    reject({
        ...product,
        cancelUrl: "https://user@store.grstudios.shop/"
    });
});

test("Validated request immutable", () => {
    assert.equal(
        Object.isFrozen(
            validateCheckoutRequest(product)
        ),
        true
    );
});

test("Validated cart immutable", () => {
    const result = validateCheckoutRequest(cart);

    assert.equal(Object.isFrozen(result.items), true);
    assert.equal(Object.isFrozen(result.items[0]), true);
});

console.log(
    "\nCheckout validation tests passed: " + passed
);