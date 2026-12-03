import test from "node:test";
import assert from "node:assert/strict";

import {
    validateInitialRecurringInvoice
} from "./stripeRecurringSettlement.js";

function fixture() {
    const intentId = "a".repeat(64);

    const metadata = {
        system: "store",
        uid: "customer_test",
        checkoutIntentId: intentId
    };

    const item = {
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
        items: [item]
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

    const price = {
        object: "price",
        id: item.stripePriceId,
        product: item.stripeProductId,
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
    };

    const subscriptionItem = {
        object: "subscription_item",
        id: "si_Example123",
        subscription: session.subscription,
        quantity: 1,
        price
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
            data: [subscriptionItem]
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

    return {
        record,
        session,
        subscription,
        invoice,
        item,
        price,
        subscriptionItem,

        input: {
            record,
            session,
            subscription,
            invoice,
            expectedLiveMode: false
        }
    };
}

const validate = validateInitialRecurringInvoice;

function reject(f) {
    assert.throws(
        () => validate(f.input),
        error => error.status === 409
    );
}

test("initial recurring invoice ownership verified", () => {
    const f = fixture();
    const result = validate(f.input);

    assert.equal(result.invoiceOwnershipVerified, true);
    assert.equal(result.subscriptionItemsVerified, true);
    assert.equal(result.invoiceAmountsVerified, true);
    assert.equal(result.invoiceAmountPaid, 500);
    assert.equal(result.invoiceLineItemsVerified, false);
    assert.equal(result.paymentVerified, false);
    assert.equal(result.settlementVerified, false);
    assert.equal(result.fulfillmentAuthorized, false);
    assert.ok(Object.isFrozen(result));
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`recurring ${interval} billing verified`, () => {
        const f = fixture();

        f.item.billingInterval = interval;
        f.price.recurring.interval = interval;

        assert.equal(
            validate(f.input).subscriptionItemsVerified,
            true
        );
    });
}

for (const [field, value] of [
    ["id", "in_Other123"],
    ["customer", "cus_Other123"],
    ["livemode", true],
    ["currency", "eur"],
    ["status", "open"],
    ["status", "void"],
    ["status", "uncollectible"],
    ["billing_reason", "subscription_cycle"],
    ["billing_reason", "manual"],
    ["collection_method", "send_invoice"],
    ["subtotal", 499],
    ["total", 499],
    ["amount_due", 499],
    ["amount_paid", 499],
    ["amount_paid", 501],
    ["amount_remaining", 1],
    ["amount_overpaid", 1],
    ["starting_balance", -100],
    ["ending_balance", 100],
    ["parent", null],
    ["status_transitions", null]
]) {
    test(`rejects invoice ${field}: ${value}`, () => {
        const f = fixture();

        f.invoice[field] = value;

        reject(f);
    });
}

for (const [field, value] of [
    ["id", "sub_Other123"],
    ["customer", "cus_Other123"],
    ["livemode", true],
    ["currency", "eur"],
    ["status", "incomplete"],
    ["status", "past_due"],
    ["status", "canceled"],
    ["status", "trialing"],
    ["status", "unpaid"],
    ["collection_method", "send_invoice"],
    ["metadata", null],
    ["items", null]
]) {
    test(`rejects subscription ${field}: ${value}`, () => {
        const f = fixture();

        f.subscription[field] = value;

        reject(f);
    });
}

for (const [field, value] of [
    ["status", "open"],
    ["payment_status", "unpaid"],
    ["payment_status", "no_payment_required"],
    ["mode", "payment"],
    ["customer", "cus_Other123"],
    ["invoice", null],
    ["subscription", null],
    ["amount_total", 499],
    ["livemode", true]
]) {
    test(`rejects session ${field}: ${value}`, () => {
        const f = fixture();

        f.session[field] = value;

        reject(f);
    });
}

for (const [field, value] of [
    ["id", "price_Other123"],
    ["product", "prod_Other123"],
    ["currency", "eur"],
    ["unit_amount", 501],
    ["livemode", true],
    ["type", "one_time"],
    ["billing_scheme", "tiered"],
    ["tax_behavior", "inclusive"],
    ["custom_unit_amount", {}],
    ["transform_quantity", {}]
]) {
    test(`rejects subscription price ${field}`, () => {
        const f = fixture();

        f.price[field] = value;

        reject(f);
    });
}

test("incorrect subscription item quantity rejected", () => {
    const f = fixture();

    f.subscriptionItem.quantity = 2;

    reject(f);
});

test("incorrect recurring interval rejected", () => {
    const f = fixture();

    f.price.recurring.interval = "year";

    reject(f);
});

test("incorrect recurring interval count rejected", () => {
    const f = fixture();

    f.price.recurring.interval_count = 2;

    reject(f);
});

test("metered recurring product rejected", () => {
    const f = fixture();

    f.price.recurring.usage_type = "metered";

    reject(f);
});

test("incomplete subscription inventory rejected", () => {
    const f = fixture();

    f.subscription.items.has_more = true;

    reject(f);
});

test("unexpected subscription item rejected", () => {
    const f = fixture();

    f.subscription.items.data.push(
        structuredClone(f.subscriptionItem)
    );

    reject(f);
});

test("incorrect invoice subscription ownership rejected", () => {
    const f = fixture();

    f.invoice.parent.subscription_details.subscription =
        "sub_Other123";

    reject(f);
});

test("AI subscription metadata rejected", () => {
    const f = fixture();

    f.subscription.metadata.system = "ai";

    reject(f);
});

test("incorrect invoice customer metadata rejected", () => {
    const f = fixture();

    f.invoice.parent.subscription_details.metadata.uid =
        "other_customer";

    reject(f);
});

test("membership category rejected", () => {
    const f = fixture();

    f.item.category = "Membership";

    reject(f);
});

test("donation category rejected", () => {
    const f = fixture();

    f.item.category = "Donation";

    reject(f);
});

test("historical inactive price remains valid", () => {
    const f = fixture();

    f.price.active = false;

    assert.equal(
        validate(f.input).subscriptionItemsVerified,
        true
    );
});

test("mixed one-time and recurring initial invoice", () => {
    const f = fixture();

    f.record.items.push({
        ...f.item,
        itemId: "product_music",
        category: "Music",
        stripeProductId: "prod_Music123",
        stripePriceId: "price_Music123",
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null,
        unitAmount: 300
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

    const result = validate(f.input);

    assert.equal(result.invoiceAmountPaid, 800);
    assert.equal(result.oneTimeItemCount, 1);
    assert.equal(result.recurringItemCount, 1);
    assert.equal(result.fulfillmentAuthorized, false);
});

test("additional pricing requires separate review", () => {
    const f = fixture();

    f.session.total_details.amount_tax = 100;

    reject(f);
});

test("live environment remains isolated", () => {
    const f = fixture();

    f.input.expectedLiveMode = true;
    f.record.expectedLiveMode = true;
    f.session.livemode = true;
    f.subscription.livemode = true;
    f.invoice.livemode = true;
    f.price.livemode = true;

    f.record.stripeSessionId =
        "cs_live_Example123";

    f.session.id = f.record.stripeSessionId;

    assert.equal(
        validate(f.input).invoiceOwnershipVerified,
        true
    );
});

test("validation preserves original records", () => {
    const f = fixture();

    const before = JSON.stringify(f.input);

    validate(f.input);

    assert.equal(
        JSON.stringify(f.input),
        before
    );
});

test("private invoice data not exposed", () => {
    const f = fixture();

    f.invoice.hosted_invoice_url =
        "https://example.com/private";

    const result = validate(f.input);

    for (const field of [
        "uid",
        "metadata",
        "customer",
        "stripeCustomerId",
        "hosted_invoice_url",
        "invoice",
        "subscription",
        "items"
    ]) {
        assert.equal(result[field], undefined);
    }
});