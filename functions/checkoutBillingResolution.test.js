import assert from "node:assert/strict";

import {
    resolveProductBillingOption
} from "./checkoutBillingResolution.js";

import {
    normalizeStripeStoreProduct
} from "./stripeCatalogNormalization.js";

import {
    validateCatalogAmount
} from "./paymentSecurity.js";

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

const legacy = {
    name: "Example product",
    category: "Digital",
    currency: "USD",
    price: 19.99,
    stripeProductId: "prod_Test123",
    stripePriceId: oneTime.stripePriceId
};

const product = {
    ...legacy,
    billingType: "one_time",
    billingInterval: null,
    billingIntervalCount: null,
    allowsOneTime: true,
    allowsRecurring: true,
    billingOptions: [oneTime, recurring]
};

let passed = 0;

function test(name, callback) {
    callback();
    passed++;
    console.log("[PASS] " + name);
}

function resolve(overrides = {}) {
    return resolveProductBillingOption({
        product,
        ...overrides
    });
}

function reject(overrides) {
    assert.throws(
        () => resolve(overrides),
        error =>
            error.status === 409 ||
            error.status === 400
    );
}

for (const [price, cents] of [
    [19.99, 1999],
    [9.99, 999],
    [1, 100],
    [0.01, 1],
    [100, 10000]
]) {
    test("Amount validator contract: " + price, () => {
        assert.deepEqual(
            validateCatalogAmount(price, "USD"),
            {
                amount: cents,
                currency: "usd"
            }
        );

        const result = resolve({
            product: {
                ...legacy,
                price
            }
        });

        assert.equal(result.unitAmount, cents);
        assert.equal(typeof result.unitAmount, "number");
    });
}

test("Default product billing option accepted", () => {
    const result = resolve();

    assert.equal(result.stripePriceId, oneTime.stripePriceId);
    assert.equal(result.unitAmount, 1999);
    assert.equal(result.billingType, "one_time");
});

test("Explicit one-time option accepted", () => {
    const result = resolve({
        billingOptionId: oneTime.stripePriceId
    });

    assert.equal(result.unitAmount, 1999);
});

test("Explicit recurring option accepted", () => {
    const result = resolve({
        billingOptionId: recurring.stripePriceId
    });

    assert.equal(result.stripePriceId, recurring.stripePriceId);
    assert.equal(result.unitAmount, 999);
    assert.equal(result.billingType, "recurring");
    assert.equal(result.billingInterval, "month");
    assert.equal(result.billingIntervalCount, 1);
});

test("Trusted Stripe product ownership preserved", () => {
    assert.equal(
        resolve().stripeProductId,
        product.stripeProductId
    );
});

test("Foreign product billing option denied", () => {
    reject({
        billingOptionId: "price_Foreign123"
    });
});

test("Legacy default one-time product preserved", () => {
    const result = resolve({ product: legacy });

    assert.equal(result.billingType, "one_time");
    assert.equal(result.unitAmount, 1999);
});

test("Explicit legacy default price accepted", () => {
    const result = resolve({
        product: legacy,
        billingOptionId: oneTime.stripePriceId
    });

    assert.equal(result.unitAmount, 1999);
});

test("Legacy product cannot select recurring price", () => {
    reject({
        product: legacy,
        billingOptionId: recurring.stripePriceId
    });
});

test("Legacy recurring configuration denied", () => {
    reject({
        product: {
            ...legacy,
            billingType: "recurring"
        }
    });
});

test("Legacy recurring eligibility denied", () => {
    reject({
        product: {
            ...legacy,
            allowsRecurring: true
        }
    });
});

test("Legacy recurring interval denied", () => {
    reject({
        product: {
            ...legacy,
            billingInterval: "month"
        }
    });
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test("Recurring interval accepted: " + interval, () => {
        const result = resolve({
            product: {
                ...product,
                billingOptions: [
                    oneTime,
                    {
                        ...recurring,
                        interval,
                        intervalCount: 2
                    }
                ]
            },
            billingOptionId: recurring.stripePriceId
        });

        assert.equal(result.billingInterval, interval);
        assert.equal(result.billingIntervalCount, 2);
    });
}

test("Recurring default billing option accepted", () => {
    const result = resolve({
        product: {
            ...product,
            stripePriceId: recurring.stripePriceId,
            price: 9.99,
            billingType: "recurring",
            billingInterval: "month",
            billingIntervalCount: 1
        }
    });

    assert.equal(result.billingType, "recurring");
    assert.equal(result.unitAmount, 999);
});

for (const category of [
    "Music",
    "Merch",
    "Digital",
    "Movies",
    "Pictures",
    "Storage"
]) {
    test("Supported category: " + category, () => {
        const result = resolve({
            product: {
                ...product,
                category
            },
            billingOptionId: recurring.stripePriceId
        });

        assert.equal(result.billingType, "recurring");
    });
}

for (const category of [
    "VIP",
    "Membership",
    "Subscriptions",
    "Donation",
    "Unknown"
]) {
    test("Excluded category denied: " + category, () => {
        reject({
            product: {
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
    { system: "ai" },
    { system: " AI " }
]) {
    test(
        "Excluded classification denied: " +
        JSON.stringify(classification),
        () => reject({
            product: {
                ...product,
                ...classification
            }
        })
    );
}

for (const value of [
    null,
    [],
    {},
    "invalid"
]) {
    test(
        "Malformed billing inventory denied: " +
        JSON.stringify(value),
        () => reject({
            product: {
                ...product,
                billingOptions: value
            }
        })
    );
}

test("Duplicate billing option denied", () => {
    reject({
        product: {
            ...product,
            billingOptions: [oneTime, oneTime]
        }
    });
});

test("Missing default billing option denied", () => {
    reject({
        product: {
            ...product,
            billingOptions: [recurring]
        }
    });
});

for (const patch of [
    { currency: "EUR" },
    { amount: 0 },
    { amount: -999 },
    { amount: 1000 },
    { amount: 9.99 },
    { price: 1 },
    { price: "9.99" },
    { price: 9.999 },
    { price: NaN },
    { price: Infinity },
    { type: "membership" },
    { interval: "invalid" },
    { intervalCount: 0 },
    { intervalCount: -1 },
    { intervalCount: 1.5 },
    { stripePriceId: "invalid" }
]) {
    test(
        "Malformed stored option denied: " +
        JSON.stringify(patch),
        () => reject({
            product: {
                ...product,
                billingOptions: [
                    oneTime,
                    {
                        ...recurring,
                        ...patch
                    }
                ]
            }
        })
    );
}

test("One-time option cannot contain recurring interval", () => {
    reject({
        product: {
            ...product,
            billingOptions: [
                {
                    ...oneTime,
                    interval: "month"
                },
                recurring
            ]
        }
    });
});

for (const patch of [
    { price: 1 },
    { currency: "EUR" },
    { billingType: "recurring" },
    { billingInterval: "month" },
    { billingIntervalCount: 1 },
    { allowsRecurring: false },
    { allowsOneTime: false },
    { stripeProductId: "invalid" }
]) {
    test(
        "Inconsistent product configuration denied: " +
        JSON.stringify(patch),
        () => reject({
            product: {
                ...product,
                ...patch
            }
        })
    );
}

test("Private product information excluded", () => {
    const result = resolve({
        product: {
            ...product,
            downloadUrl: "https://example.com/private"
        }
    });

    assert.equal(result.downloadUrl, undefined);
    assert.equal(
        JSON.stringify(result).includes(
            "https://example.com/private"
        ),
        false
    );
});

test("Resolved billing option immutable", () => {
    assert.equal(Object.isFrozen(resolve()), true);
});

test("Stripe normalization integrates with billing resolution", () => {
    const stripeProduct = {
        id: "prod_Test123",
        active: true,
        livemode: true,
        name: "Example product",
        description: "Local fixture",
        images: [],
        default_price: oneTime.stripePriceId,
        metadata: {
            category: "Digital"
        }
    };

    const stripePrices = [
        {
            id: oneTime.stripePriceId,
            product: stripeProduct.id,
            active: true,
            livemode: true,
            currency: "usd",
            unit_amount: 1999,
            billing_scheme: "per_unit",
            type: "one_time",
            recurring: null
        },
        {
            id: recurring.stripePriceId,
            product: stripeProduct.id,
            active: true,
            livemode: true,
            currency: "usd",
            unit_amount: 999,
            billing_scheme: "per_unit",
            type: "recurring",
            recurring: {
                interval: "month",
                interval_count: 1,
                usage_type: "licensed"
            }
        }
    ];

    const normalized = normalizeStripeStoreProduct({
        product: stripeProduct,
        prices: stripePrices,
        inventoryComplete: true,
        expectedLiveMode: true
    });

    assert.equal(normalized.publish, true);

    const result = resolveProductBillingOption({
        product: normalized.publicData,
        billingOptionId: recurring.stripePriceId
    });

    assert.equal(result.unitAmount, 999);
    assert.equal(result.billingType, "recurring");
});

console.log(
    "\nCorrected billing resolution tests passed: " +
    passed
);
