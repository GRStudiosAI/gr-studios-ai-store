import assert from "node:assert/strict";

import {
    validatePaymentBody,
    validateCatalogId,
    validateCustomerIdentity,
    validateCatalogAmount,
    validateStoreReturnUrl,
    validateStripeCustomerId,
    verifyStripeCustomerOwnership,
    validateStripePriceId,
    validatePrivateDownloadKey
} from "./paymentSecurity.js";

let passed = 0;

function test(name, callback) {
    callback();
    passed++;
    console.log(`[PASS] ${name}`);
}

function denied(callback, status) {
    assert.throws(
        callback,
        error => error.status === status
    );
}

const uid = "customer_123";

const billingCustomer = {
    id: "cus_Example123",
    deleted: false,
    livemode: false,
    metadata: { userId: uid }
};

test("Valid request body accepted", () => {
    assert.deepEqual(validatePaymentBody({}), {});
});

test("Missing request body rejected", () => {
    denied(() => validatePaymentBody(null), 400);
});

test("Array request body rejected", () => {
    denied(() => validatePaymentBody([]), 400);
});

test("String request body rejected", () => {
    denied(() => validatePaymentBody("invalid"), 400);
});

test("Valid catalog identifier accepted", () => {
    assert.equal(validateCatalogId("product_123"), "product_123");
});

test("Catalog path traversal rejected", () => {
    denied(() => validateCatalogId("../products"), 400);
});

test("Oversized catalog identifier rejected", () => {
    denied(() => validateCatalogId("a".repeat(129)), 400);
});

test("Empty catalog identifier rejected", () => {
    denied(() => validateCatalogId(""), 400);
});

test("Authenticated customer accepted", () => {
    assert.equal(validateCustomerIdentity({ uid }, uid), uid);
});

test("Missing customer rejected", () => {
    denied(() => validateCustomerIdentity(null), 401);
});

test("Cross-account request rejected", () => {
    denied(
        () => validateCustomerIdentity({ uid }, "other_user"),
        403
    );
});

test("Reserved guest identity rejected", () => {
    denied(
        () => validateCustomerIdentity({ uid: "guest_user" }),
        401
    );
});

test("Invalid customer path rejected", () => {
    denied(
        () => validateCustomerIdentity({ uid: "users/other" }),
        401
    );
});

test("Valid USD amount converted to cents", () => {
    assert.deepEqual(
        validateCatalogAmount(19.99, "USD"),
        { amount: 1999, currency: "usd" }
    );
});

test("Floating point representation handled", () => {
    assert.equal(validateCatalogAmount(0.1 + 0.2).amount, 30);
});

test("Zero amount rejected", () => {
    denied(() => validateCatalogAmount(0), 409);
});

test("Negative amount rejected", () => {
    denied(() => validateCatalogAmount(-10), 409);
});

test("String amount rejected", () => {
    denied(() => validateCatalogAmount("19.99"), 409);
});

test("Non-finite amount rejected", () => {
    denied(() => validateCatalogAmount(Infinity), 409);
});

test("Fractional cent rejected", () => {
    denied(() => validateCatalogAmount(1.001), 409);
});

test("Unsupported currency rejected", () => {
    denied(() => validateCatalogAmount(10, "EUR"), 409);
});

test("Default billing return URL accepted", () => {
    assert.equal(
        validateStoreReturnUrl(),
        "https://store.grstudios.shop/account"
    );
});

test("Store checkout return URL accepted", () => {
    const url = "https://store.grstudios.shop/?checkout=success";
    assert.equal(validateStoreReturnUrl(url), url);
});

test("External return URL rejected", () => {
    denied(
        () => validateStoreReturnUrl("https://example.com"),
        400
    );
});

test("Insecure return URL rejected", () => {
    denied(
        () => validateStoreReturnUrl("http://store.grstudios.shop"),
        400
    );
});

test("Deceptive return hostname rejected", () => {
    denied(
        () => validateStoreReturnUrl(
            "https://store.grstudios.shop.example.com"
        ),
        400
    );
});

test("Return URL credentials rejected", () => {
    denied(
        () => validateStoreReturnUrl(
            "https://user:pass@store.grstudios.shop"
        ),
        400
    );
});

test("Invalid return URL type rejected", () => {
    denied(() => validateStoreReturnUrl({}), 400);
});

test("Valid Stripe customer identifier accepted", () => {
    assert.equal(
        validateStripeCustomerId("cus_Example123"),
        "cus_Example123"
    );
});

test("Invalid Stripe customer identifier rejected", () => {
    denied(() => validateStripeCustomerId("price_Example"), 409);
});

test("Owned Stripe billing profile accepted", () => {
    assert.equal(
        verifyStripeCustomerOwnership(
            billingCustomer,
            billingCustomer.id,
            uid,
            false
        ),
        billingCustomer
    );
});

test("Cross-account Stripe profile rejected", () => {
    denied(
        () => verifyStripeCustomerOwnership(
            billingCustomer,
            billingCustomer.id,
            "other_user",
            false
        ),
        403
    );
});

test("Deleted Stripe customer rejected", () => {
    denied(
        () => verifyStripeCustomerOwnership(
            { ...billingCustomer, deleted: true },
            billingCustomer.id,
            uid,
            false
        ),
        403
    );
});

test("Payment environment mismatch rejected", () => {
    denied(
        () => verifyStripeCustomerOwnership(
            billingCustomer,
            billingCustomer.id,
            uid,
            true
        ),
        403
    );
});

test("Missing payment environment rejected", () => {
    denied(
        () => verifyStripeCustomerOwnership(
            billingCustomer,
            billingCustomer.id,
            uid
        ),
        503
    );
});

test("Stripe customer identifier mismatch rejected", () => {
    denied(
        () => verifyStripeCustomerOwnership(
            billingCustomer,
            "cus_Other123",
            uid,
            false
        ),
        403
    );
});

test("Valid Stripe price identifier accepted", () => {
    assert.equal(
        validateStripePriceId("price_Example123"),
        "price_Example123"
    );
});

test("Invalid Stripe price identifier rejected", () => {
    denied(() => validateStripePriceId("prod_Example"), 409);
});

test("Valid private download key accepted", () => {
    const key =
        "products/12345678-1234-1234-1234-123456789abc/downloads/package.zip";

    assert.equal(validatePrivateDownloadKey(key), key);
});

test("External download URL rejected", () => {
    denied(
        () => validatePrivateDownloadKey(
            "https://example.com/package.zip"
        ),
        409
    );
});

test("Download path traversal rejected", () => {
    denied(
        () => validatePrivateDownloadKey("../package.zip"),
        409
    );
});

console.log(`Payment security tests passed: ${passed}/41`);

assert.equal(passed, 41);
