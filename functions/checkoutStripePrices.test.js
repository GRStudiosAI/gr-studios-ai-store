import assert from "node:assert/strict";

import {
    executeCheckoutPriceVerification,
    verifyCheckoutStripePrices
} from "./checkoutStripePrices.js";

let passed = 0;

async function test(name, callback) {
    await callback();
    passed++;
    console.log("[PASS] " + name);
}

const product = {
    name: "Example Product",
    category: "Digital",
    price: 19.99,
    currency: "USD",
    stripeProductId: "prod_Example",
    stripePriceId: "price_Example"
};

const plan = {
    name: "Example Membership",
    price: 19.99,
    type: "recurring",
    interval: "month",
    stripeProductId: "prod_Example",
    stripePriceId: "price_Example"
};

const stripeProduct = {
    id: "prod_Example",
    active: true,
    livemode: true,
    default_price: "price_Example",
    metadata: {
        category: "Digital"
    }
};

const stripePrice = {
    id: "price_Example",
    active: true,
    livemode: true,
    currency: "usd",
    unit_amount: 1999,
    billing_scheme: "per_unit",
    type: "one_time",
    recurring: null,
    product: stripeProduct
};

const productRequest = {
    kind: "product",
    itemId: "product_123"
};

const subscriptionRequest = {
    kind: "subscription",
    itemId: "plan_123"
};

function fixture({
    price = stripePrice,
    productData = product,
    planData = plan,
    providerFailure = false,
    inventory,
    inventoryFailure = false
} = {}) {
    const reads = [];
    const requests = [];

    const db = {
        collection(name) {
            return {
                doc(id) {
                    return {
                        async get() {
                            reads.push([name, id]);

                            const data =
                                name === "products"
                                && id === "product_123"
                                    ? productData
                                    : name === "subscriptionPlans"
                                    && id === "plan_123"
                                        ? planData
                                        : undefined;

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

    const stripe = {
        prices: {
            async retrieve(id, options) {
                requests.push([id, options]);

                if (providerFailure) {
                    throw new Error(
                        "Private provider error"
                    );
                }

                return price;
            },

            async list() {
                if (inventoryFailure) {
                    throw new Error("Private inventory error");
                }

                return {
                    data: inventory ?? [price],
                    has_more: false
                };
            }
        }
    };

    return {
        db,
        stripe,
        reads,
        requests
    };
}

async function invoke(
    options = {},
    body = productRequest,
    expectedLiveMode = true
) {
    const { db, stripe } = fixture(options);

    return executeCheckoutPriceVerification({
        db,
        stripe,
        body,
        expectedLiveMode
    });
}

await test("Matching Stripe price accepted", async () => {
    const result = await invoke();

    assert.deepEqual(result.lineItems, [{
        price: "price_Example",
        quantity: 1
    }]);

    assert.equal(
        result.catalog.subtotal,
        1999
    );
});

await test("Trusted Stripe identifier requested", async () => {
    const { db, stripe, requests } = fixture();

    await executeCheckoutPriceVerification({
        db,
        stripe,
        body: productRequest,
        expectedLiveMode: true
    });

    assert.deepEqual(requests, [[
        "price_Example",
        {
            expand: ["product"]
        }
    ]]);
});

for (const [field, value] of [
    ["id", "price_Different"],
    ["active", false],
    ["livemode", false],
    ["currency", "eur"],
    ["unit_amount", 1],
    ["unit_amount", "1999"],
    ["unit_amount", null],
    ["billing_scheme", "tiered"],
    ["custom_unit_amount", {}],
    ["transform_quantity", {}],
    ["type", "recurring"],
    ["recurring", {}],
    ["product", "prod_Example"],
    ["product", null]
]) {
    await test(
        "Invalid Stripe price denied: " + field,
        async () => {
            await assert.rejects(
                () => invoke({
                    price: {
                        ...stripePrice,
                        [field]: value
                    }
                }),
                error => error.status === 409
            );
        }
    );
}

for (const [field, value] of [
    ["id", "prod_Different"],
    ["active", false],
    ["livemode", false],
    ["deleted", true]
]) {
    await test(
        "Invalid Stripe product denied: " + field,
        async () => {
            await assert.rejects(
                () => invoke({
                    price: {
                        ...stripePrice,
                        product: {
                            ...stripeProduct,
                            [field]: value
                        }
                    }
                }),
                error => error.status === 409
            );
        }
    );
}

const recurringPrice = {
    ...stripePrice,
    type: "recurring",
    recurring: {
        interval: "month",
        interval_count: 1,
        usage_type: "licensed"
    }
};

for (const planData of [
    plan,
    { ...plan, interval: "year" },
    { ...plan, type: "one-time" }
]) {
    await test("Membership denied before Stripe access", async () => {
        const { db, stripe, reads, requests } =
            fixture({ planData });

        await assert.rejects(
            () => executeCheckoutPriceVerification({
                db,
                stripe,
                body: subscriptionRequest,
                expectedLiveMode: true
            }),
            error => error.status === 400
        );

        assert.equal(reads.length, 0);
        assert.equal(requests.length, 0);
    });
}

for (const interval of ["month", "year"]) {
    await test("Recurring Stripe price denied: " + interval, async () => {
        await assert.rejects(
            () => invoke({
                price: {
                    ...recurringPrice,
                    recurring: {
                        ...recurringPrice.recurring,
                        interval
                    }
                }
            }),
            error => error.status === 409
        );
    });
}

await test("Recurring price cannot fund one-time product", async () => {
    await assert.rejects(
        () => invoke({
            price: recurringPrice
        }),
        error => error.status === 409
    );
});

for (const amount of [5, 10, 25, 50, 100]) {
    await test("Donation denied before Stripe access: $" + amount, async () => {
        const { db, stripe, requests, reads } =
            fixture();

        await assert.rejects(
            () => executeCheckoutPriceVerification({
                db,
                stripe,
                body: {
                    kind: "donation",
                    donationAmount: amount
                },
                expectedLiveMode: true
            }),
            error => error.status === 400
        );

        assert.equal(requests.length, 0);
        assert.equal(reads.length, 0);
    });
}

await test("Cart quantity preserved", async () => {
    const result = await invoke(
        {},
        {
            kind: "cart",
            items: [{
                itemId: "product_123",
                quantity: 3
            }]
        }
    );

    assert.equal(
        result.lineItems[0].quantity,
        3
    );

    assert.equal(
        result.catalog.subtotal,
        5997
    );
});

await test("Provider error details concealed", async () => {
    await assert.rejects(
        () => invoke({
            providerFailure: true
        }),
        error =>
            error.status === 503 &&
            !error.message.includes(
                "Private provider error"
            )
    );
});

await test("Missing Stripe response denied", async () => {
    await assert.rejects(
        () => invoke({
            price: null
        }),
        error => error.status === 409
    );
});

await test("Missing payment environment denied", async () => {
    await assert.rejects(
        () => invoke(
            {},
            productRequest,
            null
        ),
        error => error.status === 503
    );
});

await test("Browser price manipulation denied before Stripe access", async () => {
    const { db, stripe, requests, reads } =
        fixture();

    await assert.rejects(
        () => executeCheckoutPriceVerification({
            db,
            stripe,
            body: {
                ...productRequest,
                price: 0.01
            },
            expectedLiveMode: true
        }),
        error => error.status === 400
    );

    assert.equal(requests.length, 0);
    assert.equal(reads.length, 0);
});

await test("Stripe provider fields excluded", async () => {
    const result = await invoke({
        price: {
            ...stripePrice,
            metadata: {
                internal: "private-provider-data"
            }
        }
    });

    assert.equal(
        JSON.stringify(result).includes(
            "private-provider-data"
        ),
        false
    );
});

await test("Verified pricing result immutable", async () => {
    const result = await invoke();

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.lineItems));
    assert.ok(Object.isFrozen(result.lineItems[0]));
});

await test("Production verification blocked during maintenance", async () => {
    const { db, stripe, reads, requests } =
        fixture();

    await assert.rejects(
        () => verifyCheckoutStripePrices({
            db,
            stripe,
            body: productRequest,
            expectedLiveMode: true
        }),
        error => error.status === 503
    );

    assert.equal(reads.length, 0);
    assert.equal(requests.length, 0);
});

for (const interval of ["day", "week", "month", "year"]) {
    for (const intervalCount of [1, 2]) {
        await test(
            "Recurring product verified: " +
                interval + "/" + intervalCount,
            async () => {
                const option = {
                    stripePriceId: "price_Example",
                    currency: "USD",
                    amount: 1999,
                    price: 19.99,
                    type: "recurring",
                    interval,
                    intervalCount
                };

                const result = await invoke({
                    productData: {
                        ...product,
                        billingType: "recurring",
                        billingInterval: interval,
                        billingIntervalCount: intervalCount,
                        allowsOneTime: false,
                        allowsRecurring: true,
                        billingOptions: [option]
                    },
                    price: {
                        ...recurringPrice,
                        recurring: {
                            interval,
                            interval_count: intervalCount,
                            usage_type: "licensed"
                        }
                    }
                });

                assert.equal(
                    result.lineItems[0].price,
                    "price_Example"
                );
            }
        );
    }
}

for (const metadata of [
    { category: "VIP" },
    { category: "Membership" },
    { category: "Donation" },
    { category: "Digital", system: "ai" },
    { category: "Digital", isVIP: "true" },
    { category: "Digital", isMembership: "true" },
    { category: "Digital", isDonation: "true" },
    { category: "Music" },
    {}
]) {
    await test(
        "Ineligible Stripe classification denied: " +
            JSON.stringify(metadata),
        async () => {
            await assert.rejects(
                () => invoke({
                    price: {
                        ...stripePrice,
                        product: {
                            ...stripeProduct,
                            metadata
                        }
                    }
                }),
                error => error.status === 409
            );
        }
    );
}

await test("Missing active price inventory denied", async () => {
    await assert.rejects(
        () => invoke({ inventory: [] }),
        error => error.status === 409
    );
});

await test("Duplicate price inventory denied", async () => {
    await assert.rejects(
        () => invoke({
            inventory: [stripePrice, stripePrice]
        }),
        error => error.status === 409
    );
});

await test("Inventory provider failure concealed", async () => {
    await assert.rejects(
        () => invoke({ inventoryFailure: true }),
        error =>
            error.status === 503 &&
            !error.message.includes("Private inventory error")
    );
});

await test("Inventory price amount mismatch denied", async () => {
    await assert.rejects(
        () => invoke({
            inventory: [{
                ...stripePrice,
                unit_amount: 2999
            }]
        }),
        error => error.status === 409
    );
});

const recurringProductData = {
    ...product,
    billingType: "recurring",
    billingInterval: "month",
    billingIntervalCount: 1,
    allowsOneTime: false,
    allowsRecurring: true,
    billingOptions: [{
        stripePriceId: "price_Example",
        currency: "USD",
        amount: 1999,
        price: 19.99,
        type: "recurring",
        interval: "month",
        intervalCount: 1
    }]
};

for (const recurring of [
    { interval: "year", interval_count: 1, usage_type: "licensed" },
    { interval: "month", interval_count: 2, usage_type: "licensed" },
    { interval: "month", interval_count: 1, usage_type: "metered" },
    null
]) {
    await test("Recurring billing mismatch denied", async () => {
        await assert.rejects(
            () => invoke({
                productData: recurringProductData,
                price: {
                    ...recurringPrice,
                    recurring
                }
            }),
            error => error.status === 409
        );
    });
}

await test("One-time price cannot fund recurring product", async () => {
    await assert.rejects(
        () => invoke({
            productData: recurringProductData,
            price: stripePrice
        }),
        error => error.status === 409
    );
});

console.log(
    "\nStripe price verification tests passed: " +
    passed + "/" + passed
);