import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

import {
    executeRecurringPaymentRetrieval,
    verifyRecurringPaymentRetrieval
} from "./stripeRecurringPaymentRetrieval.js";

import {
    executeStripePaymentEventValidation
} from "./stripePaymentEvents.js";

import {
    executeStripePaymentOwnership
} from "./stripePaymentOwnership.js";

import {
    executeStripePaymentVerification
} from "./stripePaymentVerification.js";

function fixture() {
    const intentId = "a".repeat(64);

    const metadata = {
        system: "store",
        uid: "customer_test",
        checkoutIntentId: intentId
    };

    const record = {
        version: 1,
        intentId,
        uid: metadata.uid,
        stripeCustomerId: "cus_Example123",
        expectedLiveMode: false,
        status: "session_created",
        stripeSessionId: "cs_test_Example123",
        stripeSessionExpiresAt: 1900000000,
        sessionLockToken: null,
        sessionLockAcquiredAt: null,
        mode: "subscription",
        currency: "usd",
        subtotal: 500,

        items: [{
            itemId: "product_test",
            category: "Storage",
            stripeProductId: "prod_Example123",
            stripePriceId: "price_Example123",
            quantity: 1,
            unitAmount: 500,
            currency: "usd",
            billingType: "recurring",
            billingInterval: "month",
            billingIntervalCount: 1
        }]
    };

    const session = {
        object: "checkout.session",
        id: record.stripeSessionId,
        livemode: false,
        customer: record.stripeCustomerId,
        client_reference_id: intentId,
        metadata: { ...metadata },
        mode: "subscription",
        status: "complete",
        payment_status: "paid",
        currency: "usd",
        expires_at: record.stripeSessionExpiresAt,
        amount_subtotal: 500,
        amount_total: 500,
        subscription: "sub_Example123",
        invoice: "in_Example123",

        total_details: {
            amount_discount: 0,
            amount_tax: 0,
            amount_shipping: 0
        }
    };

    const subscription = {
        object: "subscription",
        id: session.subscription,
        livemode: false,
        customer: record.stripeCustomerId,
        currency: "usd",
        status: "active",
        collection_method: "charge_automatically",
        metadata: { ...metadata },

        items: {
            object: "list",
            has_more: false,

            data: [{
                object: "subscription_item",
                id: "si_Example123",
                subscription: session.subscription,
                quantity: 1,

                price: {
                    object: "price",
                    id: "price_Example123",
                    product: "prod_Example123",
                    livemode: false,
                    currency: "usd",
                    unit_amount: 500,
                    type: "recurring",
                    billing_scheme: "per_unit",
                    tax_behavior: "exclusive",

                    recurring: {
                        interval: "month",
                        interval_count: 1,
                        usage_type: "licensed"
                    }
                }
            }]
        }
    };

    const invoice = {
        object: "invoice",
        id: session.invoice,
        livemode: false,
        customer: record.stripeCustomerId,
        currency: "usd",
        status: "paid",
        billing_reason: "subscription_create",
        collection_method: "charge_automatically",
        subtotal: 500,
        total: 500,
        amount_due: 500,
        amount_paid: 500,
        amount_remaining: 0,
        amount_overpaid: 0,
        starting_balance: 0,
        ending_balance: 0,

        status_transitions: {
            paid_at: 1800000000
        },

        parent: {
            type: "subscription_details",

            subscription_details: {
                subscription: subscription.id,
                metadata: { ...metadata }
            }
        }
    };

    const payment = {
        object: "invoice_payment",
        id: "inpay_Example123",
        invoice: invoice.id,
        livemode: false,
        currency: "usd",
        status: "paid",
        is_default: true,
        amount_requested: 500,
        amount_paid: 500,
        created: 1799999999,

        status_transitions: {
            paid_at: 1800000000,
            canceled_at: null
        },

        payment: {
            type: "payment_intent",
            payment_intent: "pi_Example123"
        }
    };

    const invoicePayments = {
        object: "list",
        has_more: false,
        data: [payment]
    };

    return {
        record,
        session,
        subscription,
        invoice,
        payment,
        invoicePayments,

        input: {
            record,
            session,
            subscription,
            invoice,
            invoicePayments,
            expectedLiveMode: false
        }
    };
}
function lineFixture() {
    const f = fixture();
    const item = f.record.items[0];

    const line = {
        object: "line_item",
        id: "il_Example123",
        invoice: f.invoice.id,
        livemode: false,
        currency: "usd",
        quantity: item.quantity,
        amount: item.unitAmount * item.quantity,
        discounts: [],
        discount_amounts: [],
        taxes: [],

        period: {
            start: 1800000000,
            end: 1802678400
        },

        pricing: {
            type: "price_details",
            unit_amount_decimal: String(item.unitAmount),

            price_details: {
                price: item.stripePriceId,
                product: item.stripeProductId
            }
        },

        parent: {
            type: "subscription_item_details",
            invoice_item_details: null,

            subscription_item_details: {
                subscription: f.subscription.id,
                subscription_item:
                    f.subscription.items.data[0].id,
                proration: false
            }
        }
    };

    f.line = line;

    f.invoiceLines = {
        object: "list",
        has_more: false,
        data: [line]
    };

    f.input.invoiceLines = f.invoiceLines;

    return f;
}
function mixedFixture() {
    const f = lineFixture();

    f.record.items.push({
        ...f.record.items[0],
        itemId: "product_music",
        category: "Music",
        stripeProductId: "prod_Music123",
        stripePriceId: "price_Music123",
        unitAmount: 300,
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null
    });

    f.record.subtotal = 800;
    f.session.amount_subtotal = 800;
    f.session.amount_total = 800;

    for (const field of [
        "subtotal",
        "total",
        "amount_due",
        "amount_paid"
    ]) {
        f.invoice[field] = 800;
    }

    f.payment.amount_paid = 800;
    f.payment.amount_requested = 800;

    const oneTimeLine = {
        ...structuredClone(f.line),
        id: "il_Music123",
        amount: 300,

        pricing: {
            type: "price_details",
            unit_amount_decimal: "300",

            price_details: {
                price: "price_Music123",
                product: "prod_Music123"
            }
        },

        parent: {
            type: "invoice_item_details",
            subscription_item_details: null,

            invoice_item_details: {
                invoice_item: "ii_Music123",
                subscription: f.subscription.id,
                proration: false
            }
        }
    };

    f.invoiceLines.data.push(oneTimeLine);
    f.oneTimeLine = oneTimeLine;

    return f;
}

function settlementFixture(mixed = false) {
    const f = mixed
        ? mixedFixture()
        : lineFixture();

    const amount = f.invoice.amount_paid;

    const paymentIntent = {
        object: "payment_intent",
        id: f.payment.payment.payment_intent,
        livemode: false,
        customer: f.record.stripeCustomerId,
        currency: "usd",
        status: "succeeded",
        amount,
        amount_received: amount,
        amount_capturable: 0,
        canceled_at: null,
        last_payment_error: null,
        latest_charge: "ch_Example123",
        metadata: {}
    };

    const charge = {
        object: "charge",
        id: paymentIntent.latest_charge,
        payment_intent: paymentIntent.id,
        customer: f.record.stripeCustomerId,
        livemode: false,
        currency: "usd",
        status: "succeeded",
        paid: true,
        captured: true,
        amount,
        amount_captured: amount,
        amount_refunded: 0,
        refunded: false,
        disputed: false,
        failure_code: null,
        failure_message: null
    };

    f.paymentIntent = paymentIntent;
    f.charge = charge;
    f.input.paymentIntent = paymentIntent;
    f.input.charge = charge;

    return f;
}


function retrievalFixture(mixed = false) {
    const f = settlementFixture(mixed);

    const calls = [];

    function respond(name, result) {
        return async (...args) => {
            calls.push({ name, args });
            return structuredClone(result);
        };
    }

    const stripe = {
        customers: {
            retrieve: respond("customer", {
                object: "customer",
                id: f.record.stripeCustomerId,
                livemode: false,
                metadata: {
                    userId: f.record.uid
                }
            })
        },

        subscriptions: {
            retrieve: respond(
                "subscription",
                f.subscription
            )
        },

        invoices: {
            retrieve: respond(
                "invoice",
                f.invoice
            ),

            listLineItems: respond(
                "invoiceLines",
                f.invoiceLines
            )
        },

        invoicePayments: {
            list: respond(
                "invoicePayments",
                f.invoicePayments
            )
        },

        paymentIntents: {
            retrieve: respond(
                "paymentIntent",
                f.paymentIntent
            )
        },

        charges: {
            retrieve: respond(
                "charge",
                f.charge
            )
        }
    };

    return {
        ...f,
        stripe,
        calls,

        retrievalInput: {
            stripe,
            record: f.record,
            session: f.session,
            expectedLiveMode: false
        }
    };
}


const webhookSecret = "whsec_LocalRecurringMock123";
const sdk = new Stripe("sk_test_LocalMock123");

function integrationFixture(mixed = false) {
    const f = retrievalFixture(mixed);
    const record = f.record;
    const session = f.session;

    record.fingerprint = "b".repeat(64);

    record.idempotencyKey =
        `store-checkout-v1-${record.intentId}`;

    record.sessionCompletionToken =
        "12345678-1234-4234-8234-123456789abc";

    record.requiresShipping = false;

    record.parameters = {
        customer: record.stripeCustomerId,
        mode: record.mode,
        client_reference_id: record.intentId,
        metadata: { ...session.metadata },

        line_items: record.items.map(item => ({
            price: item.stripePriceId,
            quantity: item.quantity
        }))
    };

    const reads = [];
    const writes = [];

    const db = {
        collection(name) {
            assert.equal(name, "store_checkout_intents");

            return {
                doc(id) {
                    assert.equal(id, record.intentId);

                    return {
                        async get() {
                            reads.push(id);

                            return {
                                exists: true,
                                data: () => structuredClone(record)
                            };
                        },

                        async set() {
                            writes.push("set");
                            throw new Error("Unexpected write");
                        },

                        async update() {
                            writes.push("update");
                            throw new Error("Unexpected update");
                        },

                        async delete() {
                            writes.push("delete");
                            throw new Error("Unexpected deletion");
                        }
                    };
                }
            };
        },

        async runTransaction() {
            writes.push("transaction");
            throw new Error("Unexpected transaction");
        }
    };

    const lineItems = record.items.map((item, index) => ({
        object: "item",
        id: "li_Example" + index,
        currency: item.currency,
        quantity: item.quantity,
        amount_subtotal: item.unitAmount * item.quantity,
        amount_total: item.unitAmount * item.quantity,
        amount_discount: 0,
        amount_tax: 0,

        price: {
            object: "price",
            id: item.stripePriceId,
            product: item.stripeProductId,
            livemode: false,
            currency: item.currency,
            unit_amount: item.unitAmount,
            type: item.billingType,
            billing_scheme: "per_unit",
            custom_unit_amount: null,
            transform_quantity: null,
            tax_behavior: "exclusive",

            recurring: item.billingType === "recurring"
                ? {
                    interval: item.billingInterval,
                    interval_count: item.billingIntervalCount,
                    usage_type: "licensed"
                }
                : null
        }
    }));

    f.stripe.webhooks = sdk.webhooks;

    f.stripe.checkout = {
        sessions: {
            async retrieve(id) {
                assert.equal(id, session.id);
                f.calls.push({ name: "checkoutSession" });

                return structuredClone(session);
            },

            async listLineItems(id) {
                assert.equal(id, session.id);
                f.calls.push({ name: "checkoutLines" });

                return {
                    object: "list",
                    has_more: false,
                    data: structuredClone(lineItems)
                };
            }
        }
    };

    const event = {
        id: "evt_RecurringExample123",
        object: "event",
        type: "checkout.session.completed",
        created: Math.floor(Date.now() / 1000),
        livemode: false,

        data: {
            object: structuredClone(session)
        }
    };

    function sign() {
        const payload = JSON.stringify(event);

        return {
            db,
            stripe: f.stripe,
            webhookSecret,
            expectedLiveMode: false,
            rawBody: Buffer.from(payload, "utf8"),

            signature:
                sdk.webhooks.generateTestHeaderString({
                    payload,
                    secret: webhookSecret
                })
        };
    }

    return {
        ...f,
        db,
        event,
        reads,
        writes,
        lineItems,
        sign
    };
}

const execute = executeRecurringPaymentRetrieval;

function reached(f, name) {
    return f.calls.some(call => call.name === name);
}

function assertNoWrites(f) {
    assert.equal(f.writes.length, 0);
}

async function assertVerified(f, amount) {
    const result = await execute(f.sign());

    assert.equal(result.ownershipVerified, true);
    assert.equal(result.lineItemsVerified, true);
    assert.equal(result.settlementVerified, true);
    assert.equal(result.paymentVerified, true);
    assert.equal(result.amountReceived, amount);
    assert.equal(result.fulfillmentAuthorized, false);

    for (const name of [
        "checkoutSession",
        "checkoutLines",
        "customer",
        "subscription",
        "invoice",
        "invoicePayments",
        "invoiceLines",
        "paymentIntent",
        "charge"
    ]) {
        assert.ok(reached(f, name), `Missing stage: ${name}`);
    }

    assert.ok(f.reads.length > 0);
    assert.ok(Object.isFrozen(result));
    assertNoWrites(f);

    return result;
}

test("stage 1: valid cryptographic webhook signature", () => {
    const f = integrationFixture();

    const result =
        executeStripePaymentEventValidation(f.sign());

    assert.equal(
        result.action,
        "verify_store_checkout_intent"
    );

    assert.equal(result.eventId, f.event.id);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.equal(f.reads.length, 0);
    assertNoWrites(f);
});

test("stage 2: signed checkout ownership", async () => {
    const f = integrationFixture();

    const result =
        await executeStripePaymentOwnership(f.sign());

    assert.equal(result.ownershipVerified, true);
    assert.equal(result.intentId, f.record.intentId);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.ok(reached(f, "customer"));
    assertNoWrites(f);
});

test("stage 3: signed checkout line-item verification", async () => {
    const f = integrationFixture();

    const result =
        await executeStripePaymentVerification(f.sign());

    assert.equal(result.ownershipVerified, true);
    assert.equal(result.lineItemsVerified, true);

    assert.equal(
        result.action,
        "verify_recurring_invoice_settlement"
    );

    assert.equal(result.paymentVerified, false);
    assert.equal(result.fulfillmentAuthorized, false);
    assertNoWrites(f);
});

test("stage 4: complete signed recurring settlement", async () => {
    const f = integrationFixture();
    await assertVerified(f, 500);
});

test("mixed one-time and recurring settlement", async () => {
    const f = integrationFixture(true);
    await assertVerified(f, 800);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`signed ${interval} recurring checkout`, async () => {
        const f = integrationFixture();

        f.record.items[0].billingInterval = interval;

        f.subscription.items.data[0]
            .price.recurring.interval = interval;

        f.lineItems[0].price.recurring.interval = interval;

        await assertVerified(f, 500);
    });
}

test("invalid signature rejected at signature verification", async () => {
    const f = integrationFixture();
    const input = f.sign();

    input.signature = "invalid";

    await assert.rejects(
        () => execute(input),
        error =>
            error.status === 400 &&
            error.message ===
                "Payment event signature verification failed"
    );

    assert.equal(f.reads.length, 0);
    assert.equal(f.calls.length, 0);
    assertNoWrites(f);
});

test("tampered signed payload rejected", async () => {
    const f = integrationFixture();
    const input = f.sign();

    input.rawBody = Buffer.concat([
        input.rawBody,
        Buffer.from(" ")
    ]);

    await assert.rejects(
        () => execute(input),
        error =>
            error.status === 400 &&
            error.message ===
                "Payment event signature verification failed"
    );

    assert.equal(f.reads.length, 0);
    assert.equal(f.calls.length, 0);
    assertNoWrites(f);
});

test("incorrect webhook environment rejected", async () => {
    const f = integrationFixture();
    f.event.livemode = true;

    await assert.rejects(
        () => execute(f.sign()),
        error => error.status === 400
    );

    assert.equal(f.reads.length, 0);
    assert.equal(f.calls.length, 0);
    assertNoWrites(f);
});

test("AI checkout excluded before resource retrieval", async () => {
    const f = integrationFixture();

    f.event.data.object.metadata.system = "ai";

    const result = await execute(f.sign());

    assert.equal(result.action, "ignore_unrelated_checkout");
    assert.notEqual(result.paymentVerified, true);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.equal(f.reads.length, 0);
    assert.equal(f.calls.length, 0);
    assertNoWrites(f);
});

test("incorrect checkout ownership rejected", async () => {
    const f = integrationFixture();

    f.record.fingerprint = "invalid";

    await assert.rejects(
        () => execute(f.sign()),
        error =>
            error.status === 409 &&
            error.message ===
                "Payment ownership verification failed"
    );

    assert.ok(f.reads.length > 0);
    assert.equal(reached(f, "checkoutLines"), false);
    assertNoWrites(f);
});

test("incorrect purchased price rejected at line verification", async () => {
    const f = integrationFixture();

    f.lineItems[0].price.id = "price_Other123";

    await assert.rejects(
        () => execute(f.sign()),
        error => error.status === 409
    );

    assert.ok(reached(f, "checkoutLines"));
    assert.equal(reached(f, "invoice"), false);
    assertNoWrites(f);
});

test("incorrect purchased quantity rejected", async () => {
    const f = integrationFixture();

    f.lineItems[0].quantity = 2;

    await assert.rejects(
        () => execute(f.sign()),
        error => error.status === 409
    );

    assert.ok(reached(f, "checkoutLines"));
    assert.equal(reached(f, "invoice"), false);
    assertNoWrites(f);
});

test("unrelated invoice rejected at invoice verification", async () => {
    const f = integrationFixture();

    f.invoice.id = "in_Other123";

    await assert.rejects(
        () => execute(f.sign()),
        error => error.status === 409
    );

    assert.ok(reached(f, "checkoutLines"));
    assert.ok(reached(f, "invoice"));
    assert.equal(reached(f, "charge"), false);
    assertNoWrites(f);
});

test("partial refund rejected at captured charge verification", async () => {
    const f = integrationFixture();

    f.charge.amount_refunded = 100;

    await assert.rejects(
        () => execute(f.sign()),
        error => error.status === 409
    );

    assert.ok(reached(f, "paymentIntent"));
    assert.ok(reached(f, "charge"));
    assertNoWrites(f);
});

test("disputed charge rejected at captured charge verification", async () => {
    const f = integrationFixture();

    f.charge.disputed = true;

    await assert.rejects(
        () => execute(f.sign()),
        error => error.status === 409
    );

    assert.ok(reached(f, "paymentIntent"));
    assert.ok(reached(f, "charge"));
    assertNoWrites(f);
});

test("invoice retrieval failure prevents settlement", async () => {
    const f = integrationFixture();

    f.stripe.invoices.retrieve = async () => {
        f.calls.push({ name: "invoiceFailure" });
        throw new Error("Mock private Stripe error");
    };

    await assert.rejects(
        () => execute(f.sign()),
        error =>
            error.status === 503 &&
            !error.message.includes("Mock private Stripe error")
    );

    assert.ok(reached(f, "invoiceFailure"));
    assert.equal(reached(f, "charge"), false);
    assertNoWrites(f);
});

test("duplicate signed delivery never authorizes fulfillment", async () => {
    const f = integrationFixture();
    const input = f.sign();

    const first = await execute(input);
    const second = await execute(input);

    assert.equal(first.paymentVerified, true);
    assert.equal(second.paymentVerified, true);

    assert.equal(
        first.stripePaymentIntentId,
        second.stripePaymentIntentId
    );

    assert.equal(first.fulfillmentAuthorized, false);
    assert.equal(second.fulfillmentAuthorized, false);
    assertNoWrites(f);
});

test("maintenance blocks signed recurring webhook", async () => {
    const f = integrationFixture();

    await assert.rejects(
        () => verifyRecurringPaymentRetrieval(f.sign()),
        error => error.status === 503
    );

    assert.equal(f.reads.length, 0);
    assert.equal(f.calls.length, 0);
    assertNoWrites(f);
});

test("original checkout records remain unchanged", async () => {
    const f = integrationFixture(true);

    const before = JSON.stringify({
        record: f.record,
        session: f.session
    });

    await assertVerified(f, 800);

    assert.equal(
        JSON.stringify({
            record: f.record,
            session: f.session
        }),
        before
    );
});

test("verified result excludes private payment resources", async () => {
    const f = integrationFixture();
    const result = await assertVerified(f, 500);

    for (const field of [
        "uid",
        "customer",
        "metadata",
        "invoice",
        "subscription",
        "paymentIntent",
        "charge",
        "client_secret",
        "webhookSecret",
        "signature",
        "rawBody"
    ]) {
        assert.equal(result[field], undefined);
    }
});