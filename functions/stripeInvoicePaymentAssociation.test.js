import test from "node:test";
import assert from "node:assert/strict";

import {
    validateInvoicePaymentAssociation
} from "./stripeInvoicePaymentAssociation.js";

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

const validate = validateInvoicePaymentAssociation;

function reject(f) {
    assert.throws(
        () => validate(f.input),
        error => error.status === 409
    );
}

test("verified invoice payment association", () => {
    const f = fixture();
    const result = validate(f.input);

    assert.equal(
        result.stripeInvoicePaymentId,
        f.payment.id
    );

    assert.equal(
        result.stripePaymentIntentId,
        "pi_Example123"
    );

    assert.equal(
        result.invoicePaymentAssociationVerified,
        true
    );

    assert.equal(
        result.invoicePaymentAmountVerified,
        true
    );

    assert.equal(result.paymentVerified, false);
    assert.equal(result.settlementVerified, false);
    assert.equal(result.invoiceLineItemsVerified, false);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.ok(Object.isFrozen(result));
});

for (const [field, value] of [
    ["object", "payment_intent"],
    ["id", "invalid"],
    ["invoice", "in_Other123"],
    ["livemode", true],
    ["currency", "eur"],
    ["status", "open"],
    ["status", "canceled"],
    ["is_default", false],
    ["amount_requested", 499],
    ["amount_requested", 501],
    ["amount_paid", null],
    ["amount_paid", 499],
    ["amount_paid", 501],
    ["amount_paid", -500],
    ["amount_paid", "500"],
    ["created", 0],
    ["created", -1],
    ["status_transitions", null],
    ["payment", null]
]) {
    test(`rejects invoice payment ${field}: ${value}`, () => {
        const f = fixture();

        f.payment[field] = value;

        reject(f);
    });
}

for (const type of [
    "charge",
    "payment_record",
    "unknown"
]) {
    test(`unsupported payment type ${type} rejected`, () => {
        const f = fixture();

        f.payment.payment.type = type;

        reject(f);
    });
}

for (const value of [
    null,
    "",
    "ch_Example123",
    "pi_invalid-id",
    { id: "pi_Example123" }
]) {
    test("invalid or expanded PaymentIntent rejected", () => {
        const f = fixture();

        f.payment.payment.payment_intent = value;

        reject(f);
    });
}

test("conflicting charge reference rejected", () => {
    const f = fixture();

    f.payment.payment.charge = "ch_Example123";

    reject(f);
});

test("conflicting payment record rejected", () => {
    const f = fixture();

    f.payment.payment.payment_record = "pr_Example123";

    reject(f);
});

test("missing payment inventory rejected", () => {
    const f = fixture();

    f.input.invoicePayments = null;

    reject(f);
});

test("incomplete payment inventory rejected", () => {
    const f = fixture();

    f.invoicePayments.has_more = true;

    reject(f);
});

test("unknown pagination state rejected", () => {
    const f = fixture();

    delete f.invoicePayments.has_more;

    reject(f);
});

test("empty payment inventory rejected", () => {
    const f = fixture();

    f.invoicePayments.data = [];

    reject(f);
});

test("duplicate payment association rejected", () => {
    const f = fixture();

    f.invoicePayments.data.push(
        structuredClone(f.payment)
    );

    reject(f);
});

test("multiple payments require reconciliation", () => {
    const f = fixture();

    f.invoicePayments.data.push({
        ...structuredClone(f.payment),
        id: "inpay_Other123"
    });

    reject(f);
});

test("missing paid timestamp rejected", () => {
    const f = fixture();

    f.payment.status_transitions.paid_at = null;

    reject(f);
});

test("incorrect paid timestamp rejected", () => {
    const f = fixture();

    f.payment.status_transitions.paid_at =
        f.payment.created - 1;

    reject(f);
});

test("canceled payment timestamp rejected", () => {
    const f = fixture();

    f.payment.status_transitions.canceled_at =
        1800000000;

    reject(f);
});

test("invoice ownership is independently revalidated", () => {
    const f = fixture();

    f.invoice.customer = "cus_Other123";

    reject(f);
});

test("AI metadata remains excluded", () => {
    const f = fixture();

    f.subscription.metadata.system = "ai";

    reject(f);
});

test("membership remains excluded", () => {
    const f = fixture();

    f.record.items[0].category = "Membership";

    reject(f);
});

test("donation remains excluded", () => {
    const f = fixture();

    f.record.items[0].category = "Donation";

    reject(f);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`supports ${interval} recurring products`, () => {
        const f = fixture();

        f.record.items[0].billingInterval = interval;

        f.subscription.items.data[0]
            .price.recurring.interval = interval;

        assert.equal(
            validate(f.input)
                .invoicePaymentAssociationVerified,
            true
        );
    });
}

test("mixed one-time and recurring cart association", () => {
    const f = fixture();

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

    const result = validate(f.input);

    assert.equal(result.oneTimeItemCount, 1);
    assert.equal(result.recurringItemCount, 1);
    assert.equal(result.invoiceAmountPaid, 800);
    assert.equal(result.fulfillmentAuthorized, false);
});

test("live environment remains isolated", () => {
    const f = fixture();

    f.input.expectedLiveMode = true;
    f.record.expectedLiveMode = true;
    f.session.livemode = true;
    f.subscription.livemode = true;
    f.invoice.livemode = true;
    f.payment.livemode = true;

    f.subscription.items.data[0].price.livemode = true;

    f.record.stripeSessionId =
        "cs_live_Example123";

    f.session.id = f.record.stripeSessionId;

    assert.equal(
        validate(f.input).livemode,
        true
    );
});

test("original records remain unchanged", () => {
    const f = fixture();
    const before = JSON.stringify(f.input);

    validate(f.input);

    assert.equal(
        JSON.stringify(f.input),
        before
    );
});

test("private payment objects are not exposed", () => {
    const f = fixture();

    const result = validate(f.input);

    for (const field of [
        "payment",
        "invoice",
        "subscription",
        "invoicePayments",
        "customer",
        "metadata",
        "uid"
    ]) {
        assert.equal(result[field], undefined);
    }
});