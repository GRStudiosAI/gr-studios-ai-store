import {
    evaluateStripeCatalogEligibility
} from "./stripeCatalogEligibility.js";

import { HttpError } from "./auth.js";

import {
    validateStripePriceId
} from "./paymentSecurity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    resolveCheckoutCatalog
} from "./checkoutCatalog.js";

function rejectPrice() {
    throw new HttpError(
        409,
        "Checkout pricing verification failed"
    );
}

async function retrievePrice(
    stripe,
    priceId
) {
    try {
        return await stripe.prices.retrieve(
            priceId,
            {
                expand: ["product"]
            }
        );
    } catch {
        throw new HttpError(
            503,
            "Checkout pricing temporarily unavailable"
        );
    }
}

async function verifyCatalogItem({
    stripe,
    item,
    expectedLiveMode
}) {
    if (item.kind !== "product") {
        rejectPrice();
    }

    const priceId = validateStripePriceId(
        item.stripePriceId
    );

    const price = await retrievePrice(
        stripe,
        priceId
    );

    if (
        !price ||
        price.id !== priceId ||
        price.active !== true ||
        price.livemode !== expectedLiveMode ||
        price.currency !== item.currency ||
        price.unit_amount !== item.unitAmount ||
        price.billing_scheme !== "per_unit" ||
        price.custom_unit_amount != null ||
        price.transform_quantity != null
    ) {
        rejectPrice();
    }

    const product = price.product;

    if (
        !product ||
        typeof product !== "object" ||
        product.deleted === true ||
        product.id !== item.stripeProductId ||
        product.active !== true ||
        product.livemode !== expectedLiveMode
    ) {
        rejectPrice();
    }

    const billingType = item.billingType ?? "one_time";

    if (price.type !== billingType) {
        rejectPrice();
    }

    if (billingType === "one_time") {
        if (
            price.recurring != null ||
            item.billingInterval != null ||
            item.billingIntervalCount != null
        ) {
            rejectPrice();
        }
    } else if (billingType === "recurring") {
        if (
            !price.recurring ||
            price.recurring.usage_type !== "licensed" ||
            price.recurring.interval !== item.billingInterval ||
            price.recurring.interval_count !==
                item.billingIntervalCount ||
            !["day", "week", "month", "year"].includes(
                item.billingInterval
            ) ||
            !Number.isSafeInteger(item.billingIntervalCount) ||
            item.billingIntervalCount < 1
        ) {
            rejectPrice();
        }
    } else {
        rejectPrice();
    }

    const prices = [];
    let startingAfter;

    try {
        for (let pageNumber = 0; pageNumber < 100; pageNumber++) {
            const page = await stripe.prices.list({
                product: product.id,
                active: true,
                limit: 100,
                ...(startingAfter
                    ? { starting_after: startingAfter }
                    : {})
            });

            if (
                !page ||
                !Array.isArray(page.data) ||
                typeof page.has_more !== "boolean"
            ) {
                rejectPrice();
            }

            prices.push(...page.data);

            if (!page.has_more) {
                startingAfter = undefined;
                break;
            }

            const next = page.data.at(-1)?.id;

            if (!next || next === startingAfter) {
                rejectPrice();
            }

            startingAfter = next;
        }
    } catch (error) {
        if (error instanceof HttpError) {
            throw error;
        }

        throw new HttpError(
            503,
            "Checkout pricing temporarily unavailable"
        );
    }

    if (startingAfter !== undefined) {
        rejectPrice();
    }

    const eligibility = evaluateStripeCatalogEligibility({
        product,
        prices,
        inventoryComplete: true,
        expectedLiveMode
    });

    if (
        !eligibility.eligible ||
        eligibility.category !== item.category
    ) {
        rejectPrice();
    }

    const selected = eligibility.billingOptions.find(
        option => option.stripePriceId === priceId
    );

    if (
        !selected ||
        selected.type !== billingType ||
        selected.amount !== item.unitAmount ||
        selected.currency.toLowerCase() !== item.currency ||
        selected.interval !== (item.billingInterval ?? null) ||
        selected.intervalCount !==
            (item.billingIntervalCount ?? null)
    ) {
        rejectPrice();
    }

    return Object.freeze({
        price: priceId,
        quantity: item.quantity
    });
}

export async function executeCheckoutPriceVerification({
    db,
    stripe,
    body,
    expectedLiveMode
}) {
    if (typeof expectedLiveMode !== "boolean") {
        throw new HttpError(
            503,
            "Payment environment unavailable"
        );
    }

    const catalog = await resolveCheckoutCatalog({
        db,
        body
    });

    const lineItems = [];

    for (const item of catalog.items) {
        lineItems.push(
            await verifyCatalogItem({
                stripe,
                item,
                expectedLiveMode
            })
        );
    }

    return Object.freeze({
        catalog,
        lineItems: Object.freeze(lineItems)
    });
}

export async function verifyCheckoutStripePrices(options) {
    requirePaymentAvailability("checkout");

    return executeCheckoutPriceVerification(
        options
    );
}