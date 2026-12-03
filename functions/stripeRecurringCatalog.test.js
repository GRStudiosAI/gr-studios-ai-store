import assert from "node:assert/strict";

import {
    normalizeStripeStoreProduct
} from "./stripeCatalogNormalization.js";

const product = {
    id: "prod_Test123",
    active: true,
    livemode: true,
    default_price: "price_OneTime123",
    name: "Example Store Product",
    description: "Local regression fixture",
    images: ["https://example.com/product.png"],
    metadata: {
        category: "Digital",
        downloadUrl: "https://example.com/private"
    }
};

const oneTime = {
    id: "price_OneTime123",
    product: product.id,
    active: true,
    livemode: true,
    currency: "usd",
    unit_amount: 1999,
    billing_scheme: "per_unit",
    type: "one_time",
    recurring: null
};

const recurring = {
    ...oneTime,
    id: "price_Recurring123",
    unit_amount: 999,
    type: "recurring",
    recurring: {
        interval: "month",
        interval_count: 1,
        usage_type: "licensed"
    }
};

let passed = 0;

function test(name, callback) {
    callback();
    passed++;
    console.log("[PASS] " + name);
}

function invoke(overrides = {}) {
    return normalizeStripeStoreProduct({
        product,
        prices: [oneTime],
        inventoryComplete: true,
        expectedLiveMode: true,
        ...overrides
    });
}

test("One-time product normalized", () => {
    const result = invoke();

    assert.equal(result.publish, true);
    assert.equal(result.collection, "products");
    assert.equal(result.publicData.price, 19.99);
    assert.equal(result.publicData.billingType, "one_time");
    assert.equal(result.publicData.allowsRecurring, false);
});

for (const interval of ["day", "week", "month", "year"]) {
    test("Recurring product normalized: " + interval, () => {
        const result = invoke({
            product: {
                ...product,
                default_price: recurring.id
            },
            prices: [{
                ...recurring,
                recurring: {
                    ...recurring.recurring,
                    interval
                }
            }]
        });

        assert.equal(result.publish, true);
        assert.equal(result.collection, "products");
        assert.equal(result.publicData.price, 9.99);
        assert.equal(result.publicData.billingType, "recurring");
        assert.equal(result.publicData.billingInterval, interval);
        assert.equal(result.publicData.billingIntervalCount, 1);
        assert.equal(result.publicData.allowsRecurring, true);
        assert.equal(result.publicData.allowsOneTime, false);
    });
}

test("Mixed product billing options preserved", () => {
    const result = invoke({
        prices: [oneTime, recurring]
    });

    assert.equal(result.publish, true);
    assert.equal(result.publicData.allowsOneTime, true);
    assert.equal(result.publicData.allowsRecurring, true);
    assert.equal(result.publicData.billingOptions.length, 2);
    assert.equal(result.publicData.billingOptions[1].price, 9.99);
});

test("Recurring default price preserved", () => {
    const result = invoke({
        product: {
            ...product,
            default_price: recurring.id
        },
        prices: [oneTime, recurring]
    });

    assert.equal(result.publicData.price, 9.99);
    assert.equal(
        result.publicData.stripePriceId,
        recurring.id
    );
});

test("Multiple billing intervals preserved", () => {
    const annual = {
        ...recurring,
        id: "price_Annual123",
        unit_amount: 9999,
        recurring: {
            ...recurring.recurring,
            interval: "year"
        }
    };

    const result = invoke({
        prices: [oneTime, recurring, annual]
    });

    assert.equal(result.publicData.billingOptions.length, 3);
});

test("Multiple interval counts preserved", () => {
    const result = invoke({
        product: {
            ...product,
            default_price: recurring.id
        },
        prices: [{
            ...recurring,
            recurring: {
                ...recurring.recurring,
                interval_count: 3
            }
        }]
    });

    assert.equal(
        result.publicData.billingIntervalCount,
        3
    );
});

for (const metadata of [
    { category: "VIP" },
    { category: "Membership" },
    { category: "Donation" },
    { category: "Digital", isVIP: "true" },
    { category: "Digital", isMembership: "true" },
    { category: "Digital", isDonation: "true" },
    { category: "Digital", system: "ai" },
    { category: "Digital", productType: "membership" }
]) {
    test("Excluded product: " + JSON.stringify(metadata), () => {
        const result = invoke({
            product: {
                ...product,
                metadata
            },
            prices: [oneTime, recurring]
        });

        assert.equal(result.publish, false);
        assert.equal(result.publicData, undefined);
        assert.equal(result.privateData, undefined);
    });
}

test("Recurring storage product normalized", () => {
    const result = invoke({
        product: {
            ...product,
            default_price: recurring.id,
            metadata: {
                category: "Storage",
                storageCapacityGB: "100"
            }
        },
        prices: [recurring]
    });

    assert.equal(result.publish, true);
    assert.equal(result.publicData.storageCapacityGB, 100);
    assert.equal(result.publicData.billingType, "recurring");
});

test("Recurring merchandise stock preserved", () => {
    const result = invoke({
        product: {
            ...product,
            default_price: recurring.id,
            metadata: {
                category: "Merch",
                stock: "25"
            }
        },
        prices: [recurring]
    });

    assert.equal(result.publish, true);
    assert.equal(result.publicData.stock, 25);
});

test("Private download remains private", () => {
    const result = invoke({
        prices: [oneTime, recurring]
    });

    assert.equal(result.publicData.hasDownload, true);
    assert.equal(result.publicData.downloadUrl, undefined);

    assert.equal(
        JSON.stringify(result.publicData).includes(
            product.metadata.downloadUrl
        ),
        false
    );

    assert.equal(
        result.privateData.downloadUrl,
        product.metadata.downloadUrl
    );

    assert.deepEqual(
        result.privateData.stripePriceIds,
        [oneTime.id, recurring.id]
    );
});

test("Product image preserved", () => {
    assert.equal(
        invoke().publicData.imageUrl,
        product.images[0]
    );
});

test("Invalid image rejected", () => {
    assert.throws(
        () => invoke({
            product: {
                ...product,
                images: ["http://example.com/image"]
            }
        }),
        error => error.status === 409
    );
});

test("Incomplete price inventory rejected", () => {
    assert.throws(
        () => invoke({
            inventoryComplete: false
        }),
        error => error.status === 409
    );
});

test("Inactive product unpublished", () => {
    assert.equal(
        invoke({
            product: {
                ...product,
                active: false
            }
        }).publish,
        false
    );
});

test("Archived recurring option excluded", () => {
    const result = invoke({
        prices: [
            oneTime,
            { ...recurring, active: false }
        ]
    });

    assert.equal(result.publicData.allowsRecurring, false);
    assert.equal(result.publicData.billingOptions.length, 1);
});

test("Normalization result immutable", () => {
    const result = invoke();

    assert.equal(Object.isFrozen(result), true);
    assert.equal(Object.isFrozen(result.publicData), true);
    assert.equal(
        Object.isFrozen(result.publicData.billingOptions),
        true
    );
    assert.equal(Object.isFrozen(result.privateData), true);
});

console.log(
    "Recurring catalog normalization tests passed: " +
    passed + "/26"
);
