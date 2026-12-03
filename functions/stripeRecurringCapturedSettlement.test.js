import test from "node:test";
import assert from "node:assert/strict";

import {
    validateRecurringCapturedSettlement
} from "./stripeRecurringCapturedSettlement.js";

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

const validate = validateRecurringCapturedSettlement;

function reject(f) {
    assert.throws(
        () => validate(f.input),
        error => error.status === 409
    );
}

test("recurring captured payment verified", () => {
    const f = settlementFixture();
    const result = validate(f.input);

    assert.equal(result.paymentIntentVerified, true);
    assert.equal(result.capturedChargeVerified, true);
    assert.equal(result.invoiceLineItemsVerified, true);
    assert.equal(result.settlementVerified, true);
    assert.equal(result.paymentVerified, true);
    assert.equal(result.amountReceived, 500);
    assert.equal(result.amountCaptured, 500);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.equal(
        result.stripeChargeId,
        f.charge.id
    );
    assert.ok(Object.isFrozen(result));
});

for (const [field, value] of [
    ["object", "charge"],
    ["id", "pi_Other123"],
    ["livemode", true],
    ["customer", "cus_Other123"],
    ["currency", "eur"],
    ["status", "processing"],
    ["status", "requires_payment_method"],
    ["status", "requires_action"],
    ["status", "requires_capture"],
    ["status", "canceled"],
    ["amount", 499],
    ["amount", 501],
    ["amount_received", 0],
    ["amount_received", 499],
    ["amount_received", 501],
    ["amount_received", "500"],
    ["amount_capturable", 1],
    ["canceled_at", 1800000000],
    ["last_payment_error", {}],
    ["latest_charge", null],
    ["latest_charge", "invalid"],
    ["latest_charge", { id: "ch_Example123" }],
    ["metadata", null],
    ["metadata", []]
]) {
    test(`rejects PaymentIntent ${field}: ${value}`, () => {
        const f = settlementFixture();

        f.paymentIntent[field] = value;

        reject(f);
    });
}

for (const [field, value] of [
    ["object", "payment_intent"],
    ["id", "ch_Other123"],
    ["payment_intent", "pi_Other123"],
    ["customer", "cus_Other123"],
    ["livemode", true],
    ["currency", "eur"],
    ["status", "pending"],
    ["status", "failed"],
    ["paid", false],
    ["captured", false],
    ["amount", 499],
    ["amount", 501],
    ["amount_captured", 0],
    ["amount_captured", 499],
    ["amount_captured", 501],
    ["amount_refunded", 1],
    ["amount_refunded", 500],
    ["refunded", true],
    ["disputed", true],
    ["failure_code", "declined"],
    ["failure_message", "Payment failed"]
]) {
    test(`rejects charge ${field}: ${value}`, () => {
        const f = settlementFixture();

        f.charge[field] = value;

        reject(f);
    });
}

test("missing PaymentIntent rejected", () => {
    const f = settlementFixture();

    f.input.paymentIntent = null;

    reject(f);
});

test("missing captured charge rejected", () => {
    const f = settlementFixture();

    f.input.charge = null;

    reject(f);
});

test("matching Store metadata accepted", () => {
    const f = settlementFixture();

    f.paymentIntent.metadata = {
        system: "store",
        uid: f.record.uid,
        checkoutIntentId: f.record.intentId
    };

    assert.equal(
        validate(f.input).paymentVerified,
        true
    );
});

test("AI PaymentIntent metadata rejected", () => {
    const f = settlementFixture();

    f.paymentIntent.metadata.system = "ai";

    reject(f);
});

test("incorrect PaymentIntent customer metadata rejected", () => {
    const f = settlementFixture();

    f.paymentIntent.metadata.uid = "other_customer";

    reject(f);
});

test("incorrect checkout metadata rejected", () => {
    const f = settlementFixture();

    f.paymentIntent.metadata.checkoutIntentId =
        "b".repeat(64);

    reject(f);
});

test("invoice payment association revalidated", () => {
    const f = settlementFixture();

    f.payment.invoice = "in_Other123";

    reject(f);
});

test("invoice lines independently revalidated", () => {
    const f = settlementFixture();

    f.line.amount = 499;

    reject(f);
});

test("invoice ownership independently revalidated", () => {
    const f = settlementFixture();

    f.invoice.customer = "cus_Other123";

    reject(f);
});

test("membership remains excluded", () => {
    const f = settlementFixture();

    f.record.items[0].category = "Membership";

    reject(f);
});

test("donation remains excluded", () => {
    const f = settlementFixture();

    f.record.items[0].category = "Donation";

    reject(f);
});

test("AI subscription remains excluded", () => {
    const f = settlementFixture();

    f.subscription.metadata.system = "ai";

    reject(f);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`supports ${interval} recurring settlement`, () => {
        const f = settlementFixture();

        f.record.items[0].billingInterval = interval;

        f.subscription.items.data[0]
            .price.recurring.interval = interval;

        assert.equal(
            validate(f.input).settlementVerified,
            true
        );
    });
}

test("mixed one-time and recurring settlement", () => {
    const f = settlementFixture(true);
    const result = validate(f.input);

    assert.equal(result.amountReceived, 800);
    assert.equal(result.amountCaptured, 800);
    assert.equal(result.oneTimeItemCount, 1);
    assert.equal(result.recurringItemCount, 1);
    assert.equal(result.paymentVerified, true);
    assert.equal(result.fulfillmentAuthorized, false);
});

test("live environment remains isolated", () => {
    const f = settlementFixture();

    f.input.expectedLiveMode = true;
    f.record.expectedLiveMode = true;
    f.session.livemode = true;
    f.subscription.livemode = true;
    f.invoice.livemode = true;
    f.payment.livemode = true;
    f.line.livemode = true;
    f.paymentIntent.livemode = true;
    f.charge.livemode = true;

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
    const f = settlementFixture(true);
    const before = JSON.stringify(f.input);

    validate(f.input);

    assert.equal(
        JSON.stringify(f.input),
        before
    );
});

test("private payment data remains excluded", () => {
    const f = settlementFixture();

    f.paymentIntent.client_secret =
        "mock_private_value";

    f.charge.receipt_url =
        "https://example.com/private";

    const result = validate(f.input);

    for (const field of [
        "client_secret",
        "receipt_url",
        "paymentIntent",
        "charge",
        "invoice",
        "subscription",
        "metadata",
        "customer",
        "uid"
    ]) {
        assert.equal(result[field], undefined);
    }
});

test("successful settlement never authorizes fulfillment", () => {
    const f = settlementFixture();

    assert.equal(
        validate(f.input).fulfillmentAuthorized,
        false
    );
});