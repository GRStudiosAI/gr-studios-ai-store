import { HttpError } from "./auth.js";

import {
    validateCatalogAmount,
    validateStripePriceId
} from "./paymentSecurity.js";

const CATEGORIES = new Set([
    "Music",
    "Merch",
    "Digital",
    "Movies",
    "Pictures",
    "Storage"
]);

const INTERVALS = new Set([
    "day",
    "week",
    "month",
    "year"
]);

function invalid(message) {
    throw new HttpError(409, message);
}

function validObject(value) {
    return (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value)
    );
}

function validateStoredPriceId(value) {
    try {
        return validateStripePriceId(value);
    } catch {
        invalid("Invalid stored billing option");
    }
}

function validatedAmount(price, currency) {
    const result = validateCatalogAmount(price, currency);

    if (
        !validObject(result) ||
        !Number.isSafeInteger(result.amount) ||
        result.amount <= 0 ||
        result.currency !== "usd"
    ) {
        invalid("Invalid validated catalog amount");
    }

    return result.amount;
}

function normalizeOption(option) {
    if (!validObject(option)) {
        invalid("Invalid catalog billing option");
    }

    const stripePriceId = validateStoredPriceId(
        option.stripePriceId
    );

    if (
        option.currency !== "USD" ||
        !Number.isSafeInteger(option.amount) ||
        option.amount <= 0
    ) {
        invalid("Invalid catalog billing amount");
    }

    const unitAmount = validatedAmount(
        option.price,
        option.currency
    );

    if (unitAmount !== option.amount) {
        invalid("Inconsistent catalog billing amount");
    }

    if (option.type === "one_time") {
        if (
            option.interval !== null ||
            option.intervalCount !== null
        ) {
            invalid("Invalid one-time billing configuration");
        }
    } else if (option.type === "recurring") {
        if (
            !INTERVALS.has(option.interval) ||
            !Number.isSafeInteger(option.intervalCount) ||
            option.intervalCount < 1
        ) {
            invalid("Invalid recurring billing configuration");
        }
    } else {
        invalid("Unsupported product billing type");
    }

    return Object.freeze({
        stripePriceId,
        unitAmount,
        currency: "usd",
        billingType: option.type,
        billingInterval: option.interval,
        billingIntervalCount: option.intervalCount
    });
}

export function resolveProductBillingOption({
    product,
    billingOptionId
}) {
    if (!validObject(product)) {
        invalid("Invalid catalog product");
    }

    if (!CATEGORIES.has(product.category)) {
        invalid("Unsupported catalog product category");
    }

    if (
        product.isVIP === true ||
        product.isMembership === true ||
        product.isDonation === true ||
        (
            typeof product.system === "string" &&
            product.system.trim().toLowerCase() === "ai"
        )
    ) {
        invalid("Excluded catalog product");
    }

    if (
        typeof product.stripeProductId !== "string" ||
        !/^prod_[A-Za-z0-9]+$/.test(
            product.stripeProductId
        )
    ) {
        invalid("Invalid Stripe product identifier");
    }

    const defaultPriceId = validateStoredPriceId(
        product.stripePriceId
    );

    const selectedPriceId =
        billingOptionId === undefined
            ? defaultPriceId
            : validateStripePriceId(billingOptionId);

    if (!Object.hasOwn(product, "billingOptions")) {
        if (
            selectedPriceId !== defaultPriceId ||
            product.allowsRecurring === true ||
            (
                product.billingType !== undefined &&
                product.billingType !== "one_time"
            ) ||
            product.billingInterval != null ||
            product.billingIntervalCount != null
        ) {
            invalid("Unverified legacy billing configuration");
        }

        if (product.currency !== "USD") {
            invalid("Unsupported catalog currency");
        }

        return Object.freeze({
            stripeProductId: product.stripeProductId,
            stripePriceId: defaultPriceId,
            unitAmount: validatedAmount(
                product.price,
                product.currency
            ),
            currency: "usd",
            billingType: "one_time",
            billingInterval: null,
            billingIntervalCount: null
        });
    }

    if (
        !Array.isArray(product.billingOptions) ||
        product.billingOptions.length === 0
    ) {
        invalid("Missing catalog billing options");
    }

    const options = new Map();

    for (const rawOption of product.billingOptions) {
        const option = normalizeOption(rawOption);

        if (options.has(option.stripePriceId)) {
            invalid("Duplicate catalog billing option");
        }

        options.set(option.stripePriceId, option);
    }

    const defaultOption = options.get(defaultPriceId);

    if (!defaultOption) {
        invalid("Missing default catalog billing option");
    }

    if (
        product.currency !== "USD" ||
        validatedAmount(
            product.price,
            product.currency
        ) !== defaultOption.unitAmount ||
        product.billingType !== defaultOption.billingType ||
        product.billingInterval !==
            defaultOption.billingInterval ||
        product.billingIntervalCount !==
            defaultOption.billingIntervalCount
    ) {
        invalid("Inconsistent default billing configuration");
    }

    const allowsOneTime = [...options.values()].some(
        option => option.billingType === "one_time"
    );

    const allowsRecurring = [...options.values()].some(
        option => option.billingType === "recurring"
    );

    if (
        product.allowsOneTime !== allowsOneTime ||
        product.allowsRecurring !== allowsRecurring
    ) {
        invalid("Inconsistent catalog billing eligibility");
    }

    const selectedOption = options.get(selectedPriceId);

    if (!selectedOption) {
        invalid("Billing option does not belong to product");
    }

    return Object.freeze({
        stripeProductId: product.stripeProductId,
        ...selectedOption
    });
}
