import { HttpError } from "./auth.js";

import {
    validatePaymentBody,
    validateCatalogId,
    validateStoreReturnUrl
} from "./paymentSecurity.js";


const MAX_CART_ITEMS = 50;
const MAX_QUANTITY = 99;
const MAX_TOTAL_QUANTITY = 100;

function requireAllowedFields(value, allowed) {
    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) {
            throw new HttpError(
                400,
                "Unsupported checkout field"
            );
        }
    }
}

function validateBillingOptionId(value) {
    if (
        typeof value !== "string" ||
        value.length > 128 ||
        !/^price_[A-Za-z0-9]+$/.test(value)
    ) {
        throw new HttpError(
            400,
            "Invalid product billing option"
        );
    }

    return value;
}

function selectBillingOption(body) {
    if (!Object.hasOwn(body, "billingOptionId")) {
        return {};
    }

    return {
        billingOptionId: validateBillingOptionId(
            body.billingOptionId
        )
    };
}

function validateQuantity(value) {
    if (
        !Number.isSafeInteger(value) ||
        value < 1 ||
        value > MAX_QUANTITY
    ) {
        throw new HttpError(
            400,
            "Invalid checkout quantity"
        );
    }

    return value;
}

function validateCartItems(items) {
    if (
        !Array.isArray(items) ||
        items.length < 1 ||
        items.length > MAX_CART_ITEMS
    ) {
        throw new HttpError(
            400,
            "Invalid shopping cart"
        );
    }

    const seen = new Set();
    let totalQuantity = 0;

    const validated = items.map(item => {
        validatePaymentBody(item);

        requireAllowedFields(
            item,
            ["itemId", "quantity", "billingOptionId"]
        );

        const itemId = validateCatalogId(item.itemId);

        if (seen.has(itemId)) {
            throw new HttpError(
                400,
                "Duplicate shopping cart item"
            );
        }

        seen.add(itemId);

        const quantity = validateQuantity(
            item.quantity
        );

        totalQuantity += quantity;

        if (totalQuantity > MAX_TOTAL_QUANTITY) {
            throw new HttpError(
                400,
                "Shopping cart quantity exceeded"
            );
        }

        return Object.freeze({
            itemId,
            quantity,
            ...selectBillingOption(item)
        });
    });

    return Object.freeze(validated);
}

export function validateCheckoutRequest(input) {
    const body = validatePaymentBody(input);

    const commonFields = [
        "kind",
        "successUrl",
        "cancelUrl"
    ];

    let selection;

    switch (body.kind) {
        case "product": {
            requireAllowedFields(
                body,
                [...commonFields, "itemId", "billingOptionId"]
            );

            selection = {
                itemId: validateCatalogId(body.itemId),
                quantity: 1,
                ...selectBillingOption(body)
            };

            break;
        }

        case "cart": {
            requireAllowedFields(
                body,
                [...commonFields, "items"]
            );

            selection = {
                items: validateCartItems(body.items)
            };

            break;
        }

        default:
            throw new HttpError(
                400,
                "Unsupported checkout type"
            );
    }

    return Object.freeze({
        kind: body.kind,
        ...selection,

        successUrl: validateStoreReturnUrl(
            body.successUrl,
            "/?checkout=success"
        ),

        cancelUrl: validateStoreReturnUrl(
            body.cancelUrl,
            "/"
        )
    });
}