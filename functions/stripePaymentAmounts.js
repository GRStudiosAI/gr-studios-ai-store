import { HttpError } from "./auth.js";

const CATEGORIES = Object.freeze([
    "Music",
    "Movies",
    "Pictures",
    "Digital",
    "Merch",
    "Storage"
]);

const INTERVALS = Object.freeze([
    "day",
    "week",
    "month",
    "year"
]);

function conflict() {
    throw new HttpError(
        409,
        "Purchased line-item verification failed"
    );
}

function integer(value, minimum = 0) {
    return (
        Number.isSafeInteger(value) &&
        value >= minimum
    );
}

function identifier(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

function safeAdd(a, b) {
    const result = a + b;

    if (!integer(result)) {
        conflict();
    }

    return result;
}

function validateStoredItem(item) {
    if (
        !item ||
        typeof item.itemId !== "string" ||
        !item.itemId.trim() ||
        !CATEGORIES.includes(item.category) ||
        !identifier(
            item.stripeProductId,
            /^prod_[A-Za-z0-9]+$/
        ) ||
        !identifier(
            item.stripePriceId,
            /^price_[A-Za-z0-9]+$/
        ) ||
        !integer(item.quantity, 1) ||
        item.quantity > 99 ||
        !integer(item.unitAmount, 1) ||
        item.currency !== "usd" ||
        !["one_time", "recurring"].includes(
            item.billingType
        )
    ) {
        conflict();
    }

    if (item.billingType === "recurring") {
        if (
            !INTERVALS.includes(
                item.billingInterval
            ) ||
            !integer(
                item.billingIntervalCount,
                1
            )
        ) {
            conflict();
        }
    } else if (
        item.billingInterval != null ||
        item.billingIntervalCount != null
    ) {
        conflict();
    }

    const subtotal =
        item.unitAmount * item.quantity;

    if (!integer(subtotal, 1)) {
        conflict();
    }

    return subtotal;
}

export function validatePurchasedLineItems({
    record,
    session,
    lineItems,
    inventoryComplete,
    expectedLiveMode
} = {}) {
    if (
        typeof expectedLiveMode !== "boolean" ||
        inventoryComplete !== true ||
        !record ||
        record.version !== 1 ||
        record.expectedLiveMode !== expectedLiveMode ||
        record.status !== "session_created" ||
        !session ||
        session.object !== "checkout.session" ||
        session.livemode !== expectedLiveMode ||
        session.id !== record.stripeSessionId ||
        session.customer !== record.stripeCustomerId ||
        session.metadata?.system !== "store" ||
        session.metadata?.uid !== record.uid ||
        session.metadata?.checkoutIntentId !==
            record.intentId ||
        session.client_reference_id !== record.intentId ||
        session.mode !== record.mode ||
        !["payment", "subscription"].includes(
            session.mode
        ) ||
        session.currency !== "usd" ||
        record.currency !== "usd" ||
        !integer(record.subtotal, 1) ||
        session.amount_subtotal !== record.subtotal ||
        !integer(session.amount_total) ||
        !Array.isArray(record.items) ||
        !Array.isArray(lineItems) ||
        record.items.length < 1 ||
        record.items.length > 50 ||
        lineItems.length !== record.items.length
    ) {
        conflict();
    }

    const expected = new Map();
    const itemIds = new Set();

    let expectedSubtotal = 0;
    let totalQuantity = 0;
    let recurringCount = 0;
    let oneTimeCount = 0;

    const intervals = new Set();

    for (const item of record.items) {
        const subtotal =
            validateStoredItem(item);

        if (
            expected.has(item.stripePriceId) ||
            itemIds.has(item.itemId)
        ) {
            conflict();
        }

        expected.set(
            item.stripePriceId,
            item
        );

        itemIds.add(item.itemId);

        expectedSubtotal = safeAdd(
            expectedSubtotal,
            subtotal
        );

        totalQuantity = safeAdd(
            totalQuantity,
            item.quantity
        );

        if (item.billingType === "recurring") {
            recurringCount++;

            intervals.add(
                `${item.billingInterval}:${item.billingIntervalCount}`
            );
        } else {
            oneTimeCount++;
        }
    }

    if (
        expectedSubtotal !== record.subtotal ||
        totalQuantity > 100 ||
        (
            recurringCount > 0
                ? session.mode !== "subscription"
                : session.mode !== "payment"
        ) ||
        (
            session.mode === "subscription" &&
            (
                recurringCount > 20 ||
                oneTimeCount > 20 ||
                intervals.size > 1
            )
        )
    ) {
        conflict();
    }

    const parameters =
        record.parameters?.line_items;

    if (
        !Array.isArray(parameters) ||
        parameters.length !== expected.size
    ) {
        conflict();
    }

    const parameterPrices = new Set();

    for (const parameter of parameters) {
        const item =
            expected.get(parameter?.price);

        if (
            !item ||
            parameterPrices.has(parameter.price) ||
            parameter.quantity !== item.quantity
        ) {
            conflict();
        }

        parameterPrices.add(parameter.price);
    }

    const seenPrices = new Set();
    const seenLines = new Set();

    let actualSubtotal = 0;
    let actualTotal = 0;
    let discountTotal = 0;
    let taxTotal = 0;

    for (const line of lineItems) {
        const price = line?.price;

        const item =
            expected.get(price?.id);

        if (
            !item ||
            line.object !== "item" ||
            !identifier(
                line.id,
                /^li_[A-Za-z0-9]+$/
            ) ||
            seenLines.has(line.id) ||
            seenPrices.has(price.id) ||
            price.object !== "price" ||
            price.livemode !== expectedLiveMode ||
            price.product !== item.stripeProductId ||
            price.currency !== item.currency ||
            price.unit_amount !== item.unitAmount ||
            price.type !== item.billingType ||
            price.billing_scheme !== "per_unit" ||
            price.custom_unit_amount != null ||
            price.transform_quantity != null ||
            line.quantity !== item.quantity ||
            line.currency !== item.currency ||
            line.amount_subtotal !==
                item.unitAmount * item.quantity ||
            !integer(line.amount_discount) ||
            !integer(line.amount_tax) ||
            !integer(line.amount_total) ||
            line.amount_discount >
                line.amount_subtotal
        ) {
            conflict();
        }

        if (item.billingType === "recurring") {
            if (
                price.recurring?.interval !==
                    item.billingInterval ||
                price.recurring?.interval_count !==
                    item.billingIntervalCount ||
                price.recurring?.usage_type !==
                    "licensed"
            ) {
                conflict();
            }
        } else if (price.recurring != null) {
            conflict();
        }

        // Initial policy supports non-inclusive tax only.
        if (price.tax_behavior === "inclusive") {
            conflict();
        }

        const calculatedTotal = safeAdd(
            line.amount_subtotal -
                line.amount_discount,
            line.amount_tax
        );

        if (
            calculatedTotal !== line.amount_total
        ) {
            conflict();
        }

        seenPrices.add(price.id);
        seenLines.add(line.id);

        actualSubtotal = safeAdd(
            actualSubtotal,
            line.amount_subtotal
        );

        actualTotal = safeAdd(
            actualTotal,
            line.amount_total
        );

        discountTotal = safeAdd(
            discountTotal,
            line.amount_discount
        );

        taxTotal = safeAdd(
            taxTotal,
            line.amount_tax
        );
    }

    const details = session.total_details;

    if (
        !details ||
        !integer(details.amount_discount) ||
        !integer(details.amount_tax) ||
        !integer(details.amount_shipping) ||
        details.amount_discount !== discountTotal ||
        details.amount_tax !== taxTotal ||
        actualSubtotal !== expectedSubtotal ||
        safeAdd(
            actualTotal,
            details.amount_shipping
        ) !== session.amount_total
    ) {
        conflict();
    }

    if (
        details.amount_shipping > 0 &&
        record.requiresShipping !== true
    ) {
        conflict();
    }

    // Discounts and shipping charges require a separately
    // approved pricing policy before fulfillment.
    const additionalPricingReviewRequired =
        discountTotal > 0 ||
        details.amount_shipping > 0 ||
        taxTotal > 0;

    return Object.freeze({
        intentId: record.intentId,
        stripeSessionId: session.id,
        currency: "usd",
        subtotal: actualSubtotal,
        discount: discountTotal,
        tax: taxTotal,
        shipping: details.amount_shipping,
        total: session.amount_total,
        itemCount: lineItems.length,
        totalQuantity,
        recurringCount,
        oneTimeCount,
        lineItemsVerified: true,
        additionalPricingReviewRequired,
        paymentVerified: false,
        fulfillmentAuthorized: false
    });
}