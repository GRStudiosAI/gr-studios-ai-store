import {
    evaluateStripeCatalogEligibility
} from "./stripeCatalogEligibility.js";

import { HttpError } from "./auth.js";

const CATEGORIES = Object.freeze([
    "Music",
    "Merch",
    "Digital",
    "Movies",
    "Pictures",
    "Storage"
]);

function invalid(message) {
    throw new HttpError(409, message);
}

function identifier(value, prefix) {
    if (
        typeof value !== "string" ||
        value.length > 128 ||
        !new RegExp(
            "^" + prefix + "_[A-Za-z0-9]+$"
        ).test(value)
    ) {
        invalid("Invalid Stripe catalog identifier");
    }

    return value;
}

function httpsUrl(value) {
    if (
        typeof value !== "string" ||
        value.length > 2048
    ) {
        invalid("Invalid catalog URL");
    }

    let url;

    try {
        url = new URL(value);
    } catch {
        invalid("Invalid catalog URL");
    }

    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password
    ) {
        invalid("Invalid catalog URL");
    }

    return url.href;
}

function optionalInteger(value, maximum) {
    if (value === undefined || value === "") {
        return undefined;
    }

    if (
        typeof value !== "string" ||
        !/^\d+$/.test(value)
    ) {
        invalid("Invalid numeric catalog metadata");
    }

    const number = Number(value);

    if (
        !Number.isSafeInteger(number) ||
        number < 0 ||
        number > maximum
    ) {
        invalid("Invalid numeric catalog metadata");
    }

    return number;
}

function optionalBoolean(value) {
    if (value === undefined || value === "") {
        return false;
    }

    if (value === "true") return true;
    if (value === "false") return false;

    invalid("Invalid boolean catalog metadata");
}

export function normalizeStripeCatalogEntry({
    product,
    price,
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
        typeof product !== "object" ||
        product.deleted === true
    ) {
        invalid("Invalid Stripe product");
    }

    const stripeProductId = identifier(
        product.id,
        "prod"
    );

    if (
        product.livemode !== expectedLiveMode ||
        typeof product.active !== "boolean"
    ) {
        invalid("Invalid Stripe product environment");
    }

    if (product.active === false) {
        return Object.freeze({
            stripeProductId,
            publish: false,
            reason: "inactive-product"
        });
    }

    if (!price || typeof price !== "object") {
        invalid("Stripe default price unavailable");
    }

    const stripePriceId = identifier(
        price.id,
        "price"
    );

    const defaultPriceId =
        typeof product.default_price === "string"
            ? product.default_price
            : product.default_price?.id;

    if (defaultPriceId !== stripePriceId) {
        invalid("Stripe default price mismatch");
    }

    const priceProductId =
        typeof price.product === "string"
            ? price.product
            : price.product?.id;

    if (
        priceProductId !== stripeProductId ||
        price.livemode !== expectedLiveMode ||
        typeof price.active !== "boolean"
    ) {
        invalid("Stripe price ownership mismatch");
    }

    if (price.type === "recurring" || price.recurring != null) {
        return Object.freeze({
            stripeProductId,
            publish: false,
            reason: "subscription-excluded"
        });
    }

    if (price.active === false) {
        return Object.freeze({
            stripeProductId,
            publish: false,
            reason: "inactive-price"
        });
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

    if (
        typeof product.name !== "string" ||
        !product.name.trim() ||
        product.name.length > 250
    ) {
        invalid("Invalid product name");
    }

    const description = product.description ?? "";

    if (
        typeof description !== "string" ||
        description.length > 10000
    ) {
        invalid("Invalid product description");
    }

    const metadata = product.metadata ?? {};

    if (
        typeof metadata !== "object" ||
        Array.isArray(metadata)
    ) {
        invalid("Invalid Stripe metadata");
    }

    const category = metadata.category;
    const membershipVIP = optionalBoolean(metadata.isVIP);

    if (
        category === "VIP" ||
        membershipVIP === true ||
        (
            typeof metadata.system === "string" &&
            metadata.system.trim().toLowerCase() === "ai"
        )
    ) {
        return Object.freeze({
            stripeProductId,
            publish: false,
            reason: "membership-excluded"
        });
    }

    if (!CATEGORIES.includes(category)) {
        invalid("Unsupported product category");
    }

    if (
        !Array.isArray(product.images) ||
        product.images.length > 8
    ) {
        invalid("Invalid Stripe product images");
    }

    const images = product.images.map(httpsUrl);

    const downloadUrl =
        metadata.downloadUrl === undefined ||
        metadata.downloadUrl === ""
            ? null
            : httpsUrl(metadata.downloadUrl);

    const stock = optionalInteger(
        metadata.stock,
        1000000
    );

    const storageCapacityGB = optionalInteger(
        metadata.storageCapacityGB,
        1000000
    );



    if (
        category === "Merch" &&
        stock === undefined
    ) {
        invalid("Merchandise stock unavailable");
    }

    if (
        category === "Storage" &&
        (
            storageCapacityGB === undefined ||
            storageCapacityGB === 0
        )
    ) {
        invalid("Storage allocation unavailable");
    }

    const publicData = {
        name: product.name.trim(),
        description,
        price: price.unit_amount / 100,
        currency: "USD",
        category,
        imageUrl: images[0] ?? "",
        stripeProductId,
        stripePriceId,
        hasDownload: downloadUrl !== null
    };

    if (stock !== undefined) {
        publicData.stock = stock;
    }

    if (storageCapacityGB !== undefined) {
        publicData.storageCapacityGB =
            storageCapacityGB;
    }

    if (price.type !== "one_time") {
        invalid("Unsupported Stripe price type");
    }

    const collection = "products";

    const privateData = downloadUrl
        ? Object.freeze({
            stripeProductId,
            stripePriceId,
            downloadUrl
        })
        : null;

    return Object.freeze({
        stripeProductId,
        publish: true,
        collection,
        publicData: Object.freeze(publicData),
        privateData
    });
}

export function normalizeStripeStoreProduct({
    product,
    prices,
    inventoryComplete,
    expectedLiveMode
}) {
    const eligibility = evaluateStripeCatalogEligibility({
        product,
        prices,
        inventoryComplete,
        expectedLiveMode
    });

    if (!eligibility.eligible) {
        return Object.freeze({
            stripeProductId: eligibility.stripeProductId,
            publish: false,
            reason: eligibility.reason
        });
    }

    const defaultPrice = prices.find(
        price =>
            price.id === eligibility.defaultStripePriceId
    );

    // Reuse existing product-field validation.
    // Billing fields below come exclusively from verified eligibility.
    const normalized = normalizeStripeCatalogEntry({
        product,
        price: {
            ...defaultPrice,
            type: "one_time",
            recurring: null
        },
        expectedLiveMode
    });

    if (!normalized.publish) {
        return normalized;
    }

    const defaultOption = eligibility.billingOptions.find(
        option =>
            option.stripePriceId ===
            eligibility.defaultStripePriceId
    );

    const publicData = Object.freeze({
        ...normalized.publicData,
        billingType: defaultOption.type,
        billingInterval: defaultOption.interval,
        billingIntervalCount: defaultOption.intervalCount,
        allowsOneTime: eligibility.allowsOneTime,
        allowsRecurring: eligibility.allowsRecurring,
        billingOptions: eligibility.billingOptions
    });

    const privateData = normalized.privateData
        ? Object.freeze({
            ...normalized.privateData,
            stripePriceIds: Object.freeze(
                eligibility.billingOptions.map(
                    option => option.stripePriceId
                )
            )
        })
        : null;

    return Object.freeze({
        stripeProductId: eligibility.stripeProductId,
        publish: true,
        collection: "products",
        publicData,
        privateData
    });
}
