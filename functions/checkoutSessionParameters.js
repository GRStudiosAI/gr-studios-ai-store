import { HttpError } from "./auth.js";
import {
    validateStripeCustomerId,
    validateStripePriceId,
    validateStoreReturnUrl
} from "./paymentSecurity.js";

function reject() {
    throw new HttpError(
        409,
        "Invalid checkout session configuration"
    );
}

export function buildCheckoutSessionParameters({
    verified,
    billing,
    intentId
}) {
    const catalog = verified?.catalog;
    const lineItems = verified?.lineItems;

    if (
        !catalog ||
        !Array.isArray(catalog.items) ||
        !Array.isArray(lineItems) ||
        lineItems.length === 0 ||
        lineItems.length !== catalog.items.length ||
        lineItems.length > 50
    ) {
        reject();
    }

    if (
        typeof billing?.uid !== "string" ||
        !billing.uid.trim() ||
        billing.uid.length > 128 ||
        /[\u0000-\u001f\u007f]/.test(billing.uid)
    ) {
        reject();
    }

    if (
        typeof intentId !== "string" ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(intentId)
    ) {
        reject();
    }

    const customer = validateStripeCustomerId(
        billing.stripeCustomerId
    );

    let recurringCount = 0;
    let oneTimeCount = 0;
    let subtotal = 0;
    let totalQuantity = 0;
    const intervals = new Set();
    const seen = new Set();

    const verifiedLines = lineItems.map((line, index) => {
        const item = catalog.items[index];

        if (
            !item ||
            item.kind !== "product" ||
            typeof item.itemId !== "string" ||
            seen.has(item.itemId) ||
            !line ||
            line.price !== item.stripePriceId ||
            line.quantity !== item.quantity ||
            !Number.isSafeInteger(line.quantity) ||
            line.quantity < 1 ||
            line.quantity > 99 ||
            item.currency !== "usd" ||
            !Number.isSafeInteger(item.unitAmount) ||
            item.unitAmount <= 0
        ) {
            reject();
        }

        seen.add(item.itemId);
        subtotal += item.unitAmount * line.quantity;
        totalQuantity += line.quantity;

        if (
            !Number.isSafeInteger(subtotal) ||
            totalQuantity > 100
        ) {
            reject();
        }

        const price = validateStripePriceId(line.price);

        if (item.billingType === "recurring") {
            if (
                !["day", "week", "month", "year"]
                    .includes(item.billingInterval) ||
                !Number.isSafeInteger(
                    item.billingIntervalCount
                ) ||
                item.billingIntervalCount < 1
            ) {
                reject();
            }

            recurringCount++;
            intervals.add(
                `${item.billingInterval}:${item.billingIntervalCount}`
            );
        } else if (item.billingType === "one_time") {
            if (
                item.billingInterval != null ||
                item.billingIntervalCount != null
            ) {
                reject();
            }

            oneTimeCount++;
        } else {
            reject();
        }

        return Object.freeze({
            price,
            quantity: line.quantity
        });
    });

    const mode = recurringCount > 0
        ? "subscription"
        : "payment";

    if (
        catalog.mode !== mode ||
        catalog.currency !== "usd" ||
        catalog.subtotal !== subtotal ||
        typeof catalog.requiresShipping !== "boolean" ||
        catalog.requiresShipping !== catalog.items.some(
            item => item.requiresShipping === true
        )
    ) {
        reject();
    }

    if (
        mode === "subscription" &&
        (
            recurringCount > 20 ||
            oneTimeCount > 20 ||
            intervals.size > 1
        )
    ) {
        reject();
    }

    const metadata = Object.freeze({
        system: "store",
        uid: billing.uid,
        checkoutIntentId: intentId
    });

    const parameters = {
        mode,
        customer,
        client_reference_id: intentId,
        line_items: Object.freeze(verifiedLines),
        success_url: validateStoreReturnUrl(
            catalog.successUrl,
            "/?checkout=success"
        ),
        cancel_url: validateStoreReturnUrl(
            catalog.cancelUrl,
            "/"
        ),
        metadata
    };

    if (mode === "subscription") {
        parameters.subscription_data = Object.freeze({
            metadata
        });
    } else {
        parameters.payment_intent_data = Object.freeze({
            metadata
        });
    }

    return Object.freeze(parameters);
}