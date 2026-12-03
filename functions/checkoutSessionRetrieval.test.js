import test from "node:test";
import assert from "node:assert/strict";

import {
    executeCheckoutSessionRetrieval,
    retrieveCheckoutSession
} from "./checkoutSessionRetrieval.js";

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

    let reads = 0;
    let stripeCalls = 0;

    const controls = {
        missing: false,
        databaseFailure: false,
        stripeFailure: false
    };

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

    let identity;
    let record;
    let session;

    function rebuild() {
        identity = prepareCheckoutIntentIdentity(input);

        const parameters =
            buildCheckoutSessionParameters({
                verified: input.verified,
                billing: input.billing,
                intentId: identity.intentId
            });

        const catalog = input.verified.catalog;

        record = {
            ...identity,
            status: "session_created",
            mode: catalog.mode,
            currency: catalog.currency,
            subtotal: catalog.subtotal,
            requiresShipping: catalog.requiresShipping,

            items: catalog.items.map(item => {
                const { kind, ...stored } = item;
                return stored;
            }),

            parameters: structuredClone(parameters),

            stripeSessionId: input.expectedLiveMode
                ? "cs_live_Example123"
                : "cs_test_Example123",

            stripeSessionExpiresAt:
                Math.floor(now / 1000) + 1800,

            sessionCompletionToken:
                "12345678-1234-4234-8234-123456789abc",

            sessionLockToken: null,
            sessionLockAcquiredAt: null,

            createdAt: timestamp(now - 10000),
            updatedAt: timestamp(now - 2000),
            sessionCreatedAt: timestamp(now - 2000)
        };

        session = {
            object: "checkout.session",
            id: record.stripeSessionId,
            livemode: identity.expectedLiveMode,
            customer: identity.stripeCustomerId,
            client_reference_id: identity.intentId,

            metadata: {
                system: "store",
                uid: identity.uid,
                checkoutIntentId: identity.intentId
            },

            mode: record.mode,
            currency: record.currency,
            amount_subtotal: record.subtotal,
            expires_at: record.stripeSessionExpiresAt,
            status: "open",
            payment_status: "unpaid",

            url:
                "https://checkout.stripe.com/c/pay/" +
                record.stripeSessionId
        };
    }

    rebuild();

    input.db = {
        collection(name) {
            assert.equal(
                name,
                "store_checkout_intents"
            );

            return {
                doc(id) {
                    assert.equal(id, identity.intentId);

                    return {
                        async get() {
                            reads++;

                            if (controls.databaseFailure) {
                                throw new Error(
                                    "Private database failure"
                                );
                            }

                            return {
                                exists: !controls.missing,
                                data: () => record
                            };
                        }
                    };
                }
            };
        }
    };

    input.stripe = {
        checkout: {
            sessions: {
                async retrieve(id) {
                    stripeCalls++;

                    assert.equal(
                        id,
                        record.stripeSessionId
                    );

                    if (controls.stripeFailure) {
                        throw new Error(
                            "Private Stripe failure"
                        );
                    }

                    return session;
                },

                async create() {
                    assert.fail(
                        "Session recreation prohibited"
                    );
                },

                async expire() {
                    assert.fail(
                        "Session mutation prohibited"
                    );
                }
            }
        }
    };

    return {
        input,
        controls,
        rebuild,
        timestamp,

        get record() {
            return record;
        },

        get session() {
            return session;
        },

        get reads() {
            return reads;
        },

        get stripeCalls() {
            return stripeCalls;
        }
    };
}

const execute = executeCheckoutSessionRetrieval;

async function reject(f, status = 409) {
    await assert.rejects(
        () => execute(f.input),
        error => error.status === status
    );
}

test("existing open session can be resumed", async () => {
    const f = fixture();

    const result = await execute(f.input);

    assert.equal(result.status, "open");

    assert.equal(
        result.recoveryAction,
        "resume_existing"
    );

    assert.equal(result.url, f.session.url);
    assert.equal(f.reads, 1);
    assert.equal(f.stripeCalls, 1);

    assert.equal(
        result.sessionRecreationAllowed,
        false
    );
});

for (const paymentStatus of [
    "paid",
    "unpaid",
    "no_payment_required"
]) {
    test(`completed session with ${paymentStatus} requires reconciliation`,
        async () => {
            const f = fixture();

            f.session.status = "complete";
            f.session.payment_status = paymentStatus;
            f.session.url = null;

            const result = await execute(f.input);

            assert.equal(result.status, "complete");

            assert.equal(
                result.paymentStatus,
                paymentStatus
            );

            assert.equal(
                result.recoveryAction,
                "reconcile_only"
            );

            assert.equal(result.url, undefined);
        }
    );
}

test("expired session cannot be resumed", async () => {
    const f = fixture();

    f.session.status = "expired";
    f.session.url = null;

    const result = await execute(f.input);

    assert.equal(result.status, "expired");
    assert.equal(result.url, undefined);

    assert.equal(
        result.sessionRecreationAllowed,
        false
    );
});

test("locally expired open session fails closed", async () => {
    const f = fixture();

    const expiry =
        Math.floor(f.input.now / 1000) - 1;

    f.record.stripeSessionExpiresAt = expiry;
    f.session.expires_at = expiry;

    await reject(f);
});

test("missing checkout intent avoids Stripe", async () => {
    const f = fixture();

    f.controls.missing = true;

    await reject(f, 404);

    assert.equal(f.stripeCalls, 0);
});

test("wrong stored owner avoids Stripe", async () => {
    const f = fixture();

    f.record.uid = "another_customer";

    await reject(f, 403);

    assert.equal(f.stripeCalls, 0);
});

test("invalid fingerprint avoids Stripe", async () => {
    const f = fixture();

    f.record.fingerprint = "a".repeat(64);

    await reject(f);

    assert.equal(f.stripeCalls, 0);
});

test("interrupted creation cannot retrieve unknown session",
    async () => {
        const f = fixture();

        f.record.status = "creating";
        f.record.stripeSessionId = null;

        f.record.sessionLockToken =
            f.record.sessionCompletionToken;

        f.record.sessionCompletionToken = null;

        f.record.sessionLockAcquiredAt =
            f.timestamp(f.input.now - 5000);

        await reject(f);

        assert.equal(f.stripeCalls, 0);
    }
);

for (const [field, value] of [
    ["object", "payment_intent"],
    ["id", "cs_test_Other123"],
    ["livemode", true],
    ["customer", "cus_Other123"],
    ["client_reference_id", "incorrect"],
    ["mode", "subscription"],
    ["currency", "eur"],
    ["amount_subtotal", 999],
    ["expires_at", 1],
    ["status", "unknown"],
    ["payment_status", "unknown"],
    ["payment_status", "paid"]
]) {
    test(`rejects invalid session ${field}: ${value}`,
        async () => {
            const f = fixture();

            f.session[field] = value;

            await reject(f);
        }
    );
}

for (const [field, value] of [
    ["system", "ai"],
    ["uid", "another_customer"],
    ["checkoutIntentId", "incorrect"]
]) {
    test(`rejects incorrect session metadata ${field}`,
        async () => {
            const f = fixture();

            f.session.metadata[field] = value;

            await reject(f);
        }
    );
}

for (const url of [
    null,
    "",
    "invalid",
    "http://checkout.stripe.com/c/pay/example",
    "https://example.com/c/pay/example",
    "https://checkout.stripe.com.example.com/c/pay/example",
    "https://user@checkout.stripe.com/c/pay/example",
    "https://checkout.stripe.com/incorrect",
    "https://checkout.stripe.com:8443/c/pay/example"
]) {
    test(`rejects unsafe checkout URL ${url}`,
        async () => {
            const f = fixture();

            f.session.url = url;

            await reject(f);
        }
    );
}

test("database failure avoids Stripe", async () => {
    const f = fixture();

    f.controls.databaseFailure = true;

    await reject(f, 503);

    assert.equal(f.stripeCalls, 0);
});

test("Stripe failure returns sanitized error", async () => {
    const f = fixture();

    f.controls.stripeFailure = true;

    await assert.rejects(
        () => execute(f.input),
        error =>
            error.status === 503 &&
            !error.message.includes(
                "Private Stripe failure"
            )
    );
});

test("missing Stripe connection fails safely", async () => {
    const f = fixture();

    delete f.input.stripe;

    await reject(f, 503);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`recurring ${interval} session retrieval`,
        async () => {
            const f = fixture();

            const catalog =
                f.input.verified.catalog;

            catalog.mode = "subscription";

            catalog.items[0].billingType =
                "recurring";

            catalog.items[0].billingInterval =
                interval;

            catalog.items[0].billingIntervalCount =
                1;

            f.rebuild();

            const result = await execute(f.input);

            assert.equal(
                result.recoveryAction,
                "resume_existing"
            );
        }
    );
}

test("mixed cart session retrieval", async () => {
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
        (await execute(f.input)).status,
        "open"
    );
});

test("live environment remains isolated", async () => {
    const f = fixture();

    f.input.expectedLiveMode = true;

    f.rebuild();

    const result = await execute(f.input);

    assert.match(
        result.stripeSessionId,
        /^cs_live_/
    );
});

test("retrieval does not modify checkout record", async () => {
    const f = fixture();

    const before = JSON.stringify(f.record);

    await execute(f.input);

    assert.equal(
        JSON.stringify(f.record),
        before
    );
});

test("retrieval does not expose private identity fields",
    async () => {
        const f = fixture();

        const result = await execute(f.input);

        for (const field of [
            "sessionCompletionToken",
            "sessionLockToken",
            "idempotencyKey",
            "fingerprint",
            "parameters",
            "stripeCustomerId",
            "metadata"
        ]) {
            assert.equal(result[field], undefined);
        }

        assert.ok(Object.isFrozen(result));
    }
);

test("repeated retrieval does not create sessions", async () => {
    const f = fixture();

    const results = await Promise.all(
        Array.from(
            { length: 10 },
            () => execute(f.input)
        )
    );

    assert.equal(f.stripeCalls, 10);

    for (const result of results) {
        assert.equal(
            result.stripeSessionId,
            f.record.stripeSessionId
        );
    }
});

test("maintenance blocks public retrieval entry", async () => {
    const f = fixture();

    await assert.rejects(
        () => retrieveCheckoutSession(f.input),
        error => error.status === 503
    );

    assert.equal(f.reads, 0);
    assert.equal(f.stripeCalls, 0);
});