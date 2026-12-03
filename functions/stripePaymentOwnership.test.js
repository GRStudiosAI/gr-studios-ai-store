import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

import {
    executeStripePaymentOwnership,
    verifyStripePaymentOwnership
} from "./stripePaymentOwnership.js";

const sdk = new Stripe("sk_test_LocalMock123");
const secret = "whsec_LocalMock123";

function fixture() {
    const intentId = "a".repeat(64);
    const expiresAt =
        Math.floor(Date.now() / 1000) + 1800;

    const metadata = {
        system: "store",
        uid: "customer_test",
        checkoutIntentId: intentId
    };

    const session = {
        object: "checkout.session",
        id: "cs_test_Example123",
        livemode: false,
        metadata: { ...metadata },
        customer: "cus_Example123",
        client_reference_id: intentId,
        mode: "payment",
        currency: "usd",
        amount_subtotal: 500,
        amount_total: 500,
        status: "complete",
        payment_status: "paid",
        expires_at: expiresAt
    };

    const event = {
        object: "event",
        id: "evt_Example123",
        type: "checkout.session.completed",
        livemode: false,
        created: Math.floor(Date.now() / 1000),
        data: {
            object: structuredClone(session)
        }
    };

    const record = {
        version: 1,
        intentId,
        uid: metadata.uid,
        stripeCustomerId: session.customer,
        expectedLiveMode: false,
        fingerprint: "b".repeat(64),
        idempotencyKey:
            `store-checkout-v1-${intentId}`,
        status: "session_created",
        stripeSessionId: session.id,
        stripeSessionExpiresAt: expiresAt,
        sessionLockToken: null,
        sessionLockAcquiredAt: null,
        sessionCompletionToken:
            "12345678-1234-4234-8234-123456789abc",
        mode: "payment",
        currency: "usd",
        subtotal: 500,

        items: [{
            itemId: "product_test",
            category: "Music",
            quantity: 1,
            unitAmount: 500,
            billingType: "one_time",
            stripeProductId: "prod_Example123",
            stripePriceId: "price_Example123"
        }],

        parameters: {
            customer: session.customer,
            mode: "payment",
            client_reference_id: intentId,
            metadata: { ...metadata }
        }
    };

    const customer = {
        id: session.customer,
        livemode: false,
        metadata: {
            userId: metadata.uid
        }
    };

    const controls = {
        missing: false,
        databaseFailure: false,
        sessionFailure: false,
        customerFailure: false
    };

    const calls = {
        session: 0,
        database: 0,
        customer: 0
    };

    const input = {
        webhookSecret: secret,
        expectedLiveMode: false,

        stripe: {
            webhooks: sdk.webhooks,

            checkout: {
                sessions: {
                    async retrieve(id) {
                        calls.session++;

                        assert.equal(
                            id,
                            event.data.object.id
                        );

                        if (controls.sessionFailure) {
                            throw new Error(
                                "Private Stripe error"
                            );
                        }

                        return session;
                    },

                    async create() {
                        assert.fail(
                            "Session creation prohibited"
                        );
                    }
                }
            },

            customers: {
                async retrieve(id) {
                    calls.customer++;

                    assert.equal(
                        id,
                        session.customer
                    );

                    if (controls.customerFailure) {
                        throw new Error(
                            "Private customer error"
                        );
                    }

                    return customer;
                }
            }
        },

        db: {
            collection(name) {
                assert.equal(
                    name,
                    "store_checkout_intents"
                );

                return {
                    doc(id) {
                        assert.equal(
                            id,
                            session.metadata.checkoutIntentId
                        );

                        return {
                            async get() {
                                calls.database++;

                                if (
                                    controls.databaseFailure
                                ) {
                                    throw new Error(
                                        "Private database error"
                                    );
                                }

                                return {
                                    exists: !controls.missing,
                                    data: () => record
                                };
                            },

                            async update() {
                                assert.fail(
                                    "Database mutation prohibited"
                                );
                            },

                            async delete() {
                                assert.fail(
                                    "Database deletion prohibited"
                                );
                            }
                        };
                    }
                };
            },

            async runTransaction() {
                assert.fail(
                    "Database mutation prohibited"
                );
            }
        }
    };

    function sign() {
        const payload = JSON.stringify(event);

        input.rawBody = Buffer.from(payload);

        input.signature =
            sdk.webhooks.generateTestHeaderString({
                payload,
                secret
            });
    }

    sign();

    return {
        input,
        session,
        event,
        record,
        customer,
        controls,
        calls,
        sign
    };
}

const execute = executeStripePaymentOwnership;

async function reject(f, status = 409) {
    await assert.rejects(
        () => execute(f.input),
        error => error.status === status
    );
}

test("owned checkout verified", async () => {
    const f = fixture();
    const result = await execute(f.input);

    assert.equal(result.ownershipVerified, true);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.equal(result.action, "verify_payment_details");
    assert.equal(result.subtotal, 500);
    assert.equal(result.total, 500);
    assert.ok(Object.isFrozen(result));

    assert.deepEqual(f.calls, {
        session: 1,
        database: 1,
        customer: 1
    });
});

test("invalid signature rejected before external reads",
    async () => {
        const f = fixture();

        f.input.signature = "invalid";

        await reject(f, 400);

        assert.deepEqual(f.calls, {
            session: 0,
            database: 0,
            customer: 0
        });
    }
);

test("AI checkout excluded before external reads",
    async () => {
        const f = fixture();

        f.event.data.object.metadata.system = "ai";
        f.sign();

        const result = await execute(f.input);

        assert.equal(
            result.action,
            "ignore_unrelated_checkout"
        );

        assert.equal(result.ownershipVerified, false);
        assert.equal(f.calls.session, 0);
    }
);

test("catalog event routed separately", async () => {
    const f = fixture();

    f.event.type = "product.updated";

    f.event.data.object = {
        object: "product",
        id: "prod_Example123"
    };

    f.sign();

    const result = await execute(f.input);

    assert.equal(
        result.action,
        "catalog_pipeline_required"
    );

    assert.equal(f.calls.session, 0);
});

test("invoice ownership remains pending", async () => {
    const f = fixture();

    f.event.type = "invoice.paid";

    f.event.data.object = {
        object: "invoice",
        id: "in_Example123",
        livemode: false
    };

    f.sign();

    const result = await execute(f.input);

    assert.equal(result.ownershipVerified, false);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.equal(f.calls.session, 0);
});

for (const [field, value] of [
    ["id", "cs_test_Other123"],
    ["object", "invoice"],
    ["livemode", true],
    ["customer", "../invalid"],
    ["client_reference_id", "incorrect"],
    ["mode", "setup"],
    ["currency", "eur"],
    ["amount_subtotal", 0],
    ["amount_total", -1],
    ["amount_total", 1.5],
    ["expires_at", 0],
    ["status", "unknown"],
    ["payment_status", "unknown"]
]) {
    test(`invalid retrieved session ${field}`, async () => {
        const f = fixture();

        f.session[field] = value;

        await reject(f);

        assert.equal(f.calls.customer, 0);
    });
}

for (const [field, value] of [
    ["system", "ai"],
    ["uid", "guest_user"],
    ["checkoutIntentId", "incorrect"]
]) {
    test(`invalid retrieved metadata ${field}`, async () => {
        const f = fixture();

        f.session.metadata[field] = value;

        await reject(f);

        assert.equal(f.calls.database, 0);
    });
}

for (const [field, value] of [
    ["version", 2],
    ["intentId", "incorrect"],
    ["uid", "other_customer"],
    ["stripeCustomerId", "cus_Other123"],
    ["expectedLiveMode", true],
    ["fingerprint", "incorrect"],
    ["idempotencyKey", "incorrect"],
    ["status", "creating"],
    ["stripeSessionId", "cs_test_Other123"],
    ["stripeSessionExpiresAt", 1],
    ["sessionLockToken", "unexpected"],
    ["sessionLockAcquiredAt", 1],
    ["sessionCompletionToken", "invalid"],
    ["mode", "subscription"],
    ["currency", "eur"],
    ["subtotal", 600],
    ["items", []],
    ["parameters", null]
]) {
    test(`invalid stored intent ${field}`, async () => {
        const f = fixture();

        f.record[field] = value;

        await reject(f);

        assert.equal(f.calls.customer, 0);
    });
}

test("stored parameter customer mismatch", async () => {
    const f = fixture();

    f.record.parameters.customer = "cus_Other123";

    await reject(f);
});

test("stored parameter metadata mismatch", async () => {
    const f = fixture();

    f.record.parameters.metadata.uid =
        "other_customer";

    await reject(f);
});

test("missing checkout intent rejected", async () => {
    const f = fixture();

    f.controls.missing = true;

    await reject(f);
});

test("Stripe customer ownership mismatch", async () => {
    const f = fixture();

    f.customer.metadata.userId = "other_customer";

    await reject(f, 403);
});

test("deleted Stripe customer rejected", async () => {
    const f = fixture();

    f.customer.deleted = true;

    await reject(f, 403);
});

test("Stripe customer environment mismatch", async () => {
    const f = fixture();

    f.customer.livemode = true;

    await reject(f, 403);
});

for (const field of [
    "databaseFailure",
    "sessionFailure",
    "customerFailure"
]) {
    test(`${field} fails safely`, async () => {
        const f = fixture();

        f.controls[field] = true;

        await reject(f, 503);
    });
}

for (const status of [
    "paid",
    "unpaid",
    "no_payment_required"
]) {
    test(`completed ${status} is not fulfilled`,
        async () => {
            const f = fixture();

            f.session.payment_status = status;

            const result = await execute(f.input);

            assert.equal(
                result.paymentStatus,
                status
            );

            assert.equal(
                result.fulfillmentAuthorized,
                false
            );
        }
    );
}

for (const status of ["open", "expired"]) {
    test(`${status} session remains unfulfilled`,
        async () => {
            const f = fixture();

            f.session.status = status;
            f.session.payment_status = "unpaid";

            const result = await execute(f.input);

            assert.equal(
                result.sessionStatus,
                status
            );

            assert.equal(
                result.fulfillmentAuthorized,
                false
            );
        }
    );
}

test("paid open session rejected", async () => {
    const f = fixture();

    f.session.status = "open";

    await reject(f);
});

test("recurring checkout ownership verified", async () => {
    const f = fixture();

    f.session.mode = "subscription";
    f.record.mode = "subscription";
    f.record.parameters.mode = "subscription";

    f.record.items[0].billingType = "recurring";
    f.record.items[0].billingInterval = "month";
    f.record.items[0].billingIntervalCount = 1;

    f.event.data.object.mode = "subscription";
    f.sign();

    const result = await execute(f.input);

    assert.equal(result.mode, "subscription");
    assert.equal(result.ownershipVerified, true);
    assert.equal(result.fulfillmentAuthorized, false);
});

test("live environment ownership isolated", async () => {
    const f = fixture();

    f.input.expectedLiveMode = true;
    f.event.livemode = true;
    f.event.data.object.livemode = true;
    f.event.data.object.id = "cs_live_Example123";

    f.session.livemode = true;
    f.session.id = "cs_live_Example123";

    f.record.expectedLiveMode = true;
    f.record.stripeSessionId = f.session.id;

    f.customer.livemode = true;

    f.sign();

    const result = await execute(f.input);

    assert.equal(result.livemode, true);
    assert.equal(result.ownershipVerified, true);
});

test("private payment information not exposed",
    async () => {
        const f = fixture();

        const result = await execute(f.input);

        for (const field of [
            "uid",
            "customer",
            "stripeCustomerId",
            "metadata",
            "fingerprint",
            "idempotencyKey",
            "sessionCompletionToken",
            "sessionLockToken",
            "parameters",
            "items",
            "rawBody",
            "signature",
            "webhookSecret"
        ]) {
            assert.equal(result[field], undefined);
        }
    }
);

test("existing records remain unchanged", async () => {
    const f = fixture();

    const before = JSON.stringify(f.record);

    await execute(f.input);

    assert.equal(
        JSON.stringify(f.record),
        before
    );
});

test("maintenance blocks ownership entry", async () => {
    const f = fixture();

    await assert.rejects(
        () => verifyStripePaymentOwnership(f.input),
        error => error.status === 503
    );

    assert.equal(f.calls.session, 0);
    assert.equal(f.calls.database, 0);
    assert.equal(f.calls.customer, 0);
});