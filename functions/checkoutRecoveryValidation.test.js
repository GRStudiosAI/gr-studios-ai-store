import test from "node:test";
import assert from "node:assert/strict";

import {
    validateCheckoutRecovery,
    requireAutomaticCheckoutRecovery,
    CHECKOUT_RECOVERY_POLICY,
    MAX_CHECKOUT_RECOVERY_AGE_MS
} from "./checkoutRecoveryValidation.js";

import {
    prepareCheckoutIntentIdentity
} from "./checkoutIntentIdentity.js";

import {
    buildCheckoutSessionParameters
} from "./checkoutSessionParameters.js";

function fixture() {
    const now = Date.now();

    const timestamp = value => ({
        toMillis: () => value
    });

    const item = {
        kind: "product",
        itemId: "product_test",
        name: "Test product",
        category: "Music",
        quantity: 1,
        unitAmount: 500,
        currency: "usd",
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null,
        stripeProductId: "prod_Test123",
        stripePriceId: "price_Test123",
        hasDownload: true,
        storageCapacityGB: null,
        requiresShipping: false
    };

    const input = {
        now,
        requestId: "request_test_123456789",
        expectedLiveMode: false,

        billing: {
            uid: "customer_test",
            stripeCustomerId: "cus_Test123"
        },

        verified: {
            catalog: {
                kind: "product",
                mode: "payment",
                currency: "usd",
                subtotal: 500,
                items: [item],
                requiresShipping: false,
                successUrl:
                    "https://store.grstudios.shop/?checkout=success",
                cancelUrl:
                    "https://store.grstudios.shop/"
            },

            lineItems: [{
                price: "price_Test123",
                quantity: 1
            }]
        }
    };

    function rebuild() {
        const identity =
            prepareCheckoutIntentIdentity(input);

        const parameters =
            buildCheckoutSessionParameters({
                verified: input.verified,
                billing: input.billing,
                intentId: identity.intentId
            });

        const catalog = input.verified.catalog;

        const items = catalog.items.map(item => {
            const { kind, ...stored } = item;
            return stored;
        });

        input.record = {
            ...identity,
            status: "creating",
            mode: catalog.mode,
            currency: catalog.currency,
            subtotal: catalog.subtotal,
            requiresShipping:
                catalog.requiresShipping,
            items,
            parameters: structuredClone(parameters),
            stripeSessionId: null,
            sessionLockToken:
                "12345678-1234-4234-8234-123456789abc",
            createdAt: timestamp(now - 10000),
            updatedAt: timestamp(now - 5000),
            sessionLockAcquiredAt:
                timestamp(now - 5000)
        };
    }

    rebuild();

    return {
        input,
        timestamp,
        rebuild,

        get record() {
            return input.record;
        },

        existingSession() {
            const record = input.record;

            record.status = "session_created";
            record.stripeSessionId =
                input.expectedLiveMode
                    ? "cs_live_Example123"
                    : "cs_test_Example123";

            record.sessionCompletionToken =
                record.sessionLockToken;

            record.sessionLockToken = null;
            record.sessionLockAcquiredAt = null;

            record.sessionCreatedAt =
                timestamp(now - 2000);

            record.updatedAt =
                timestamp(now - 2000);

            record.stripeSessionExpiresAt =
                Math.floor(now / 1000) + 1800;
        }
    };
}

const validate = validateCheckoutRecovery;

function reject(f, status = 409) {
    assert.throws(
        () => validate(f.input),
        error => error.status === status
    );
}

test("interrupted checkout permits reconciliation only", () => {
    const f = fixture();
    const result = validate(f.input);

    assert.equal(
        result.recoveryAction,
        "reconcile_only"
    );

    assert.equal(
        result.automaticReplayAllowed,
        false
    );

    assert.equal(
        result.sessionRecreationAllowed,
        false
    );
});

test("existing session permits retrieval only", () => {
    const f = fixture();
    f.existingSession();

    const result = validate(f.input);

    assert.equal(
        result.recoveryAction,
        "retrieve_existing"
    );

    assert.equal(
        result.stripeSessionId,
        f.record.stripeSessionId
    );

    assert.equal(
        result.sessionRecreationAllowed,
        false
    );
});

test("expired local session still requires Stripe retrieval", () => {
    const f = fixture();
    f.existingSession();

    f.record.stripeSessionExpiresAt =
        Math.floor(f.input.now / 1000) - 1;

    assert.equal(
        validate(f.input).recoveryAction,
        "retrieve_existing"
    );
});

test("different customer cannot recover intent", () => {
    const f = fixture();

    f.input.billing.uid = "another_customer";

    reject(f, 403);
});

test("missing intent rejected", () => {
    const f = fixture();
    f.input.record = null;
    reject(f);
});

for (const [field, value] of [
    ["version", 2],
    ["intentId", "c".repeat(64)],
    ["fingerprint", "c".repeat(64)],
    ["stripeCustomerId", "cus_Other123"],
    ["expectedLiveMode", true],
    ["idempotencyKey", "incorrect-key"],
    ["mode", "subscription"],
    ["currency", "eur"],
    ["subtotal", 700],
    ["requiresShipping", true]
]) {
    test(`rejects stored ${field} mismatch`, () => {
        const f = fixture();
        f.record[field] = value;
        reject(f);
    });
}

test("changed request identifier rejected", () => {
    const f = fixture();

    f.input.requestId =
        "another_request_123456";

    reject(f);
});

test("changed Stripe parameters rejected", () => {
    const f = fixture();

    f.record.parameters.line_items[0].quantity = 2;

    reject(f);
});

test("changed stored product rejected", () => {
    const f = fixture();

    f.record.items[0].unitAmount = 700;

    reject(f);
});

test("changed current catalog rejected", () => {
    const f = fixture();

    f.input.verified.catalog.items[0].unitAmount = 700;
    f.input.verified.catalog.subtotal = 700;

    reject(f);
});

for (const status of [
    "prepared",
    "completed",
    "expired",
    "failed",
    "unknown",
    null
]) {
    test(`rejects unsupported recovery status ${status}`, () => {
        const f = fixture();
        f.record.status = status;
        reject(f);
    });
}

test("missing creation timestamp rejected", () => {
    const f = fixture();
    f.record.createdAt = null;
    reject(f);
});

test("missing update timestamp rejected", () => {
    const f = fixture();
    f.record.updatedAt = null;
    reject(f);
});

test("missing lock timestamp rejected", () => {
    const f = fixture();
    f.record.sessionLockAcquiredAt = null;
    reject(f);
});

test("invalid lock token rejected", () => {
    const f = fixture();
    f.record.sessionLockToken = "invalid";
    reject(f);
});

test("future timestamp rejected", () => {
    const f = fixture();

    f.record.updatedAt =
        f.timestamp(f.input.now + 10000);

    reject(f);
});

test("lock preceding intent creation rejected", () => {
    const f = fixture();

    f.record.sessionLockAcquiredAt =
        f.timestamp(f.input.now - 20000);

    reject(f);
});

test("invalid timestamp result rejected", () => {
    const f = fixture();

    f.record.createdAt = {
        toMillis: () => NaN
    };

    reject(f);
});

test("old uncertain lock requires manual reconciliation", () => {
    const f = fixture();

    const old =
        f.input.now -
        MAX_CHECKOUT_RECOVERY_AGE_MS;

    f.record.createdAt =
        f.timestamp(old - 1000);

    f.record.sessionLockAcquiredAt =
        f.timestamp(old);

    reject(f);
});

test("creating intent cannot already contain session", () => {
    const f = fixture();

    f.record.stripeSessionId =
        "cs_test_Existing123";

    reject(f);
});

test("creating intent cannot contain completion token", () => {
    const f = fixture();

    f.record.sessionCompletionToken =
        f.record.sessionLockToken;

    reject(f);
});

test("existing session rejects wrong environment", () => {
    const f = fixture();
    f.existingSession();

    f.record.stripeSessionId =
        "cs_live_Example123";

    reject(f);
});

test("existing session rejects invalid identifier", () => {
    const f = fixture();
    f.existingSession();

    f.record.stripeSessionId =
        "invalid";

    reject(f);
});

test("existing session rejects residual creation lock", () => {
    const f = fixture();
    f.existingSession();

    f.record.sessionLockToken =
        f.record.sessionCompletionToken;

    reject(f);
});

test("existing session rejects missing completion token", () => {
    const f = fixture();
    f.existingSession();

    f.record.sessionCompletionToken = null;

    reject(f);
});

test("existing session rejects invalid expiry", () => {
    const f = fixture();
    f.existingSession();

    f.record.stripeSessionExpiresAt = -1;

    reject(f);
});

test("existing session rejects missing creation timestamp", () => {
    const f = fixture();
    f.existingSession();

    f.record.sessionCreatedAt = null;

    reject(f);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`recurring ${interval} recovery remains supported`, () => {
        const f = fixture();

        const catalog =
            f.input.verified.catalog;

        const item = catalog.items[0];

        item.billingType = "recurring";
        item.billingInterval = interval;
        item.billingIntervalCount = 1;

        catalog.mode = "subscription";

        f.rebuild();

        assert.equal(
            validate(f.input).recoveryAction,
            "reconcile_only"
        );

        f.existingSession();

        assert.equal(
            validate(f.input).recoveryAction,
            "retrieve_existing"
        );
    });
}

test("mixed product recovery remains supported", () => {
    const f = fixture();

    const catalog =
        f.input.verified.catalog;

    catalog.kind = "cart";
    catalog.mode = "subscription";

    catalog.items.push({
        ...catalog.items[0],
        itemId: "product_second",
        stripeProductId: "prod_Other123",
        stripePriceId: "price_Other123",
        billingType: "recurring",
        billingInterval: "month",
        billingIntervalCount: 1
    });

    f.input.verified.lineItems.push({
        price: "price_Other123",
        quantity: 1
    });

    catalog.subtotal = 1000;

    f.rebuild();

    assert.equal(
        validate(f.input).recoveryAction,
        "reconcile_only"
    );
});

for (const kind of [
    "membership",
    "subscription",
    "donation"
]) {
    test(`rejects ${kind} checkout recovery`, () => {
        const f = fixture();

        f.input.verified.catalog.items[0].kind =
            kind;

        reject(f);
    });
}

test("live environment recovery remains isolated", () => {
    const f = fixture();

    f.input.expectedLiveMode = true;

    f.rebuild();
    f.existingSession();

    assert.match(
        validate(f.input).stripeSessionId,
        /^cs_live_/
    );
});

test("recovery does not expose private tokens", () => {
    const f = fixture();

    const result = validate(f.input);

    assert.equal(
        result.sessionLockToken,
        undefined
    );

    assert.equal(
        result.idempotencyKey,
        undefined
    );

    assert.equal(
        result.parameters,
        undefined
    );
});

test("recovery validation does not modify record", () => {
    const f = fixture();

    const before = JSON.stringify(f.record);

    validate(f.input);

    assert.equal(
        JSON.stringify(f.record),
        before
    );
});

test("recovery result is immutable", () => {
    const f = fixture();

    assert.ok(
        Object.isFrozen(validate(f.input))
    );
});

test("automatic recovery remains disabled", () => {
    assert.throws(
        requireAutomaticCheckoutRecovery,
        error => error.status === 503
    );

    assert.equal(
        CHECKOUT_RECOVERY_POLICY.automaticReplay,
        false
    );

    assert.equal(
        CHECKOUT_RECOVERY_POLICY.automaticLockExpiration,
        false
    );

    assert.equal(
        CHECKOUT_RECOVERY_POLICY.automaticLockRelease,
        false
    );

    assert.equal(
        CHECKOUT_RECOVERY_POLICY.automaticSessionRecreation,
        false
    );

    assert.equal(
        CHECKOUT_RECOVERY_POLICY.manualReconciliationRequired,
        true
    );

    assert.ok(
        Object.isFrozen(CHECKOUT_RECOVERY_POLICY)
    );
});