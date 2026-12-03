import { HttpError } from "./auth.js";

export const PAYMENT_MAINTENANCE = Object.freeze({
    checkout: true,
    shipping: true,
    billingPortal: true,
    webhookProcessing: true
});

export function requirePaymentAvailability(operation) {
    if (
        typeof operation !== "string" ||
        !Object.hasOwn(PAYMENT_MAINTENANCE, operation)
    ) {
        throw new HttpError(
            503,
            "Payment operation unavailable"
        );
    }

    if (PAYMENT_MAINTENANCE[operation] !== false) {
        throw new HttpError(
            503,
            "Payment services are temporarily unavailable"
        );
    }
}

export function getPaymentAvailability() {
    return Object.freeze({
        checkout: PAYMENT_MAINTENANCE.checkout === false,
        shipping: PAYMENT_MAINTENANCE.shipping === false,
        billingPortal:
            PAYMENT_MAINTENANCE.billingPortal === false,
        webhookProcessing:
            PAYMENT_MAINTENANCE.webhookProcessing === false
    });
}
