import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

import {
    validateOneTimeSettlement,
    executeOneTimePaymentSettlement,
    verifyOneTimePaymentSettlement
} from "./stripePaymentSettlement.js";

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

    const item = {
        itemId: "product_test",
        category: "Music",
        stripeProductId: "prod_Example123",
        stripePriceId: "price_Example123",
        quantity: 1,
        unitAmount: 500,
        currency: "usd",
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null
    };

    const record = {
        version: 1,
        intentId,
        uid: metadata.uid,
        expectedLiveMode: false,
        stripeCustomerId: "cus_Example123",
        stripeSessionId: "cs_test_Example123",
        stripeSessionExpiresAt: expiresAt,
        status: "session_created",
        sessionLockToken: null,
        sessionLockAcquiredAt: null,
        sessionCompletionToken:
            "12345678-1234-4234-8234-123456789abc",
        fingerprint: "b".repeat(64),
        idempotencyKey:
            `store-checkout-v1-${intentId}`,
        mode: "payment",
        currency: "usd",
        subtotal: 500,
        requiresShipping: false,
        items: [item],

        parameters: {
            customer: "cus_Example123",
            mode: "payment",
            client_reference_id: intentId,
            metadata: { ...metadata },

            line_items: [{
                price: item.stripePriceId,
                quantity: 1
            }]
        }
    };

    const session = {
        object: "checkout.session",
        id: record.stripeSessionId,
        customer: record.stripeCustomerId,
        livemode: false,
        mode: "payment",
        status: "complete",
        payment_status: "paid",
        currency: "usd",
        client_reference_id: intentId,
        metadata: { ...metadata },
        expires_at: expiresAt,
        amount_subtotal: 500,
        amount_total: 500,
        payment_intent: "pi_Example123",
        subscription: null,

        total_details: {
            amount_discount: 0,
            amount_tax: 0,
            amount_shipping: 0
        }
    };

    const paymentIntent = {
        object: "payment_intent",
        id: session.payment_intent,
        livemode: false,
        customer: record.stripeCustomerId,
        currency: "usd",
        status: "succeeded",
        amount: 500,
        amount_received: 500,
        amount_capturable: 0,
        metadata: { ...metadata },
        latest_charge: "ch_Example123"
    };

    const charge = {
        object: "charge",
        id: paymentIntent.latest_charge,
        payment_intent: paymentIntent.id,
        livemode: false,
        customer: record.stripeCustomerId,
        currency: "usd",
        status: "succeeded",
        paid: true,
        captured: true,
        refunded: false,
        disputed: false,
        amount_refunded: 0,
        amount: 500,
        amount_captured: 500
    };

    const line = {
        object: "item",
        id: "li_Example123",
        quantity: 1,
        currency: "usd",
        amount_subtotal: 500,
        amount_discount: 0,
        amount_tax: 0,
        amount_total: 500,

        price: {
            object: "price",
            id: item.stripePriceId,
            product: item.stripeProductId,
            livemode: false,
            currency: "usd",
            unit_amount: 500,
            type: "one_time",
            billing_scheme: "per_unit",
            tax_behavior: "exclusive",
            recurring: null
        }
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

    const calls = {
        paymentIntent: 0,
        charge: 0,
        database: 0,
        session: 0
    };

    const controls = {
        paymentFailure: false,
        chargeFailure: false
    };

    const input = {
        expectedLiveMode: false,
        webhookSecret: secret,

        stripe: {
            webhooks: sdk.webhooks,

            checkout: {
                sessions: {
                    async retrieve(id) {
                        calls.session++;
                        assert.equal(id, session.id);
                        return structuredClone(session);
                    },

                    async listLineItems(id) {
                        assert.equal(id, session.id);

                        return {
                            object: "list",
                            data: [structuredClone(line)],
                            has_more: false
                        };
                    }
                }
            },

            customers: {
                async retrieve(id) {
                    return {
                        id,
                        livemode: false,

                        metadata: {
                            userId: record.uid
                        }
                    };
                }
            },

            paymentIntents: {
                async retrieve(id) {
                    calls.paymentIntent++;

                    assert.equal(
                        id,
                        session.payment_intent
                    );

                    if (controls.paymentFailure) {
                        throw new Error(
                            "Private Stripe error"
                        );
                    }

                    return structuredClone(paymentIntent);
                }
            },

            charges: {
                async retrieve(id) {
                    calls.charge++;

                    assert.equal(
                        id,
                        paymentIntent.latest_charge
                    );

                    if (controls.chargeFailure) {
                        throw new Error(
                            "Private Stripe error"
                        );
                    }

                    return structuredClone(charge);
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
                        assert.equal(id, intentId);

                        return {
                            async get() {
                                calls.database++;

                                return {
                                    exists: true,
                                    data: () =>
                                        structuredClone(record)
                                };
                            }
                        };
                    }
                };
            },

            async runTransaction() {
                assert.fail(
                    "Database writes prohibited"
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
        record,
        session,
        paymentIntent,
        charge,
        event,
        line,
        input,
        calls,
        controls,
        sign,

        settlement: {
            record,
            session,
            paymentIntent,
            charge,
            expectedLiveMode: false
        }
    };
}

const validate = validateOneTimeSettlement;
const execute = executeOneTimePaymentSettlement;

test("successful captured payment verified", () => {
    const f = fixture();
    const result = validate(f.settlement);

    assert.equal(result.settlementVerified, true);
    assert.equal(result.amountReceived, 500);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.ok(Object.isFrozen(result));
});

for (const [field, value] of [
    ["status", "processing"],
    ["status", "requires_payment_method"],
    ["status", "requires_capture"],
    ["status", "canceled"],
    ["id", "pi_Other123"],
    ["customer", "cus_Other123"],
    ["currency", "eur"],
    ["livemode", true],
    ["amount", 499],
    ["amount_received", 499],
    ["amount_received", 501],
    ["amount_capturable", 500],
    ["latest_charge", null],
    ["metadata", null]
]) {
    test(`rejects PaymentIntent ${field}: ${value}`, () => {
        const f = fixture();

        f.paymentIntent[field] = value;

        assert.throws(
            () => validate(f.settlement),
            error => error.status === 409
        );
    });
}

for (const [field, value] of [
    ["id", "ch_Other123"],
    ["payment_intent", "pi_Other123"],
    ["customer", "cus_Other123"],
    ["livemode", true],
    ["currency", "eur"],
    ["status", "failed"],
    ["paid", false],
    ["captured", false],
    ["refunded", true],
    ["disputed", true],
    ["amount_refunded", 1],
    ["amount", 499],
    ["amount_captured", 499]
]) {
    test(`rejects charge ${field}: ${value}`, () => {
        const f = fixture();

        f.charge[field] = value;

        assert.throws(
            () => validate(f.settlement),
            error => error.status === 409
        );
    });
}

for (const [field, value] of [
    ["status", "open"],
    ["status", "expired"],
    ["payment_status", "unpaid"],
    ["payment_status", "no_payment_required"],
    ["payment_intent", null],
    ["subscription", "sub_Example123"],
    ["amount_total", 499],
    ["customer", "cus_Other123"],
    ["currency", "eur"],
    ["mode", "subscription"]
]) {
    test(`rejects session ${field}: ${value}`, () => {
        const f = fixture();

        f.session[field] = value;

        assert.throws(
            () => validate(f.settlement),
            error => error.status === 409
        );
    });
}

for (const field of [
    "amount_discount",
    "amount_tax",
    "amount_shipping"
]) {
    test(`additional pricing requires review: ${field}`, () => {
        const f = fixture();

        f.session.total_details[field] = 100;

        assert.throws(
            () => validate(f.settlement),
            error => error.status === 409
        );
    });
}

test("PaymentIntent metadata ownership mismatch", () => {
    const f = fixture();

    f.paymentIntent.metadata.uid = "other_customer";

    assert.throws(
        () => validate(f.settlement),
        error => error.status === 409
    );
});

test("AI PaymentIntent metadata rejected", () => {
    const f = fixture();

    f.paymentIntent.metadata.system = "ai";

    assert.throws(
        () => validate(f.settlement),
        error => error.status === 409
    );
});

test("live payment environment isolated", () => {
    const f = fixture();

    f.settlement.expectedLiveMode = true;
    f.record.expectedLiveMode = true;
    f.session.livemode = true;
    f.paymentIntent.livemode = true;
    f.charge.livemode = true;

    f.session.id = "cs_live_Example123";
    f.record.stripeSessionId = f.session.id;

    assert.equal(
        validate(f.settlement).settlementVerified,
        true
    );
});

test("integrated signed payment settlement", async () => {
    const f = fixture();

    const result = await execute(f.input);

    assert.equal(result.ownershipVerified, true);
    assert.equal(result.lineItemsVerified, true);
    assert.equal(result.paymentVerified, true);
    assert.equal(result.settlementVerified, true);
    assert.equal(result.fulfillmentAuthorized, false);

    assert.equal(
        result.action,
        "prepare_transactional_fulfillment"
    );

    assert.equal(f.calls.paymentIntent, 1);
    assert.equal(f.calls.charge, 1);
});

test("invalid signature prevents settlement reads", async () => {
    const f = fixture();

    f.input.signature = "invalid";

    await assert.rejects(
        () => execute(f.input),
        error => error.status === 400
    );

    assert.equal(f.calls.paymentIntent, 0);
    assert.equal(f.calls.charge, 0);
    assert.equal(f.calls.database, 0);
});

test("unpaid checkout does not retrieve settlement", async () => {
    const f = fixture();

    f.session.payment_status = "unpaid";

    const result = await execute(f.input);

    assert.equal(
        result.action,
        "await_payment_settlement"
    );

    assert.equal(result.settlementVerified, false);
    assert.equal(f.calls.paymentIntent, 0);
    assert.equal(f.calls.charge, 0);
});

test("unrelated checkout does not retrieve settlement",
    async () => {
        const f = fixture();

        f.event.data.object.metadata.system = "ai";
        f.sign();

        const result = await execute(f.input);

        assert.equal(result.settlementVerified, false);
        assert.equal(f.calls.paymentIntent, 0);
        assert.equal(f.calls.charge, 0);
    }
);

test("recurring checkout remains separately routed",
    async () => {
        const f = fixture();

        f.session.mode = "subscription";
        f.record.mode = "subscription";
        f.record.parameters.mode = "subscription";

        f.record.items[0].billingType = "recurring";
        f.record.items[0].billingInterval = "month";
        f.record.items[0].billingIntervalCount = 1;

        f.line.price.type = "recurring";

        f.line.price.recurring = {
            interval: "month",
            interval_count: 1,
            usage_type: "licensed"
        };

        f.event.data.object.mode = "subscription";
        f.sign();

        const result = await execute(f.input);

        assert.equal(
            result.action,
            "verify_recurring_invoice_settlement"
        );

        assert.equal(result.settlementVerified, false);
        assert.equal(f.calls.paymentIntent, 0);
        assert.equal(f.calls.charge, 0);
    }
);

for (const field of [
    "paymentFailure",
    "chargeFailure"
]) {
    test(`${field} fails safely`, async () => {
        const f = fixture();

        f.controls[field] = true;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 503
        );
    });
}

test("partially refunded payment cannot be verified",
    async () => {
        const f = fixture();

        f.charge.amount_refunded = 100;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 409
        );
    }
);

test("private payment data is not returned", async () => {
    const f = fixture();

    f.paymentIntent.client_secret =
        "synthetic_private_value";

    const result = await execute(f.input);

    for (const field of [
        "client_secret",
        "metadata",
        "customer",
        "stripeCustomerId",
        "uid",
        "rawBody",
        "signature",
        "webhookSecret",
        "paymentIntent",
        "charge"
    ]) {
        assert.equal(result[field], undefined);
    }
});

test("stored checkout remains unchanged", async () => {
    const f = fixture();

    const before = JSON.stringify(f.record);

    await execute(f.input);

    assert.equal(
        JSON.stringify(f.record),
        before
    );
});

test("maintenance blocks settlement entry", async () => {
    const f = fixture();

    await assert.rejects(
        () => verifyOneTimePaymentSettlement(f.input),
        error => error.status === 503
    );

    assert.equal(f.calls.paymentIntent, 0);
    assert.equal(f.calls.charge, 0);
    assert.equal(f.calls.database, 0);
    assert.equal(f.calls.session, 0);
});