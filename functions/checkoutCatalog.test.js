import assert from "node:assert/strict";

import {
    resolveCheckoutCatalog
} from "./checkoutCatalog.js";

let passed = 0;

async function test(name, callback) {
    await callback();
    passed++;
    console.log("[PASS] " + name);
}

const product = {
    name: "Example Product",
    price: 19.99,
    currency: "USD",
    category: "Digital",
    stripeProductId: "prod_Example",
    stripePriceId: "price_Example"
};

const plan = {
    name: "Example Membership",
    price: 9.99,
    type: "recurring",
    interval: "month",
    isVIP: true,
    stripeProductId: "prod_Membership",
    stripePriceId: "price_Membership"
};

const privateKey =
    "products/12345678-1234-1234-1234-123456789abc/downloads/package.zip";

const productRequest = {
    kind: "product",
    itemId: "product_123"
};

const planRequest = {
    kind: "subscription",
    itemId: "plan_123"
};

function fixture({
    productData = product,
    planData = plan,
    privateData = undefined,
    extraProducts = {}
} = {}) {
    const reads = [];

    const collections = {
        products: {
            product_123: productData,
            ...extraProducts
        },
        subscriptionPlans: {
            plan_123: planData
        },
        store_private_products: {
            product_123: privateData
        }
    };

    const db = {
        collection(name) {
            assert.ok(
                Object.hasOwn(collections, name)
            );

            return {
                doc(id) {
                    return {
                        async get() {
                            reads.push([name, id]);

                            const data =
                                collections[name][id];

                            return {
                                exists:
                                    data !== undefined,
                                data: () => data
                            };
                        }
                    };
                }
            };
        }
    };

    return { db, reads };
}

async function invoke(
    body = productRequest,
    options = {}
) {
    const { db } = fixture(options);

    return resolveCheckoutCatalog({
        db,
        body
    });
}

async function reject(
    body,
    options,
    status = 409
) {
    await assert.rejects(
        () => invoke(body, options),
        error => error.status === status
    );
}

await test("Trusted product price accepted", async () => {
    const result = await invoke();

    assert.equal(result.subtotal, 1999);
    assert.equal(result.mode, "payment");
    assert.equal(result.currency, "usd");
});

await test("Trusted Stripe identifiers preserved", async () => {
    const result = await invoke();

    assert.equal(
        result.items[0].stripePriceId,
        product.stripePriceId
    );

    assert.equal(
        result.items[0].stripeProductId,
        product.stripeProductId
    );
});

await test("Correct product collection selected", async () => {
    const { db, reads } = fixture();

    await resolveCheckoutCatalog({
        db,
        body: productRequest
    });

    assert.deepEqual(reads, [
        ["products", "product_123"]
    ]);
});

await test("Missing product denied", async () => {
    await reject(
        {
            kind: "product",
            itemId: "missing"
        },
        {},
        404
    );
});

await test("Browser pricing denied before database access", async () => {
    const { db, reads } = fixture();

    await assert.rejects(
        () => resolveCheckoutCatalog({
            db,
            body: {
                ...productRequest,
                price: 0.01
            }
        }),
        error => error.status === 400
    );

    assert.equal(reads.length, 0);
});

for (const price of [
    0, -1, "19.99", NaN, Infinity, 1.001
]) {
    await test(
        "Invalid catalog price denied: " + String(price),
        async () => {
            await reject(
                productRequest,
                {
                    productData: {
                        ...product,
                        price
                    }
                }
            );
        }
    );
}

for (const [field, value] of [
    ["currency", "EUR"],
    ["currency", undefined],
    ["category", "Unknown"],
    ["name", ""],
    ["stripePriceId", "invalid"],
    ["stripeProductId", "invalid"],
    ["externalUrl", "https://example.com"],
    ["stock", 0],
    ["stock", -1],
    ["stock", 1.5],
    ["hasDownload", "true"]
]) {
    await test(
        "Invalid product field denied: " +
        field + "=" + String(value),
        async () => {
            await reject(
                productRequest,
                {
                    productData: {
                        ...product,
                        [field]: value
                    }
                }
            );
        }
    );
}

await test("Merchandise shipping identified", async () => {
    const result = await invoke(
        productRequest,
        {
            productData: {
                ...product,
                category: "Merch",
                stock: 10
            }
        }
    );

    assert.equal(
        result.requiresShipping,
        true
    );
});

await test("Missing merchandise inventory denied", async () => {
    await reject(
        productRequest,
        {
            productData: {
                ...product,
                category: "Merch"
            }
        }
    );
});

await test("Private download configuration verified", async () => {
    const result = await invoke(
        productRequest,
        {
            productData: {
                ...product,
                hasDownload: true
            },
            privateData: {
                downloadObjectKey: privateKey
            }
        }
    );

    assert.equal(
        result.items[0].hasDownload,
        true
    );

    assert.equal(
        JSON.stringify(result).includes(privateKey),
        false
    );
});

await test("Missing private download denied", async () => {
    await reject(
        productRequest,
        {
            productData: {
                ...product,
                hasDownload: true
            }
        },
        404
    );
});

await test("Invalid private download denied", async () => {
    await reject(
        productRequest,
        {
            productData: {
                ...product,
                hasDownload: true
            },
            privateData: {
                downloadObjectKey:
                    "https://example.com/file.zip"
            }
        }
    );
});

await test("Storage capacity preserved", async () => {
    const result = await invoke(
        productRequest,
        {
            productData: {
                ...product,
                category: "Storage",
                storageCapacityGB: 100
            }
        }
    );

    assert.equal(
        result.items[0].storageCapacityGB,
        100
    );
});

await test("Invalid storage capacity denied", async () => {
    await reject(
        productRequest,
        {
            productData: {
                ...product,
                category: "Storage",
                storageCapacityGB: -1
            }
        }
    );
});

for (const planData of [
    plan,
    { ...plan, interval: "year" },
    { ...plan, type: "one-time" }
]) {
    await test("Legacy membership denied before database access", async () => {
        const { db, reads } = fixture({ planData });

        await assert.rejects(
            () => resolveCheckoutCatalog({
                db,
                body: planRequest
            }),
            error => error.status === 400
        );

        assert.equal(reads.length, 0);
    });
}

for (const amount of [5, 10, 25, 50, 100]) {
    await test("Legacy donation denied: $" + amount, async () => {
        const { db, reads } = fixture();

        await assert.rejects(
            () => resolveCheckoutCatalog({
                db,
                body: {
                    kind: "donation",
                    donationAmount: amount
                }
            }),
            error => error.status === 400
        );

        assert.equal(reads.length, 0);
    });
}

for (const category of ["Movies", "Pictures"]) {
    await test(category + " product accepted", async () => {
        const result = await invoke(productRequest, {
            productData: {
                ...product,
                category
            }
        });

        assert.equal(result.items[0].category, category);
        assert.equal(result.mode, "payment");
    });
}

await test("VIP product denied", async () => {
    await reject(productRequest, {
        productData: {
            ...product,
            category: "VIP"
        }
    });
});

await test("Multi-item cart pricing calculated", async () => {
    const result = await invoke(
        {
            kind: "cart",
            items: [
                {
                    itemId: "product_123",
                    quantity: 2
                },
                {
                    itemId: "product_456",
                    quantity: 3
                }
            ]
        },
        {
            extraProducts: {
                product_456: {
                    ...product,
                    price: 5
                }
            }
        }
    );

    assert.equal(result.subtotal, 5498);
    assert.equal(result.items.length, 2);
});

await test("Cart inventory shortage denied", async () => {
    await reject(
        {
            kind: "cart",
            items: [{
                itemId: "product_123",
                quantity: 2
            }]
        },
        {
            productData: {
                ...product,
                stock: 1
            }
        }
    );
});

await test("Duplicate digital license quantity denied", async () => {
    await reject(
        {
            kind: "cart",
            items: [{
                itemId: "product_123",
                quantity: 2
            }]
        },
        {
            productData: {
                ...product,
                hasDownload: true
            },
            privateData: {
                downloadObjectKey: privateKey
            }
        }
    );
});

await test("VIP cart product denied", async () => {
    await reject(
        {
            kind: "cart",
            items: [{
                itemId: "product_123",
                quantity: 2
            }]
        },
        {
            productData: {
                ...product,
                category: "VIP"
            }
        }
    );
});

await test("Storage quantity restriction enforced", async () => {
    await reject(
        {
            kind: "cart",
            items: [{
                itemId: "product_123",
                quantity: 2
            }]
        },
        {
            productData: {
                ...product,
                category: "Storage",
                storageCapacityGB: 100
            }
        }
    );
});

await test("Checkout total overflow denied", async () => {
    await reject(
        {
            kind: "cart",
            items: [{
                itemId: "product_123",
                quantity: 99
            }]
        },
        {
            productData: {
                ...product,
                price: 1000000000000
            }
        }
    );
});

await test("Resolved catalog result immutable", async () => {
    const result = await invoke();

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.items));
    assert.ok(Object.isFrozen(result.items[0]));
});

console.log(
    "\nCheckout catalog tests passed: " +
    passed + "/" + passed
);