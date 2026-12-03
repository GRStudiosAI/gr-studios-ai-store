import { HttpError } from "./auth.js";

import {
    resolveProductBillingOption
} from "./checkoutBillingResolution.js";

import {

    validateStripePriceId,
    validatePrivateDownloadKey
} from "./paymentSecurity.js";

import {
    validateCheckoutRequest
} from "./checkoutValidation.js";

const PRODUCT_CATEGORIES = Object.freeze([
    "Music",
    "Merch",
    "Digital",
    "Movies",
    "Pictures",
    "Storage"
]);

function validateName(value) {
    if (
        typeof value !== "string" ||
        !value.trim() ||
        value.length > 250 ||
        /[\u0000-\u001f\u007f]/.test(value)
    ) {
        throw new HttpError(
            409,
            "Invalid catalog name"
        );
    }

    return value.trim();
}

function validateStripeProductId(value) {
    if (
        typeof value !== "string" ||
        !/^prod_[A-Za-z0-9]+$/.test(value)
    ) {
        throw new HttpError(
            409,
            "Invalid Stripe product"
        );
    }

    return value;
}

async function readCatalogDocument(
    db,
    collection,
    itemId
) {
    const snapshot = await db
        .collection(collection)
        .doc(itemId)
        .get();

    if (!snapshot.exists) {
        throw new HttpError(
            404,
            "Catalog item unavailable"
        );
    }

    const data = snapshot.data();

    if (
        !data ||
        typeof data !== "object" ||
        Array.isArray(data)
    ) {
        throw new HttpError(
            409,
            "Invalid catalog configuration"
        );
    }

    return data;
}

export function validateCatalogFulfillment(
    privateProduct,
    stripeProductId,
    stripePriceId
) {
    if (
        !privateProduct ||
        typeof privateProduct !== "object" ||
        Array.isArray(privateProduct)
    ) {
        throw new HttpError(
            409,
            "Invalid private fulfillment configuration"
        );
    }

    const hasUrl =
        privateProduct.downloadUrl !== undefined;

    const hasKey =
        privateProduct.downloadObjectKey !== undefined;

    if (hasUrl && hasKey) {
        throw new HttpError(
            409,
            "Ambiguous private fulfillment configuration"
        );
    }

    if (hasUrl) {
        validateStripeProductId(stripeProductId);
        validateStripePriceId(stripePriceId);

        if (
            privateProduct.stripeProductId !== stripeProductId
        ) {
            throw new HttpError(
                409,
                "Private fulfillment ownership mismatch"
            );
        }

        const defaultPriceId = validateStripePriceId(
            privateProduct.stripePriceId
        );

        let authorizedPriceIds = [defaultPriceId];

        if (Object.hasOwn(privateProduct, "stripePriceIds")) {
            const configured = privateProduct.stripePriceIds;

            if (
                !Array.isArray(configured) ||
                configured.length === 0
            ) {
                throw new HttpError(
                    409,
                    "Invalid private fulfillment price inventory"
                );
            }

            authorizedPriceIds = configured.map(
                id => validateStripePriceId(id)
            );

            if (
                new Set(authorizedPriceIds).size !==
                    authorizedPriceIds.length ||
                !authorizedPriceIds.includes(defaultPriceId)
            ) {
                throw new HttpError(
                    409,
                    "Invalid private fulfillment price inventory"
                );
            }
        }

        if (!authorizedPriceIds.includes(stripePriceId)) {
            throw new HttpError(
                409,
                "Private fulfillment ownership mismatch"
            );
        }

        const value = privateProduct.downloadUrl;

        if (
            typeof value !== "string" ||
            !value.trim() ||
            value.length > 2048
        ) {
            throw new HttpError(
                409,
                "Invalid private fulfillment URL"
            );
        }

        let url;

        try {
            url = new URL(value);
        } catch {
            throw new HttpError(
                409,
                "Invalid private fulfillment URL"
            );
        }

        if (
            url.protocol !== "https:" ||
            url.username ||
            url.password
        ) {
            throw new HttpError(
                409,
                "Invalid private fulfillment URL"
            );
        }

        return true;
    }

    if (hasKey) {
        validatePrivateDownloadKey(
            privateProduct.downloadObjectKey
        );

        return true;
    }

    throw new HttpError(
        409,
        "Private fulfillment unavailable"
    );
}

async function resolveProduct(
    db,
    itemId,
    quantity,
    billingOptionId
) {
    const product = await readCatalogDocument(
        db,
        "products",
        itemId
    );

    if (
        !PRODUCT_CATEGORIES.includes(
            product.category
        )
    ) {
        throw new HttpError(
            409,
            "Unsupported product category"
        );
    }

    if (
        product.externalUrl !== undefined &&
        product.externalUrl !== null &&
        product.externalUrl !== ""
    ) {
        throw new HttpError(
            409,
            "External product cannot use Store checkout"
        );
    }

    if (
        product.currency === undefined ||
        product.currency === null
    ) {
        throw new HttpError(
            409,
            "Missing product currency"
        );
    }

    const pricing = resolveProductBillingOption({
        product,
        billingOptionId
    });

    if (
        product.stock !== undefined &&
        (
            !Number.isSafeInteger(product.stock) ||
            product.stock < quantity
        )
    ) {
        throw new HttpError(
            409,
            "Insufficient product availability"
        );
    }

    if (
        product.hasDownload !== undefined &&
        typeof product.hasDownload !== "boolean"
    ) {
        throw new HttpError(
            409,
            "Invalid download availability"
        );
    }

    if (
        product.category === "Merch" &&
        !Number.isSafeInteger(product.stock)
    ) {
        throw new HttpError(
            409,
            "Merchandise inventory unavailable"
        );
    }

    if (
        quantity !== 1 &&
        (
            product.hasDownload === true ||
            product.category === "Storage"
        )
    ) {
        throw new HttpError(
            409,
            "Unsupported product quantity"
        );
    }

    const stripeProductId = pricing.stripeProductId;
    const stripePriceId = pricing.stripePriceId;

    let hasDownload = false;

    if (product.hasDownload === true) {
        const privateProduct =
            await readCatalogDocument(
                db,
                "store_private_products",
                itemId
            );

        validateCatalogFulfillment(
            privateProduct,
            stripeProductId,
            stripePriceId
        );

        hasDownload = true;
    }

    let storageCapacityGB = null;

    if (product.category === "Storage") {
        if (
            !Number.isSafeInteger(
                product.storageCapacityGB
            ) ||
            product.storageCapacityGB <= 0
        ) {
            throw new HttpError(
                409,
                "Invalid storage configuration"
            );
        }

        storageCapacityGB =
            product.storageCapacityGB;
    }

    return Object.freeze({
        kind: "product",
        itemId,
        name: validateName(product.name),
        category: product.category,
        quantity,
        unitAmount: pricing.unitAmount,
        currency: pricing.currency,
        billingType: pricing.billingType,
        billingInterval: pricing.billingInterval,
        billingIntervalCount: pricing.billingIntervalCount,
        stripeProductId,
        stripePriceId,
        hasDownload,
        storageCapacityGB,
        requiresShipping:
            product.category === "Merch"
    });
}

export async function resolveCheckoutCatalog({
    db,
    body
}) {
    const request = validateCheckoutRequest(
        body
    );

    let items;
    let mode = "payment";

    switch (request.kind) {
        case "product":
            items = [
                await resolveProduct(
                    db,
                    request.itemId,
                    1,
                    request.billingOptionId
                )
            ];
            break;

        case "cart":
            items = [];

            for (const item of request.items) {
                items.push(
                    await resolveProduct(
                        db,
                        item.itemId,
                        item.quantity,
                        item.billingOptionId
                    )
                );
            }

            break;

        default:
            throw new HttpError(
                400,
                "Unsupported checkout type"
            );
    }

    if (
        items.some(
            item => item.billingType === "recurring"
        )
    ) {
        mode = "subscription";
    }

    let subtotal = 0;

    for (const item of items) {
        const lineTotal =
            item.unitAmount * item.quantity;

        if (
            !Number.isSafeInteger(lineTotal) ||
            lineTotal <= 0
        ) {
            throw new HttpError(
                409,
                "Invalid checkout total"
            );
        }

        subtotal += lineTotal;

        if (!Number.isSafeInteger(subtotal)) {
            throw new HttpError(
                409,
                "Checkout total exceeded"
            );
        }
    }

    return Object.freeze({
        kind: request.kind,
        mode,
        currency: "usd",
        subtotal,
        items: Object.freeze(items),
        requiresShipping: items.some(
            item => item.requiresShipping
        ),
        successUrl: request.successUrl,
        cancelUrl: request.cancelUrl
    });
}