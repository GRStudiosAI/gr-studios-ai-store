import { HttpError } from "./auth.js";

import {
    validateInvoicePaymentAssociation
} from "./stripeInvoicePaymentAssociation.js";

function conflict() {
    throw new HttpError(
        409,
        "Invoice line-item verification failed"
    );
}

function validId(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

function emptyArray(value) {
    return Array.isArray(value) && value.length === 0;
}

function exactDecimal(value, amount) {
    if (
        typeof value !== "string" ||
        !/^[0-9]+(?:\.0+)?$/.test(value)
    ) {
        return false;
    }

    return Number(value) === amount;
}

export function validateInitialInvoiceLines(input = {}) {
    const verified = validateInvoicePaymentAssociation(input);

    const {
        record,
        subscription,
        invoice,
        invoiceLines,
        expectedLiveMode
    } = input;

    if (
        !invoiceLines ||
        invoiceLines.object !== "list" ||
        invoiceLines.has_more !== false ||
        !Array.isArray(invoiceLines.data) ||
        invoiceLines.data.length !== record.items.length
    ) {
        conflict();
    }

    const expected = new Map(
        record.items.map(item => [
            item.stripePriceId,
            item
        ])
    );

    const subscriptionItems = new Map(
        subscription.items.data.map(item => [
            item.price.id,
            item.id
        ])
    );

    const seenLines = new Set();
    const seenPrices = new Set();

    let subtotal = 0;
    let recurringCount = 0;
    let oneTimeCount = 0;

    for (const line of invoiceLines.data) {
        const pricing = line?.pricing;
        const details = pricing?.price_details;
        const item = expected.get(details?.price);

        if (
            !line ||
            line.object !== "line_item" ||
            !validId(
                line.id,
                /^il_[A-Za-z0-9]+$/
            ) ||
            seenLines.has(line.id) ||
            !item ||
            seenPrices.has(details.price) ||
            line.invoice !== invoice.id ||
            line.livemode !== expectedLiveMode ||
            line.currency !== item.currency ||
            line.quantity !== item.quantity ||
            line.amount !== item.unitAmount * item.quantity ||
            !Number.isSafeInteger(line.amount) ||
            line.amount <= 0 ||
            pricing.type !== "price_details" ||
            details.product !== item.stripeProductId ||
            !exactDecimal(
                pricing.unit_amount_decimal,
                item.unitAmount
            ) ||
            !emptyArray(line.discount_amounts) ||
            !emptyArray(line.discounts) ||
            !emptyArray(line.taxes) ||
            !Number.isSafeInteger(line.period?.start) ||
            !Number.isSafeInteger(line.period?.end) ||
            line.period.start <= 0 ||
            line.period.end < line.period.start
        ) {
            conflict();
        }

        const parent = line.parent;

        if (item.billingType === "recurring") {
            const recurring = parent?.subscription_item_details;

            if (
                parent?.type !== "subscription_item_details" ||
                !recurring ||
                recurring.subscription !== subscription.id ||
                recurring.subscription_item !==
                    subscriptionItems.get(item.stripePriceId) ||
                recurring.proration !== false ||
                parent.invoice_item_details != null ||
                line.period.end <= line.period.start
            ) {
                conflict();
            }

            recurringCount++;
        } else if (item.billingType === "one_time") {
            const oneTime = parent?.invoice_item_details;

            if (
                parent?.type !== "invoice_item_details" ||
                !oneTime ||
                !validId(
                    oneTime.invoice_item,
                    /^ii_[A-Za-z0-9]+$/
                ) ||
                oneTime.proration !== false ||
                (
                    oneTime.subscription != null &&
                    oneTime.subscription !== subscription.id
                ) ||
                parent.subscription_item_details != null
            ) {
                conflict();
            }

            oneTimeCount++;
        } else {
            conflict();
        }

        seenLines.add(line.id);
        seenPrices.add(details.price);

        subtotal += line.amount;

        if (!Number.isSafeInteger(subtotal)) {
            conflict();
        }
    }

    if (
        seenPrices.size !== expected.size ||
        subtotal !== record.subtotal ||
        subtotal !== verified.invoiceAmountPaid ||
        recurringCount !== verified.recurringItemCount ||
        oneTimeCount !== verified.oneTimeItemCount
    ) {
        conflict();
    }

    return Object.freeze({
        ...verified,
        invoiceLineItemsVerified: true,
        invoiceLineCount: seenLines.size,
        invoiceLineSubtotal: subtotal,
        settlementVerified: false,
        paymentVerified: false,
        fulfillmentAuthorized: false,
        action: "verify_captured_invoice_payment"
    });
}