import test from "node:test";
import assert from "node:assert/strict";

import {
    executeCheckoutReconciliation,
    reconcileCheckoutSession,
    CHECKOUT_RECONCILIATION_POLICY
} from "./checkoutReconciliation.js";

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
        stripeFailure: false,
        changeSessionOnSecondRead: false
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
        identity =
            prepareCheckoutIntentIdentity(input);

        const catalog =
            input.verified.catalog;

        const parameters =
            buildCheckoutSessionParameters({
                verified: input.verified,
                billing: input.billing,
                intentId: identity.intentId
            });

        record = {
            ...identity,
            status: "session_created",
            mode: catalog.mode,
            currency: catalog.currency,
            subtotal: catalog.subtotal,
            requiresShipping:
                catalog.requiresShipping,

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

                            if (
                                controls.changeSessionOnSecondRead &&
                                reads === 2
                            ) {
                                record.stripeSessionId =
                                    "cs_test_Changed123";

                                session.id =
                                    record.stripeSessionId;

                                session.url =
                                    "https://checkout.stripe.com/c/pay/" +
                                    session.id;
                            }

                            return {
                                exists: !controls.missing,
                                data: () => record
                            };
                        },

                        async update() {
                            assert.fail(
                                "Reconciliation must not write"
                            );
                        },

                        async delete() {
                            assert.fail(
                                "Reconciliation must not delete"
                            );
                        }
                    };
                }
            };
        },

        async runTransaction() {
            assert.fail(
                "Reconciliation must not mutate records"
            );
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
        },

        refunds: {
            async create() {
                assert.fail(
                    "Automatic refund prohibited"
                );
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
        },

        interrupted() {
            record.status = "creating";
            record.stripeSessionId = null;

            record.sessionLockToken =
                record.sessionCompletionToken;

            record.sessionCompletionToken = null;

            record.sessionLockAcquiredAt =
                timestamp(now - 5000);
        }
    };
}

const execute = executeCheckoutReconciliation;

function assertSafe(result) {
    assert.equal(
        result.sessionRecreationAllowed,
        false
    );

    assert.equal(
        result.lockReleaseAllowed,
        false
    );

    assert.equal(
        result.fulfillmentAuthorized,
        false
    );

    assert.equal(
        result.refundAuthorized,
        false
    );

    assert.equal(
        result.entitlementGrantAuthorized,
        false
    );

    assert.ok(Object.isFrozen(result));
}

async function reject(f, status = 409) {
    await assert.rejects(
        () => execute(f.input),
        error => error.status === status
    );
}

test("open checkout resumes existing session", async () => {
    const f = fixture();

    const result = await execute(f.input);

    assert.equal(
        result.action,
        "resume_existing_checkout"
    );

    assert.equal(result.url, f.session.url);
    assert.equal(f.stripeCalls, 1);

    assertSafe(result);
});

for (const [paymentStatus, action] of [
    ["paid", "verify_payment_and_fulfillment"],
    ["unpaid", "await_payment_reconciliation"],
    ["no_payment_required", "verify_no_payment_required"]
]) {
    test(`completed ${paymentStatus} checkout`, async () => {
        const f = fixture();

        f.session.status = "complete";
        f.session.payment_status = paymentStatus;
        f.session.url = null;

        const result = await execute(f.input);

        assert.equal(result.action, action);
        assert.equal(result.url, undefined);

        assertSafe(result);
    });
}

test("expired checkout requires manual reconciliation",
    async () => {
        const f = fixture();

        f.session.status = "expired";
        f.session.url = null;

        const result = await execute(f.input);

        assert.equal(
            result.action,
            "manual_expiration_reconciliation"
        );

        assert.equal(result.url, undefined);

        assertSafe(result);
    }
);

test("interrupted checkout preserves exclusive lock",
    async () => {
        const f = fixture();
        f.interrupted();

        const before = JSON.stringify(f.record);

        const result = await execute(f.input);

        assert.equal(
            result.action,
            "manual_session_reconciliation"
        );

        assert.equal(f.stripeCalls, 0);
        assert.equal(f.reads, 1);

        assert.equal(
            JSON.stringify(f.record),
            before
        );

        assertSafe(result);
    }
);

test("missing checkout intent rejected", async () => {
    const f = fixture();

    f.controls.missing = true;

    await reject(f, 404);

    assert.equal(f.stripeCalls, 0);
});

test("incorrect customer rejected", async () => {
    const f = fixture();

    f.record.uid = "another_customer";

    await reject(f, 403);

    assert.equal(f.stripeCalls, 0);
});

test("incorrect fingerprint rejected", async () => {
    const f = fixture();

    f.record.fingerprint = "a".repeat(64);

    await reject(f);

    assert.equal(f.stripeCalls, 0);
});

test("changed session between reads rejected", async () => {
    const f = fixture();

    f.controls.changeSessionOnSecondRead = true;

    await reject(f);
});

test("database failure handled safely", async () => {
    const f = fixture();

    f.controls.databaseFailure = true;

    await reject(f, 503);

    assert.equal(f.stripeCalls, 0);
});

test("Stripe failure handled safely", async () => {
    const f = fixture();

    f.controls.stripeFailure = true;

    await reject(f, 503);
});

test("incorrect Stripe customer rejected", async () => {
    const f = fixture();

    f.session.customer = "cus_Wrong123";

    await reject(f);
});

test("incorrect Stripe subtotal rejected", async () => {
    const f = fixture();

    f.session.amount_subtotal = 1000;

    await reject(f);
});

test("incorrect Stripe environment rejected", async () => {
    const f = fixture();

    f.session.livemode = true;

    await reject(f);
});

test("unknown payment status rejected", async () => {
    const f = fixture();

    f.session.payment_status = "unknown";

    await reject(f);
});

test("unknown checkout status rejected", async () => {
    const f = fixture();

    f.session.status = "unknown";

    await reject(f);
});

test("invalid checkout URL rejected", async () => {
    const f = fixture();

    f.session.url =
        "https://example.com/checkout";

    await reject(f);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`recurring ${interval} reconciliation`,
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

            f.session.status = "complete";
            f.session.payment_status = "paid";
            f.session.url = null;

            const result = await execute(f.input);

            assert.equal(
                result.action,
                "verify_payment_and_fulfillment"
            );

            assertSafe(result);
        }
    );
}

test("mixed product reconciliation", async () => {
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

    assertSafe(await execute(f.input));
});

for (const kind of [
    "membership",
    "subscription",
    "donation"
]) {
    test(`rejects ${kind} reconciliation`, async () => {
        const f = fixture();

        f.input.verified.catalog.items[0].kind =
            kind;

        await reject(f);

        assert.equal(f.reads, 0);
        assert.equal(f.stripeCalls, 0);
    });
}

test("live environment remains isolated", async () => {
    const f = fixture();

    f.input.expectedLiveMode = true;

    f.rebuild();

    const result = await execute(f.input);

    assert.match(
        result.stripeSessionId,
        /^cs_live_/
    );

    assertSafe(result);
});

test("private identity fields are not exposed",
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
    }
);

test("reconciliation preserves existing records",
    async () => {
        const f = fixture();

        const before = JSON.stringify(f.record);

        await execute(f.input);

        assert.equal(
            JSON.stringify(f.record),
            before
        );
    }
);

test("reconciliation policy remains restrictive", () => {
    for (const value of Object.values(
        CHECKOUT_RECONCILIATION_POLICY
    )) {
        assert.equal(value, false);
    }

    assert.ok(
        Object.isFrozen(
            CHECKOUT_RECONCILIATION_POLICY
        )
    );
});

test("maintenance blocks reconciliation entry",
    async () => {
        const f = fixture();

        await assert.rejects(
            () => reconcileCheckoutSession(f.input),
            error => error.status === 503
        );

        assert.equal(f.reads, 0);
        assert.equal(f.stripeCalls, 0);
    }
);