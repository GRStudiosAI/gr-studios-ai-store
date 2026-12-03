import { HttpError } from "./auth.js";

const CATEGORIES = Object.freeze([
    "Music",
    "Merch",
    "Digital",
    "Movies",
    "Pictures",
    "Storage"
]);

const EXCLUDED_TYPES = new Set([
    "membership",
    "memberships",
    "vip",
    "donation",
    "donations"
]);

function invalid(message) {
    throw new HttpError(409, message);
}

function normalize(value) {
    return typeof value === "string"
        ? value.trim().toLowerCase()
        : "";
}

function excluded(stripeProductId, reason) {
    return Object.freeze({
        stripeProductId,
        eligible: false,
        reason,
        billingOptions: Object.freeze([])
    });
}

export function evaluateStripeCatalogEligibility({
    product,
    prices,
    inventoryComplete,
    expectedLiveMode
}) {
    if (typeof expectedLiveMode !== "boolean") {
        throw new HttpError(
            503,
            "Payment environment unavailable"
        );
    }

    if (
        !product ||
        typeof product.id !== "string" ||
        !/^prod_[A-Za-z0-9]+$/.test(product.id) ||
        product.livemode !== expectedLiveMode
    ) {
        invalid("Invalid Stripe product");
    }

    const stripeProductId = product.id;

    if (
        product.deleted === true ||
        product.active === false
    ) {
        return excluded(
            stripeProductId,
            "inactive-product"
        );
    }

    if (product.active !== true) {
        invalid("Invalid product status");
    }

    const metadata = product.metadata ?? {};

    if (
        typeof metadata !== "object" ||
        Array.isArray(metadata)
    ) {
        invalid("Invalid product metadata");
    }

    const category = normalize(metadata.category);
    const system = normalize(metadata.system);
    const productType = normalize(metadata.productType);
    const kind = normalize(metadata.kind);
    const type = normalize(metadata.type);

    for (const flag of [
        "isVIP",
        "isMembership",
        "isDonation"
    ]) {
        if (
            metadata[flag] !== undefined &&
            metadata[flag] !== "" &&
            metadata[flag] !== "true" &&
            metadata[flag] !== "false"
        ) {
            invalid("Invalid classification metadata");
        }
    }

    if (
        system === "ai" ||
        metadata.isVIP === "true" ||
        metadata.isMembership === "true" ||
        metadata.isDonation === "true" ||
        [category, productType, kind, type].some(
            value => EXCLUDED_TYPES.has(value)
        )
    ) {
        return excluded(
            stripeProductId,
            "excluded-product-type"
        );
    }

    if (!CATEGORIES.includes(metadata.category)) {
        return excluded(
            stripeProductId,
            "unsupported-category"
        );
    }

    if (
        inventoryComplete !== true ||
        !Array.isArray(prices)
    ) {
        invalid("Incomplete Stripe price inventory");
    }

    const seen = new Set();
    const billingOptions = [];

    for (const price of prices) {
        if (
            !price ||
            typeof price.id !== "string" ||
            !/^price_[A-Za-z0-9]+$/.test(price.id) ||
            seen.has(price.id) ||
            price.livemode !== expectedLiveMode ||
            typeof price.active !== "boolean"
        ) {
            invalid("Invalid Stripe price");
        }

        seen.add(price.id);

        const owner =
            typeof price.product === "string"
                ? price.product
                : price.product?.id;

        if (owner !== stripeProductId) {
            invalid("Stripe price ownership mismatch");
        }

        if (price.active === false) {
            continue;
        }

        if (
            price.currency !== "usd" ||
            !Number.isSafeInteger(price.unit_amount) ||
            price.unit_amount <= 0 ||
            price.billing_scheme !== "per_unit" ||
            price.custom_unit_amount != null ||
            price.transform_quantity != null
        ) {
            invalid("Unsupported Stripe pricing");
        }

        const option = {
            stripePriceId: price.id,
            currency: "USD",
            amount: price.unit_amount,
            price: price.unit_amount / 100,
            type: price.type
        };

        if (price.type === "one_time") {
            if (price.recurring != null) {
                invalid("Inconsistent one-time price");
            }

            option.interval = null;
            option.intervalCount = null;
        } else if (price.type === "recurring") {
            const recurring = price.recurring;

            if (
                !recurring ||
                !["day", "week", "month", "year"].includes(
                    recurring.interval
                ) ||
                !Number.isSafeInteger(
                    recurring.interval_count
                ) ||
                recurring.interval_count < 1 ||
                recurring.usage_type !== "licensed"
            ) {
                invalid("Unsupported recurring product price");
            }

            option.interval = recurring.interval;
            option.intervalCount = recurring.interval_count;
        } else {
            invalid("Unsupported Stripe price type");
        }

        billingOptions.push(Object.freeze(option));
    }

    if (billingOptions.length === 0) {
        return excluded(
            stripeProductId,
            "no-active-prices"
        );
    }

    const defaultPriceId =
        typeof product.default_price === "string"
            ? product.default_price
            : product.default_price?.id;

    if (
        defaultPriceId &&
        !seen.has(defaultPriceId)
    ) {
        invalid("Missing default price inventory");
    }

    const defaultOption = billingOptions.find(
        option => option.stripePriceId === defaultPriceId
    );

    if (!defaultOption) {
        return excluded(
            stripeProductId,
            "active-default-price-required"
        );
    }

    return Object.freeze({
        stripeProductId,
        eligible: true,
        category: metadata.category,
        defaultStripePriceId: defaultOption.stripePriceId,
        allowsOneTime: billingOptions.some(
            option => option.type === "one_time"
        ),
        allowsRecurring: billingOptions.some(
            option => option.type === "recurring"
        ),
        billingOptions: Object.freeze(billingOptions)
    });
}
