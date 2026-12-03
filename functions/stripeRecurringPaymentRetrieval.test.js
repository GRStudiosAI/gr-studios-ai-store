import test from "node:test";
import assert from "node:assert/strict";

import {
    retrieveCompleteInvoiceLines,
    retrieveRecurringInvoiceSettlement,
    verifyRecurringPaymentRetrieval
} from "./stripeRecurringPaymentRetrieval.js";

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

const retrieve = retrieveRecurringInvoiceSettlement;

test("trusted recurring resources verified", async () => {
    const f = retrievalFixture();
    const result = await retrieve(f.retrievalInput);

    assert.equal(result.paymentVerified, true);
    assert.equal(result.settlementVerified, true);
    assert.equal(result.amountReceived, 500);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.ok(Object.isFrozen(result));

    assert.deepEqual(
        f.calls.map(call => call.name),
        [
            "customer",
            "subscription",
            "invoice",
            "invoicePayments",
            "invoiceLines",
            "paymentIntent",
            "charge"
        ]
    );
});

test("retrieval uses trusted resource identities", async () => {
    const f = retrievalFixture();

    await retrieve(f.retrievalInput);

    assert.deepEqual(f.calls[0].args, [
        f.record.stripeCustomerId
    ]);

    assert.deepEqual(f.calls[1].args, [
        f.session.subscription
    ]);

    assert.deepEqual(f.calls[2].args, [
        f.session.invoice
    ]);

    assert.deepEqual(f.calls[3].args, [{
        invoice: f.session.invoice,
        limit: 100
    }]);

    assert.deepEqual(f.calls[4].args, [
        f.session.invoice,
        { limit: 50 }
    ]);

    assert.deepEqual(f.calls[5].args, [
        f.paymentIntent.id
    ]);

    assert.deepEqual(f.calls[6].args, [
        f.charge.id
    ]);
});

test("mixed recurring and one-time resources", async () => {
    const f = retrievalFixture(true);
    const result = await retrieve(f.retrievalInput);

    assert.equal(result.amountReceived, 800);
    assert.equal(result.invoiceLineCount, 2);
    assert.equal(result.fulfillmentAuthorized, false);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`retrieves ${interval} recurring products`, async () => {
        const f = retrievalFixture();

        f.record.items[0].billingInterval = interval;

        f.subscription.items.data[0]
            .price.recurring.interval = interval;

        assert.equal(
            (await retrieve(f.retrievalInput))
                .settlementVerified,
            true
        );
    });
}

for (const [resource, method] of [
    ["customers", "retrieve"],
    ["subscriptions", "retrieve"],
    ["invoices", "retrieve"],
    ["invoicePayments", "list"],
    ["invoices", "listLineItems"],
    ["paymentIntents", "retrieve"],
    ["charges", "retrieve"]
]) {
    test(`${resource}.${method} failure is safe`, async () => {
        const f = retrievalFixture();

        f.stripe[resource][method] = async () => {
            throw new Error("mock private error");
        };

        await assert.rejects(
            () => retrieve(f.retrievalInput),
            error =>
                error.status === 503 &&
                !error.message.includes(
                    "mock private error"
                )
        );
    });
}

for (const [field, value] of [
    ["id", "cs_test_Other123"],
    ["customer", "cus_Other123"],
    ["livemode", true],
    ["mode", "payment"],
    ["status", "open"],
    ["payment_status", "unpaid"],
    ["subscription", null],
    ["subscription", "invalid"],
    ["invoice", null],
    ["invoice", "invalid"]
]) {
    test(`invalid session ${field} rejected before retrieval`, async () => {
        const f = retrievalFixture();

        f.session[field] = value;

        await assert.rejects(
            () => retrieve(f.retrievalInput),
            error => error.status === 409
        );

        assert.equal(f.calls.length, 0);
    });
}

test("incorrect customer ownership rejected", async () => {
    const f = retrievalFixture();

    f.stripe.customers.retrieve = async () => ({
        object: "customer",
        id: f.record.stripeCustomerId,
        livemode: false,
        metadata: {
            userId: "other_customer"
        }
    });

    await assert.rejects(
        () => retrieve(f.retrievalInput)
    );

    assert.equal(f.calls.length, 0);
});

test("unrelated invoice rejected", async () => {
    const f = retrievalFixture();

    f.invoice.id = "in_Other123";

    await assert.rejects(
        () => retrieve(f.retrievalInput),
        error => error.status === 409
    );

    assert.equal(
        f.calls.some(call =>
            call.name === "paymentIntent"
        ),
        false
    );
});

test("unrelated subscription rejected", async () => {
    const f = retrievalFixture();

    f.subscription.id = "sub_Other123";

    await assert.rejects(
        () => retrieve(f.retrievalInput),
        error => error.status === 409
    );
});

test("incomplete invoice payment list rejected", async () => {
    const f = retrievalFixture();

    f.invoicePayments.has_more = true;

    await assert.rejects(
        () => retrieve(f.retrievalInput),
        error => error.status === 409
    );
});

test("unrelated PaymentIntent rejected", async () => {
    const f = retrievalFixture();

    f.paymentIntent.id = "pi_Other123";

    await assert.rejects(
        () => retrieve(f.retrievalInput),
        error => error.status === 409
    );

    assert.equal(
        f.calls.some(call =>
            call.name === "charge"
        ),
        false
    );
});

test("refunded charge rejected", async () => {
    const f = retrievalFixture();

    f.charge.amount_refunded = 100;

    await assert.rejects(
        () => retrieve(f.retrievalInput),
        error => error.status === 409
    );
});

test("disputed charge rejected", async () => {
    const f = retrievalFixture();

    f.charge.disputed = true;

    await assert.rejects(
        () => retrieve(f.retrievalInput),
        error => error.status === 409
    );
});

test("complete invoice line pagination", async () => {
    const f = retrievalFixture(true);

    const calls = [];

    f.stripe.invoices.listLineItems =
        async (id, parameters) => {
            calls.push({ id, parameters });

            return {
                object: "list",
                has_more: calls.length === 1,
                data: [
                    f.invoiceLines.data[
                        calls.length - 1
                    ]
                ]
            };
        };

    const result = await retrieveCompleteInvoiceLines({
        stripe: f.stripe,
        stripeInvoiceId: f.invoice.id
    });

    assert.equal(result.data.length, 2);
    assert.equal(result.has_more, false);

    assert.equal(
        calls[1].parameters.starting_after,
        f.invoiceLines.data[0].id
    );

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.data));
});

test("duplicate paginated invoice lines rejected", async () => {
    const f = retrievalFixture();

    f.stripe.invoices.listLineItems = async () => ({
        object: "list",
        has_more: true,
        data: [f.line]
    });

    await assert.rejects(
        () => retrieveCompleteInvoiceLines({
            stripe: f.stripe,
            stripeInvoiceId: f.invoice.id
        }),
        error => error.status === 409
    );
});

for (const page of [
    null,
    { object: "unknown" },
    {
        object: "list",
        has_more: true,
        data: []
    },
    {
        object: "list",
        has_more: false,
        data: []
    },
    {
        object: "list",
        data: []
    }
]) {
    test("malformed invoice line page rejected", async () => {
        const f = retrievalFixture();

        f.stripe.invoices.listLineItems =
            async () => page;

        await assert.rejects(
            () => retrieveCompleteInvoiceLines({
                stripe: f.stripe,
                stripeInvoiceId: f.invoice.id
            }),
            error => error.status === 409
        );
    });
}

test("unrelated paginated invoice line rejected", async () => {
    const f = retrievalFixture();

    f.line.invoice = "in_Other123";

    await assert.rejects(
        () => retrieveCompleteInvoiceLines({
            stripe: f.stripe,
            stripeInvoiceId: f.invoice.id
        }),
        error => error.status === 409
    );
});

test("oversized invoice inventory rejected", async () => {
    const f = retrievalFixture();

    f.stripe.invoices.listLineItems = async () => ({
        object: "list",
        has_more: false,
        data: Array.from(
            { length: 51 },
            (_, index) => ({
                ...f.line,
                id: "il_Example" + index
            })
        )
    });

    await assert.rejects(
        () => retrieveCompleteInvoiceLines({
            stripe: f.stripe,
            stripeInvoiceId: f.invoice.id
        }),
        error => error.status === 409
    );
});

test("invalid invoice ID rejected before API call", async () => {
    const f = retrievalFixture();

    await assert.rejects(
        () => retrieveCompleteInvoiceLines({
            stripe: f.stripe,
            stripeInvoiceId: "invalid"
        }),
        error => error.status === 409
    );

    assert.equal(f.calls.length, 0);
});

test("AI subscription remains excluded", async () => {
    const f = retrievalFixture();

    f.subscription.metadata.system = "ai";

    await assert.rejects(
        () => retrieve(f.retrievalInput),
        error => error.status === 409
    );
});

test("memberships remain excluded", async () => {
    const f = retrievalFixture();

    f.record.items[0].category = "Membership";

    await assert.rejects(
        () => retrieve(f.retrievalInput),
        error => error.status === 409
    );
});

test("donations remain excluded", async () => {
    const f = retrievalFixture();

    f.record.items[0].category = "Donation";

    await assert.rejects(
        () => retrieve(f.retrievalInput),
        error => error.status === 409
    );
});

test("original checkout records remain unchanged", async () => {
    const f = retrievalFixture(true);

    const before = JSON.stringify({
        record: f.record,
        session: f.session
    });

    await retrieve(f.retrievalInput);

    assert.equal(
        JSON.stringify({
            record: f.record,
            session: f.session
        }),
        before
    );
});

test("private Stripe resources are not returned", async () => {
    const f = retrievalFixture();

    const result = await retrieve(f.retrievalInput);

    for (const field of [
        "customer",
        "uid",
        "invoice",
        "subscription",
        "paymentIntent",
        "charge",
        "invoicePayments",
        "invoiceLines",
        "client_secret"
    ]) {
        assert.equal(result[field], undefined);
    }
});

test("webhook maintenance blocks recurring verification", async () => {
    await assert.rejects(
        () => verifyRecurringPaymentRetrieval(),
        error => error.status === 503
    );
});