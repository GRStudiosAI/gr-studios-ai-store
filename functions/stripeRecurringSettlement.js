import { HttpError } from "./auth.js";

const INTERVALS = Object.freeze([
    "day",
    "week",
    "month",
    "year"
]);

const CATEGORIES = Object.freeze([
    "Music",
    "Movies",
    "Pictures",
    "Digital",
    "Merch",
    "Storage"
]);

function conflict() {
    throw new HttpError(
        409,
        "Recurring invoice verification failed"
    );
}

function validId(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

function integer(value, minimum = 0) {
    return (
        Number.isSafeInteger(value) &&
        value >= minimum
    );
}

function validateMetadata(metadata, record) {
    if (
        metadata?.system !== "store" ||
        metadata?.uid !== record.uid ||
        metadata?.checkoutIntentId !== record.intentId
    ) {
        conflict();
    }
}

export function validateInitialRecurringInvoice({
    record,
    session,
    subscription,
    invoice,
    expectedLiveMode
} = {}) {
    if (
        typeof expectedLiveMode !== "boolean" ||
        !record ||
        record.version !== 1 ||
        record.status !== "session_created" ||
        record.expectedLiveMode !== expectedLiveMode ||
        record.mode !== "subscription" ||
        record.currency !== "usd" ||
        !validId(
            record.intentId,
            /^[a-f0-9]{64}$/
        ) ||
        !validId(
            record.stripeCustomerId,
            /^cus_[A-Za-z0-9]+$/
        ) ||
        typeof record.uid !== "string" ||
        !record.uid.trim() ||
        record.uid.length > 128 ||
        !integer(record.subtotal, 1) ||
        record.sessionLockToken != null ||
        record.sessionLockAcquiredAt != null ||
        !Array.isArray(record.items) ||
        record.items.length < 1 ||
        record.items.length > 40
    ) {
        conflict();
    }

    const sessionPattern = expectedLiveMode
        ? /^cs_live_[A-Za-z0-9]+$/
        : /^cs_test_[A-Za-z0-9]+$/;

    if (
        !session ||
        session.object !== "checkout.session" ||
        !validId(session.id, sessionPattern) ||
        session.id !== record.stripeSessionId ||
        session.livemode !== expectedLiveMode ||
        session.customer !== record.stripeCustomerId ||
        session.client_reference_id !== record.intentId ||
        session.mode !== "subscription" ||
        session.status !== "complete" ||
        session.payment_status !== "paid" ||
        session.currency !== "usd" ||
        session.expires_at !== record.stripeSessionExpiresAt ||
        session.amount_subtotal !== record.subtotal ||
        session.amount_total !== record.subtotal ||
        session.total_details?.amount_discount !== 0 ||
        session.total_details?.amount_tax !== 0 ||
        session.total_details?.amount_shipping !== 0 ||
        !validId(
            session.subscription,
            /^sub_[A-Za-z0-9]+$/
        ) ||
        !validId(
            session.invoice,
            /^in_[A-Za-z0-9]+$/
        )
    ) {
        conflict();
    }

    validateMetadata(session.metadata, record);

    if (
        !subscription ||
        subscription.object !== "subscription" ||
        subscription.id !== session.subscription ||
        subscription.livemode !== expectedLiveMode ||
        subscription.customer !== record.stripeCustomerId ||
        subscription.currency !== "usd" ||
        subscription.status !== "active" ||
        subscription.collection_method !==
            "charge_automatically"
    ) {
        conflict();
    }

    validateMetadata(
        subscription.metadata,
        record
    );

    if (
        !invoice ||
        invoice.object !== "invoice" ||
        invoice.id !== session.invoice ||
        invoice.livemode !== expectedLiveMode ||
        invoice.customer !== record.stripeCustomerId ||
        invoice.currency !== "usd" ||
        invoice.status !== "paid" ||
        invoice.billing_reason !== "subscription_create" ||
        invoice.collection_method !==
            "charge_automatically" ||
        invoice.parent?.type !== "subscription_details" ||
        invoice.parent?.subscription_details?.subscription !==
            subscription.id ||
        invoice.subtotal !== record.subtotal ||
        invoice.total !== record.subtotal ||
        invoice.amount_due !== record.subtotal ||
        invoice.amount_paid !== record.subtotal ||
        invoice.amount_remaining !== 0 ||
        invoice.amount_overpaid !== 0 ||
        invoice.starting_balance !== 0 ||
        invoice.ending_balance !== 0 ||
        !integer(
            invoice.status_transitions?.paid_at,
            1
        )
    ) {
        conflict();
    }

    validateMetadata(
        invoice.parent.subscription_details.metadata,
        record
    );

    const expected = new Map();
    const itemIds = new Set();
    const priceIds = new Set();
    const intervals = new Set();

    let subtotal = 0;
    let oneTimeCount = 0;
    let totalQuantity = 0;

    for (const item of record.items) {
        if (
            !item ||
            typeof item.itemId !== "string" ||
            !item.itemId.trim() ||
            itemIds.has(item.itemId) ||
            !CATEGORIES.includes(item.category) ||
            !validId(
                item.stripeProductId,
                /^prod_[A-Za-z0-9]+$/
            ) ||
            !validId(
                item.stripePriceId,
                /^price_[A-Za-z0-9]+$/
            ) ||
            priceIds.has(item.stripePriceId) ||
            item.currency !== "usd" ||
            !integer(item.unitAmount, 1) ||
            !integer(item.quantity, 1) ||
            item.quantity > 99
        ) {
            conflict();
        }

        itemIds.add(item.itemId);
        priceIds.add(item.stripePriceId);

        subtotal += item.unitAmount * item.quantity;
        totalQuantity += item.quantity;

        if (!integer(subtotal, 1)) {
            conflict();
        }

        if (item.billingType === "one_time") {
            if (
                item.billingInterval != null ||
                item.billingIntervalCount != null
            ) {
                conflict();
            }

            oneTimeCount++;
            continue;
        }

        if (
            item.billingType !== "recurring" ||
            !INTERVALS.includes(item.billingInterval) ||
            !integer(item.billingIntervalCount, 1)
        ) {
            conflict();
        }

        intervals.add(
            `${item.billingInterval}:${item.billingIntervalCount}`
        );

        expected.set(item.stripePriceId, item);
    }

    if (
        subtotal !== record.subtotal ||
        totalQuantity > 100 ||
        expected.size < 1 ||
        expected.size > 20 ||
        oneTimeCount > 20 ||
        intervals.size !== 1
    ) {
        conflict();
    }

    const inventory = subscription.items;

    if (
        !inventory ||
        inventory.object !== "list" ||
        inventory.has_more !== false ||
        !Array.isArray(inventory.data) ||
        inventory.data.length !== expected.size
    ) {
        conflict();
    }

    const seenPrices = new Set();
    const seenItems = new Set();

    for (const entry of inventory.data) {
        const price = entry?.price;
        const item = expected.get(price?.id);

        if (
            !item ||
            entry.object !== "subscription_item" ||
            !validId(
                entry.id,
                /^si_[A-Za-z0-9]+$/
            ) ||
            seenItems.has(entry.id) ||
            seenPrices.has(price.id) ||
            entry.subscription !== subscription.id ||
            entry.quantity !== item.quantity ||
            price.object !== "price" ||
            price.livemode !== expectedLiveMode ||
            price.product !== item.stripeProductId ||
            price.currency !== item.currency ||
            price.unit_amount !== item.unitAmount ||
            price.type !== "recurring" ||
            price.billing_scheme !== "per_unit" ||
            price.custom_unit_amount != null ||
            price.transform_quantity != null ||
            price.tax_behavior === "inclusive" ||
            price.recurring?.interval !==
                item.billingInterval ||
            price.recurring?.interval_count !==
                item.billingIntervalCount ||
            price.recurring?.usage_type !== "licensed"
        ) {
            conflict();
        }

        seenItems.add(entry.id);
        seenPrices.add(price.id);
    }

    return Object.freeze({
        intentId: record.intentId,
        stripeSessionId: session.id,
        stripeSubscriptionId: subscription.id,
        stripeInvoiceId: invoice.id,
        livemode: expectedLiveMode,
        currency: "usd",
        invoiceAmountPaid: invoice.amount_paid,
        recurringItemCount: expected.size,
        oneTimeItemCount: oneTimeCount,
        invoiceOwnershipVerified: true,
        subscriptionItemsVerified: true,
        invoiceAmountsVerified: true,
        invoiceLineItemsVerified: false,
        settlementVerified: false,
        paymentVerified: false,
        fulfillmentAuthorized: false,
        action: "verify_invoice_lines_and_payments"
    });
}