import test from "node:test";
import assert from "node:assert/strict";

import {
    validateInitialInvoiceLines
} from "./stripeInvoiceLineVerification.js";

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

const validate = validateInitialInvoiceLines;

function reject(f) {
    assert.throws(
        () => validate(f.input),
        error => error.status === 409
    );
}

test("initial invoice lines verified", () => {
    const f = lineFixture();
    const result = validate(f.input);

    assert.equal(result.invoiceLineItemsVerified, true);
    assert.equal(result.invoiceLineCount, 1);
    assert.equal(result.invoiceLineSubtotal, 500);
    assert.equal(result.invoicePaymentAssociationVerified, true);
    assert.equal(result.settlementVerified, false);
    assert.equal(result.paymentVerified, false);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.ok(Object.isFrozen(result));
});

for (const [field, value] of [
    ["object", "invoice"],
    ["id", "invalid"],
    ["invoice", "in_Other123"],
    ["livemode", true],
    ["currency", "eur"],
    ["quantity", 2],
    ["quantity", null],
    ["amount", 499],
    ["amount", 501],
    ["amount", -500],
    ["amount", "500"],
    ["pricing", null],
    ["parent", null],
    ["period", null],
    ["discounts", ["di_Example123"]],
    ["discount_amounts", [{ amount: 100 }]],
    ["taxes", [{ amount: 100 }]]
]) {
    test(`rejects incorrect invoice line ${field}`, () => {
        const f = lineFixture();

        f.line[field] = value;

        reject(f);
    });
}

for (const [field, value] of [
    ["price", "price_Other123"],
    ["product", "prod_Other123"],
    ["price", null],
    ["product", null]
]) {
    test(`rejects incorrect pricing ${field}`, () => {
        const f = lineFixture();

        f.line.pricing.price_details[field] = value;

        reject(f);
    });
}

for (const value of [
    null,
    500,
    "499",
    "501",
    "500.01",
    "5e2",
    "-500",
    "500 "
]) {
    test(`rejects incorrect decimal amount ${value}`, () => {
        const f = lineFixture();

        f.line.pricing.unit_amount_decimal = value;

        reject(f);
    });
}

test("exact decimal amount accepted", () => {
    const f = lineFixture();

    f.line.pricing.unit_amount_decimal = "500.000";

    assert.equal(
        validate(f.input).invoiceLineItemsVerified,
        true
    );
});

test("missing invoice line inventory rejected", () => {
    const f = lineFixture();

    f.input.invoiceLines = null;

    reject(f);
});

test("incomplete invoice line inventory rejected", () => {
    const f = lineFixture();

    f.invoiceLines.has_more = true;

    reject(f);
});

test("missing pagination state rejected", () => {
    const f = lineFixture();

    delete f.invoiceLines.has_more;

    reject(f);
});

test("missing invoice lines rejected", () => {
    const f = lineFixture();

    f.invoiceLines.data = [];

    reject(f);
});

test("duplicate invoice line rejected", () => {
    const f = lineFixture();

    f.invoiceLines.data.push(
        structuredClone(f.line)
    );

    reject(f);
});

test("incorrect subscription ownership rejected", () => {
    const f = lineFixture();

    f.line.parent.subscription_item_details.subscription =
        "sub_Other123";

    reject(f);
});

test("incorrect subscription item rejected", () => {
    const f = lineFixture();

    f.line.parent.subscription_item_details.subscription_item =
        "si_Other123";

    reject(f);
});

test("prorated line rejected", () => {
    const f = lineFixture();

    f.line.parent.subscription_item_details.proration = true;

    reject(f);
});

test("invalid recurring period rejected", () => {
    const f = lineFixture();

    f.line.period.end = f.line.period.start;

    reject(f);
});

test("incorrect pricing type rejected", () => {
    const f = lineFixture();

    f.line.pricing.type = "unknown";

    reject(f);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`supports ${interval} recurring products`, () => {
        const f = lineFixture();

        f.record.items[0].billingInterval = interval;

        f.subscription.items.data[0]
            .price.recurring.interval = interval;

        assert.equal(
            validate(f.input).invoiceLineItemsVerified,
            true
        );
    });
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

test("mixed one-time and recurring invoice verified", () => {
    const f = mixedFixture();
    const result = validate(f.input);

    assert.equal(result.invoiceLineCount, 2);
    assert.equal(result.invoiceLineSubtotal, 800);
    assert.equal(result.oneTimeItemCount, 1);
    assert.equal(result.recurringItemCount, 1);
    assert.equal(result.fulfillmentAuthorized, false);
});

test("mixed invoice order does not affect verification", () => {
    const f = mixedFixture();

    f.invoiceLines.data.reverse();

    assert.equal(
        validate(f.input).invoiceLineItemsVerified,
        true
    );
});

test("duplicate line identity rejected in mixed invoice", () => {
    const f = mixedFixture();

    f.oneTimeLine.id = f.line.id;

    reject(f);
});

test("duplicate price rejected in mixed invoice", () => {
    const f = mixedFixture();

    f.oneTimeLine.pricing =
        structuredClone(f.line.pricing);

    reject(f);
});

test("invalid one-time invoice item rejected", () => {
    const f = mixedFixture();

    f.oneTimeLine.parent.invoice_item_details.invoice_item =
        "invalid";

    reject(f);
});

test("one-time product proration rejected", () => {
    const f = mixedFixture();

    f.oneTimeLine.parent.invoice_item_details.proration =
        true;

    reject(f);
});

test("unrelated one-time subscription rejected", () => {
    const f = mixedFixture();

    f.oneTimeLine.parent.invoice_item_details.subscription =
        "sub_Other123";

    reject(f);
});

test("incorrect one-time amount rejected", () => {
    const f = mixedFixture();

    f.oneTimeLine.amount = 301;

    reject(f);
});

test("missing one-time line rejected", () => {
    const f = mixedFixture();

    f.invoiceLines.data.pop();

    reject(f);
});

test("payment association independently revalidated", () => {
    const f = lineFixture();

    f.payment.invoice = "in_Other123";

    reject(f);
});

test("AI metadata remains excluded", () => {
    const f = lineFixture();

    f.subscription.metadata.system = "ai";

    reject(f);
});

test("membership remains excluded", () => {
    const f = lineFixture();

    f.record.items[0].category = "Membership";

    reject(f);
});

test("donation remains excluded", () => {
    const f = lineFixture();

    f.record.items[0].category = "Donation";

    reject(f);
});

test("live environment remains isolated", () => {
    const f = lineFixture();

    f.input.expectedLiveMode = true;
    f.record.expectedLiveMode = true;
    f.session.livemode = true;
    f.subscription.livemode = true;
    f.invoice.livemode = true;
    f.payment.livemode = true;
    f.line.livemode = true;

    f.subscription.items.data[0].price.livemode = true;

    f.record.stripeSessionId = "cs_live_Example123";
    f.session.id = f.record.stripeSessionId;

    assert.equal(
        validate(f.input).livemode,
        true
    );
});

test("original records remain unchanged", () => {
    const f = mixedFixture();
    const before = JSON.stringify(f.input);

    validate(f.input);

    assert.equal(
        JSON.stringify(f.input),
        before
    );
});

test("private invoice data remains excluded", () => {
    const f = lineFixture();

    f.line.metadata = {
        privateData: "not-public"
    };

    const result = validate(f.input);

    for (const field of [
        "invoice",
        "subscription",
        "invoiceLines",
        "invoicePayments",
        "metadata",
        "customer",
        "uid"
    ]) {
        assert.equal(result[field], undefined);
    }
});