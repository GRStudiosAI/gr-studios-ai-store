import assert from "node:assert/strict";

import {
    normalizeStripeCatalogEntry
} from "./stripeCatalogNormalization.js";

let passed = 0;

function test(name, callback) {
    callback();
    passed++;
    console.log("[PASS] " + name);
}

const product = {
    id: "prod_Example",
    name: "Example Digital Product",
    description: "Example description",
    active: true,
    livemode: true,
    default_price: "price_Example",
    images: [
        "https://example.com/product.png"
    ],
    metadata: {
        category: "Digital",
        downloadUrl:
            "https://example.com/private-download"
    }
};

const price = {
    id: "price_Example",
    product: "prod_Example",
    active: true,
    livemode: true,
    currency: "usd",
    unit_amount: 1999,
    billing_scheme: "per_unit",
    type: "one_time",
    recurring: null
};

function invoke(
    productChanges = {},
    priceChanges = {},
    expectedLiveMode = true
) {
    return normalizeStripeCatalogEntry({
        product: {
            ...product,
            ...productChanges
        },
        price: {
            ...price,
            ...priceChanges
        },
        expectedLiveMode
    });
}

function rejected(callback) {
    assert.throws(
        callback,
        error => error.status === 409
    );
}

test("Stripe product normalized", () => {
    const result = invoke();

    assert.equal(result.publish, true);
    assert.equal(result.collection, "products");
    assert.equal(
        result.publicData.name,
        product.name
    );
});

test("Stripe price converted to dollars", () => {
    assert.equal(
        invoke().publicData.price,
        19.99
    );
});

test("Stripe image preserved", () => {
    assert.equal(
        invoke().publicData.imageUrl,
        product.images[0]
    );
});

test("Stripe category preserved", () => {
    assert.equal(
        invoke().publicData.category,
        "Digital"
    );
});

test("Public download indicator enabled", () => {
    assert.equal(
        invoke().publicData.hasDownload,
        true
    );
});

test("Private download URL separated", () => {
    assert.equal(
        invoke().privateData.downloadUrl,
        product.metadata.downloadUrl
    );
});

test("Private URL excluded from public catalog", () => {
    assert.equal(
        JSON.stringify(invoke().publicData)
            .includes(product.metadata.downloadUrl),
        false
    );
});

test("Unknown metadata excluded", () => {
    const result = invoke({
        metadata: {
            ...product.metadata,
            privateNote: "internal-information"
        }
    });

    assert.equal(
        JSON.stringify(result.publicData)
            .includes("internal-information"),
        false
    );
});

test("Product without download accepted", () => {
    const result = invoke({
        metadata: {
            category: "Music"
        }
    });

    assert.equal(result.privateData, null);
    assert.equal(
        result.publicData.hasDownload,
        false
    );
});

test("Inactive product unpublished", () => {
    assert.equal(
        invoke({ active: false }).publish,
        false
    );
});

test("Inactive price unpublished", () => {
    assert.equal(
        invoke({}, { active: false }).publish,
        false
    );
});

test("Expanded default price accepted", () => {
    assert.equal(
        invoke({
            default_price: {
                id: "price_Example"
            }
        }).publish,
        true
    );
});

test("Expanded price product accepted", () => {
    assert.equal(
        invoke({}, {
            product: {
                id: "prod_Example"
            }
        }).publish,
        true
    );
});

test("Merchandise inventory preserved", () => {
    const result = invoke({
        metadata: {
            category: "Merch",
            stock: "25"
        }
    });

    assert.equal(result.publicData.stock, 25);
});

test("Zero merchandise stock preserved", () => {
    const result = invoke({
        metadata: {
            category: "Merch",
            stock: "0"
        }
    });

    assert.equal(result.publicData.stock, 0);
});

test("Storage allocation preserved", () => {
    const result = invoke({
        metadata: {
            category: "Storage",
            storageCapacityGB: "100"
        }
    });

    assert.equal(
        result.publicData.storageCapacityGB,
        100
    );
});

for (const interval of ["day", "week", "month", "year"]) {
    test("Recurring subscription excluded: " + interval, () => {
        const result = invoke({}, {
            type: "recurring",
            recurring: {
                interval,
                interval_count: 1,
                usage_type: "licensed"
            }
        });

        assert.equal(result.publish, false);
        assert.equal(result.reason, "subscription-excluded");
        assert.equal(result.collection, undefined);
        assert.equal(result.publicData, undefined);
        assert.equal(result.privateData, undefined);
        assert.ok(Object.isFrozen(result));
    });
}

test("One-time VIP membership excluded", () => {
    const result = invoke({
        metadata: {
            category: "VIP",
            isVIP: "true"
        }
    });

    assert.equal(result.publish, false);
    assert.equal(result.reason, "membership-excluded");
    assert.equal(result.publicData, undefined);
});

test("VIP category excluded without membership flag", () => {
    assert.equal(invoke({
        metadata: { category: "VIP" }
    }).publish, false);
});

test("VIP flag cannot bypass category exclusion", () => {
    assert.equal(invoke({
        metadata: {
            category: "Digital",
            isVIP: "true"
        }
    }).publish, false);
});

test("AI system product excluded", () => {
    assert.equal(invoke({
        metadata: {
            category: "Digital",
            system: "ai"
        }
    }).publish, false);
});

test("AI system metadata normalized", () => {
    assert.equal(invoke({
        metadata: {
            category: "Digital",
            system: " AI "
        }
    }).publish, false);
});

test("Recurring price without category excluded", () => {
    assert.equal(invoke({
        metadata: {}
    }, {
        type: "recurring",
        recurring: { interval: "month" }
    }).publish, false);
});

test("Regular one-time product preserved", () => {
    const result = invoke();

    assert.equal(result.publish, true);
    assert.equal(result.collection, "products");
    assert.equal(result.publicData.price, 19.99);
    assert.equal(result.publicData.hasDownload, true);
    assert.ok(result.privateData.downloadUrl);
});

test("One-time price with recurring configuration excluded", () => {
    assert.equal(invoke({}, {
        type: "one_time",
        recurring: { interval: "month" }
    }).publish, false);
});

for (const [field, value] of [
    ["id", "../invalid"],
    ["deleted", true],
    ["livemode", false],
    ["name", ""],
    ["description", 123],
    ["default_price", "price_Different"],
    ["images", ["http://example.com/image.png"]],
    ["images", ["javascript:alert(1)"]]
]) {
    test("Invalid product rejected: " + field, () => {
        rejected(() => invoke({
            [field]: value
        }));
    });
}

for (const [field, value] of [
    ["id", "invalid"],
    ["product", "prod_Different"],
    ["livemode", false],
    ["currency", "eur"],
    ["unit_amount", 0],
    ["unit_amount", -1],
    ["unit_amount", 1.5],
    ["unit_amount", "1999"],
    ["billing_scheme", "tiered"],
    ["custom_unit_amount", {}],
    ["transform_quantity", {}],
    ["type", "unknown"]
]) {
    test("Invalid price rejected: " + field, () => {
        rejected(() => invoke({}, {
            [field]: value
        }));
    });
}

for (const metadata of [
    {},
    { category: "Unknown" },
    { category: "Merch" },
    { category: "Merch", stock: "-1" },
    { category: "Merch", stock: "1.5" },
    { category: "Storage" },
    { category: "Storage", storageCapacityGB: "0" },
    { category: "VIP", isVIP: "yes" },
    {
        category: "Digital",
        downloadUrl: "http://example.com/file"
    },
    {
        category: "Digital",
        downloadUrl: "javascript:alert(1)"
    },
    {
        category: "Digital",
        downloadUrl:
            "https://user:password@example.com/file"
    }
]) {
    test(
        "Invalid metadata rejected: " +
        JSON.stringify(metadata),
        () => {
            rejected(() => invoke({ metadata }));
        }
    );
}

for (const [field, value] of [
    ["interval", "week"],
    ["interval_count", 2],
    ["usage_type", "metered"],
    ["trial_period_days", 30]
]) {
    test("Recurring configuration excluded: " + field, () => {
        const result = invoke({}, {
            type: "recurring",
            recurring: {
                interval: "month",
                interval_count: 1,
                usage_type: "licensed",
                [field]: value
            }
        });

        assert.equal(result.publish, false);
        assert.equal(result.reason, "subscription-excluded");
        assert.equal(result.publicData, undefined);
    });
}

test("Missing payment environment rejected", () => {
    assert.throws(
        () => invoke({}, {}, null),
        error => error.status === 503
    );
});

test("Normalized catalog result immutable", () => {
    const result = invoke();

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.publicData));
    assert.ok(Object.isFrozen(result.privateData));
});

console.log(
    "\nStripe catalog normalization tests passed: " +
    passed + "/" + passed
);