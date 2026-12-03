import assert from "node:assert/strict";

import {
    resolveCheckoutCatalog
} from "./checkoutCatalog.js";

const oneTime = {
    stripePriceId: "price_OneTime123",
    currency: "USD",
    amount: 1999,
    price: 19.99,
    type: "one_time",
    interval: null,
    intervalCount: null
};

const recurring = {
    stripePriceId: "price_Recurring123",
    currency: "USD",
    amount: 999,
    price: 9.99,
    type: "recurring",
    interval: "month",
    intervalCount: 1
};

const product = {
    name: "Example product",
    category: "Digital",
    currency: "USD",
    price: 19.99,
    stripeProductId: "prod_Test123",
    stripePriceId: oneTime.stripePriceId,
    billingType: "one_time",
    billingInterval: null,
    billingIntervalCount: null,
    allowsOneTime: true,
    allowsRecurring: true,
    billingOptions: [oneTime, recurring]
};

const request = {
    kind: "product",
    itemId: "product_123"
};

const privateProduct = {
    stripeProductId: product.stripeProductId,
    stripePriceId: oneTime.stripePriceId,
    stripePriceIds: [
        oneTime.stripePriceId,
        recurring.stripePriceId
    ],
    downloadUrl: "https://example.com/private/file.zip"
};

let passed = 0;

async function test(name, callback) {
    await callback();
    passed++;
    console.log("[PASS] " + name);
}

function fixture({
    productData = product,
    privateData,
    extraProducts = {}
} = {}) {
    const collections = {
        products: {
            product_123: productData,
            ...extraProducts
        },
        store_private_products: {
            product_123: privateData
        }
    };

    return {
        collection(name) {
            assert.ok(Object.hasOwn(collections, name));

            return {
                doc(id) {
                    return {
                        async get() {
                            const data = collections[name][id];

                            return {
                                exists: data !== undefined,
                                data: () => data
                            };
                        }
                    };
                }
            };
        }
    };
}

async function invoke(body = request, options = {}) {
    return resolveCheckoutCatalog({
        db: fixture(options),
        body
    });
}

async function reject(body, options, status = 409) {
    await assert.rejects(
        () => invoke(body, options),
        error => error.status === status
    );
}

await test("Default one-time product accepted", async () => {
    const result = await invoke();

    assert.equal(result.mode, "payment");
    assert.equal(result.subtotal, 1999);
    assert.equal(result.items[0].billingType, "one_time");
});

await test("Explicit one-time price accepted", async () => {
    const result = await invoke({
        ...request,
        billingOptionId: oneTime.stripePriceId
    });

    assert.equal(result.subtotal, 1999);
    assert.equal(result.mode, "payment");
});

await test("Recurring product option accepted", async () => {
    const result = await invoke({
        ...request,
        billingOptionId: recurring.stripePriceId
    });

    assert.equal(result.mode, "subscription");
    assert.equal(result.subtotal, 999);
    assert.equal(
        result.items[0].stripePriceId,
        recurring.stripePriceId
    );
    assert.equal(result.items[0].billingType, "recurring");
    assert.equal(result.items[0].billingInterval, "month");
    assert.equal(result.items[0].billingIntervalCount, 1);
});

await test("Recurring default product accepted", async () => {
    const result = await invoke(request, {
        productData: {
            ...product,
            stripePriceId: recurring.stripePriceId,
            price: recurring.price,
            billingType: "recurring",
            billingInterval: "month",
            billingIntervalCount: 1
        }
    });

    assert.equal(result.mode, "subscription");
    assert.equal(result.subtotal, 999);
});

await test("Foreign billing option denied", async () => {
    await reject({
        ...request,
        billingOptionId: "price_Foreign123"
    });
});

await test("Mixed product cart accepted", async () => {
    const result = await invoke({
        kind: "cart",
        items: [
            {
                itemId: "product_123",
                quantity: 1,
                billingOptionId: recurring.stripePriceId
            },
            {
                itemId: "product_456",
                quantity: 2,
                billingOptionId: oneTime.stripePriceId
            }
        ]
    }, {
        extraProducts: {
            product_456: product
        }
    });

    assert.equal(result.mode, "subscription");
    assert.equal(result.subtotal, 4997);
    assert.equal(result.items[1].quantity, 2);
});

await test("One-time cart retains payment mode", async () => {
    const result = await invoke({
        kind: "cart",
        items: [
            {
                itemId: "product_123",
                quantity: 2
            }
        ]
    });

    assert.equal(result.mode, "payment");
    assert.equal(result.subtotal, 3998);
});

for (const category of [
    "VIP",
    "Membership",
    "Donation",
    "Subscriptions"
]) {
    await test("Excluded category denied: " + category, async () => {
        await reject(request, {
            productData: {
                ...product,
                category
            }
        });
    });
}

for (const classification of [
    { isVIP: true },
    { isMembership: true },
    { isDonation: true },
    { system: "ai" }
]) {
    await test(
        "Excluded product denied: " +
        JSON.stringify(classification),
        async () => {
            await reject(request, {
                productData: {
                    ...product,
                    ...classification
                }
            });
        }
    );
}

await test("Recurring merchandise inventory enforced", async () => {
    await reject({
        kind: "cart",
        items: [{
            itemId: "product_123",
            quantity: 2,
            billingOptionId: recurring.stripePriceId
        }]
    }, {
        productData: {
            ...product,
            category: "Merch",
            stock: 1
        }
    });
});

await test("Recurring merchandise shipping preserved", async () => {
    const result = await invoke({
        ...request,
        billingOptionId: recurring.stripePriceId
    }, {
        productData: {
            ...product,
            category: "Merch",
            stock: 10
        }
    });

    assert.equal(result.requiresShipping, true);
    assert.equal(result.mode, "subscription");
});

await test("Recurring storage allocation preserved", async () => {
    const result = await invoke({
        ...request,
        billingOptionId: recurring.stripePriceId
    }, {
        productData: {
            ...product,
            category: "Storage",
            storageCapacityGB: 100
        }
    });

    assert.equal(result.items[0].storageCapacityGB, 100);
    assert.equal(result.mode, "subscription");
});

await test("Selected recurring price authorizes fulfillment", async () => {
    const result = await invoke({
        ...request,
        billingOptionId: recurring.stripePriceId
    }, {
        productData: {
            ...product,
            hasDownload: true
        },
        privateData: privateProduct
    });

    assert.equal(result.items[0].hasDownload, true);

    assert.equal(
        JSON.stringify(result).includes(
            privateProduct.downloadUrl
        ),
        false
    );
});

await test("Unlisted fulfillment price denied", async () => {
    await reject({
        ...request,
        billingOptionId: recurring.stripePriceId
    }, {
        productData: {
            ...product,
            hasDownload: true
        },
        privateData: {
            ...privateProduct,
            stripePriceIds: [oneTime.stripePriceId]
        }
    });
});

await test("Browser amount manipulation denied", async () => {
    await reject({
        ...request,
        billingOptionId: recurring.stripePriceId,
        amount: 1
    }, {}, 400);
});

await test("Browser billing mode manipulation denied", async () => {
    await reject({
        ...request,
        mode: "subscription"
    }, {}, 400);
});

await test("Legacy membership request remains denied", async () => {
    await reject({
        kind: "subscription",
        itemId: "product_123"
    }, {}, 400);
});

await test("Legacy donation request remains denied", async () => {
    await reject({
        kind: "donation",
        amount: 10
    }, {}, 400);
});

await test("Resolved recurring checkout immutable", async () => {
    const result = await invoke({
        ...request,
        billingOptionId: recurring.stripePriceId
    });

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.items));
    assert.ok(Object.isFrozen(result.items[0]));
});

console.log(
    "\nCheckout billing integration tests passed: " +
    passed + "/25"
);

assert.equal(passed, 25);