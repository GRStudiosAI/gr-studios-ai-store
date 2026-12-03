import assert from "node:assert/strict";

import {
    validateCatalogFulfillment
} from "./checkoutCatalog.js";

import {
    normalizeStripeCatalogEntry
} from "./stripeCatalogNormalization.js";

let passed = 0;

function test(name, callback) {
    callback();
    passed++;
    console.log("[PASS] " + name);
}

const productId = "prod_Example";
const priceId = "price_Example";

const privateData = {
    stripeProductId: productId,
    stripePriceId: priceId,
    downloadUrl: "https://example.com/private-package"
};

function invoke(data) {
    return validateCatalogFulfillment(
        data,
        productId,
        priceId
    );
}

function reject(data) {
    assert.throws(
        () => invoke(data),
        error => error.status === 409
    );
}

test("Stripe fulfillment URL accepted", () => {
    assert.equal(invoke(privateData), true);
});

test("Legacy R2 fulfillment preserved", () => {
    assert.equal(invoke({
        downloadObjectKey:
            "products/12345678-1234-1234-1234-123456789abc/downloads/package.zip"
    }), true);
});

test("Missing fulfillment denied", () => {
    reject({});
});

test("Null fulfillment denied", () => {
    reject(null);
});

test("Array fulfillment denied", () => {
    reject([]);
});

test("Mismatched Stripe product denied", () => {
    reject({
        ...privateData,
        stripeProductId: "prod_Other"
    });
});

test("Mismatched Stripe price denied", () => {
    reject({
        ...privateData,
        stripePriceId: "price_Other"
    });
});

test("Missing Stripe ownership denied", () => {
    reject({
        downloadUrl: privateData.downloadUrl
    });
});

test("Ambiguous fulfillment denied", () => {
    reject({
        ...privateData,
        downloadObjectKey:
            "products/12345678-1234-1234-1234-123456789abc/downloads/package.zip"
    });
});

for (const value of [
    "",
    null,
    123,
    {},
    "http://example.com/file",
    "javascript:alert(1)",
    "file:///private/file",
    "https://user:password@example.com/file",
    "../private-file",
    "https://example.com/" + "a".repeat(2048)
]) {
    test("Invalid fulfillment URL denied", () => {
        reject({
            ...privateData,
            downloadUrl: value
        });
    });
}

test("Invalid legacy R2 key denied", () => {
    reject({
        downloadObjectKey:
            "https://example.com/package.zip"
    });
});

test("Legacy R2 traversal denied", () => {
    reject({
        downloadObjectKey:
            "products/../downloads/package.zip"
    });
});

test("Stripe normalization and checkout compatible", () => {
    const result = normalizeStripeCatalogEntry({
        product: {
            id: productId,
            active: true,
            livemode: true,
            name: "Digital Product",
            description: "Digital package",
            default_price: priceId,
            images: [],
            metadata: {
                category: "Digital",
                downloadUrl: privateData.downloadUrl
            }
        },
        price: {
            id: priceId,
            product: productId,
            active: true,
            livemode: true,
            currency: "usd",
            unit_amount: 1999,
            billing_scheme: "per_unit",
            type: "one_time",
            recurring: null
        },
        expectedLiveMode: true
    });

    assert.equal(
        invoke(result.privateData),
        true
    );

    assert.equal(
        result.publicData.hasDownload,
        true
    );

    assert.equal(
        JSON.stringify(result.publicData)
            .includes(privateData.downloadUrl),
        false
    );
});

test("Fulfillment validation returns no private URL", () => {
    assert.equal(
        typeof invoke(privateData),
        "boolean"
    );
});

const alternatePriceId = "price_Alternate";

const multiPricePrivateData = {
    ...privateData,
    stripePriceIds: [
        priceId,
        alternatePriceId
    ]
};

test("Default price remains authorized", () => {
    assert.equal(
        invoke(multiPricePrivateData),
        true
    );
});

test("Alternate product price authorized", () => {
    assert.equal(
        validateCatalogFulfillment(
            multiPricePrivateData,
            productId,
            alternatePriceId
        ),
        true
    );
});

test("Unlisted price denied", () => {
    assert.throws(
        () => validateCatalogFulfillment(
            multiPricePrivateData,
            productId,
            "price_Unlisted"
        ),
        error => error.status === 409
    );
});

test("Alternate price cannot bypass product ownership", () => {
    assert.throws(
        () => validateCatalogFulfillment(
            multiPricePrivateData,
            "prod_Foreign",
            alternatePriceId
        ),
        error => error.status === 409
    );
});

test("Legacy single-price record rejects alternate price", () => {
    assert.throws(
        () => validateCatalogFulfillment(
            privateData,
            productId,
            alternatePriceId
        ),
        error => error.status === 409
    );
});

for (const inventory of [
    null,
    undefined,
    {},
    "price_Example",
    [],
    [alternatePriceId],
    [priceId, priceId],
    [priceId, "invalid"],
    [priceId, null],
    [priceId, 123]
]) {
    test("Invalid private price inventory denied", () => {
        reject({
            ...privateData,
            stripePriceIds: inventory
        });
    });
}

test("Multi-price record requires default price", () => {
    reject({
        ...multiPricePrivateData,
        stripePriceId: undefined
    });
});

test("Multi-price record requires product ownership", () => {
    reject({
        ...multiPricePrivateData,
        stripeProductId: undefined
    });
});

test("Multi-price record rejects ambiguous fulfillment", () => {
    reject({
        ...multiPricePrivateData,
        downloadObjectKey:
            "products/12345678-1234-1234-1234-123456789abc/downloads/package.zip"
    });
});

test("Multi-price fulfillment returns no private data", () => {
    const result = validateCatalogFulfillment(
        multiPricePrivateData,
        productId,
        alternatePriceId
    );

    assert.equal(result, true);
    assert.equal(typeof result, "boolean");
});

test("Multi-price authorization preserves source inventory", () => {
    const inventory = Object.freeze([
        priceId,
        alternatePriceId
    ]);

    const data = Object.freeze({
        ...privateData,
        stripePriceIds: inventory
    });

    assert.equal(
        validateCatalogFulfillment(
            data,
            productId,
            alternatePriceId
        ),
        true
    );

    assert.deepEqual(inventory, [
        priceId,
        alternatePriceId
    ]);
});

console.log(
    "\nStripe fulfillment compatibility tests passed: " +
    passed + "/" + passed
);