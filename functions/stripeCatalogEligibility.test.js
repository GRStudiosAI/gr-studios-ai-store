import assert from "node:assert/strict";

import {
    evaluateStripeCatalogEligibility
} from "./stripeCatalogEligibility.js";

const product = {
    id: "prod_Test123",
    active: true,
    livemode: true,
    default_price: "price_OneTime123",
    metadata: {
        category: "Digital"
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
    return evaluateStripeCatalogEligibility({
        product,
        prices: [oneTime],
        inventoryComplete: true,
        expectedLiveMode: true,
        ...overrides
    });
}

function reject(overrides) {
    assert.throws(
        () => invoke(overrides),
        error => error.status === 409
    );
}

test("One-time product accepted", () => {
    const result = invoke();

    assert.equal(result.eligible, true);
    assert.equal(result.allowsOneTime, true);
    assert.equal(result.allowsRecurring, false);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test("Recurring product accepted: " + interval, () => {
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

        assert.equal(result.eligible, true);
        assert.equal(result.allowsOneTime, false);
        assert.equal(result.allowsRecurring, true);
        assert.equal(
            result.billingOptions[0].interval,
            interval
        );
    });
}

test("Mixed one-time and recurring product accepted", () => {
    const result = invoke({
        prices: [oneTime, recurring]
    });

    assert.equal(result.eligible, true);
    assert.equal(result.allowsOneTime, true);
    assert.equal(result.allowsRecurring, true);
    assert.equal(result.billingOptions.length, 2);
});

test("Recurring default with one-time option accepted", () => {
    const result = invoke({
        product: {
            ...product,
            default_price: recurring.id
        },
        prices: [oneTime, recurring]
    });

    assert.equal(result.eligible, true);
    assert.equal(
        result.defaultStripePriceId,
        recurring.id
    );
});

for (const category of [
    "Music",
    "Merch",
    "Digital",
    "Movies",
    "Pictures",
    "Storage"
]) {
    test(category + " supports recurring pricing", () => {
        const result = invoke({
            product: {
                ...product,
                metadata: { category }
            },
            prices: [oneTime, recurring]
        });

        assert.equal(result.eligible, true);
        assert.equal(result.allowsRecurring, true);
        assert.equal(result.category, category);
    });
}

for (const metadata of [
    { category: "VIP" },
    { category: "Membership" },
    { category: "Memberships" },
    { category: "Donation" },
    { category: "Donations" },
    { category: "Digital", isVIP: "true" },
    { category: "Digital", isMembership: "true" },
    { category: "Digital", isDonation: "true" },
    { category: "Digital", system: "ai" },
    { category: "Digital", system: " AI " },
    { category: "Digital", productType: "membership" },
    { category: "Digital", kind: "donation" },
    { category: "Digital", type: "membership" }
]) {
    test(
        "Excluded classification: " + JSON.stringify(metadata),
        () => {
            for (const prices of [
                [oneTime],
                [oneTime, recurring]
            ]) {
                const result = invoke({
                    product: {
                        ...product,
                        metadata
                    },
                    prices
                });

                assert.equal(result.eligible, false);
                assert.equal(
                    result.billingOptions.length,
                    0
                );
            }
        }
    );
}

test("Archived recurring price ignored", () => {
    const result = invoke({
        prices: [
            oneTime,
            {
                ...recurring,
                active: false
            }
        ]
    });

    assert.equal(result.eligible, true);
    assert.equal(result.allowsRecurring, false);
});

test("Inactive product excluded", () => {
    assert.equal(
        invoke({
            product: {
                ...product,
                active: false
            }
        }).eligible,
        false
    );
});

test("Deleted product excluded", () => {
    assert.equal(
        invoke({
            product: {
                ...product,
                deleted: true
            }
        }).eligible,
        false
    );
});

test("No active prices excluded", () => {
    assert.equal(
        invoke({
            prices: [{
                ...oneTime,
                active: false
            }]
        }).eligible,
        false
    );
});

test("Incomplete price inventory denied", () => {
    reject({ inventoryComplete: false });
});

test("Duplicate price identifiers denied", () => {
    reject({ prices: [oneTime, oneTime] });
});

test("Foreign Stripe product price denied", () => {
    reject({
        prices: [
            oneTime,
            {
                ...recurring,
                product: "prod_Other123"
            }
        ]
    });
});

test("Wrong payment environment denied", () => {
    reject({
        prices: [{
            ...oneTime,
            livemode: false
        }]
    });
});

test("Invalid recurring interval denied", () => {
    reject({
        prices: [
            oneTime,
            {
                ...recurring,
                recurring: {
                    ...recurring.recurring,
                    interval: "invalid"
                }
            }
        ]
    });
});

test("Invalid recurring interval count denied", () => {
    reject({
        prices: [
            oneTime,
            {
                ...recurring,
                recurring: {
                    ...recurring.recurring,
                    interval_count: 0
                }
            }
        ]
    });
});

test("Unsupported metered pricing denied", () => {
    reject({
        prices: [
            oneTime,
            {
                ...recurring,
                recurring: {
                    ...recurring.recurring,
                    usage_type: "metered"
                }
            }
        ]
    });
});

test("Inconsistent one-time price denied", () => {
    reject({
        prices: [{
            ...oneTime,
            recurring: recurring.recurring
        }]
    });
});

test("Missing default price record denied", () => {
    reject({
        product: {
            ...product,
            default_price: "price_Missing123"
        }
    });
});

test("Missing default price excluded", () => {
    assert.equal(
        invoke({
            product: {
                ...product,
                default_price: null
            }
        }).eligible,
        false
    );
});

test("Unknown product category excluded", () => {
    assert.equal(
        invoke({
            product: {
                ...product,
                metadata: {
                    category: "Unknown"
                }
            }
        }).eligible,
        false
    );
});

test("Malformed membership flag denied", () => {
    reject({
        product: {
            ...product,
            metadata: {
                category: "Digital",
                isMembership: "yes"
            }
        }
    });
});

test("Private metadata not exposed in eligibility result", () => {
    const result = invoke({
        product: {
            ...product,
            metadata: {
                category: "Digital",
                downloadUrl: "https://example.com/private"
            }
        }
    });

    assert.equal(
        JSON.stringify(result).includes(
            "https://example.com/private"
        ),
        false
    );
});

test("Eligibility result immutable", () => {
    const result = invoke();

    assert.equal(Object.isFrozen(result), true);
    assert.equal(
        Object.isFrozen(result.billingOptions),
        true
    );
    assert.equal(
        Object.isFrozen(result.billingOptions[0]),
        true
    );
});

console.log(
    "Corrected product eligibility tests passed: " +
    passed
);
