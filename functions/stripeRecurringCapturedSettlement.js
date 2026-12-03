import { HttpError } from "./auth.js";

import {
    validateInitialInvoiceLines
} from "./stripeInvoiceLineVerification.js";

function conflict() {
    throw new HttpError(
        409,
        "Recurring captured payment verification failed"
    );
}

function validId(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

export function validateRecurringCapturedSettlement(
    input = {}
) {
    const verified = validateInitialInvoiceLines(input);

    const {
        record,
        paymentIntent,
        charge,
        expectedLiveMode
    } = input;

    const amount = verified.invoiceAmountPaid;

    if (
        !Number.isSafeInteger(amount) ||
        amount <= 0 ||
        !paymentIntent ||
        paymentIntent.object !== "payment_intent" ||
        paymentIntent.id !==
            verified.stripePaymentIntentId ||
        paymentIntent.livemode !== expectedLiveMode ||
        paymentIntent.customer !== record.stripeCustomerId ||
        paymentIntent.currency !== verified.currency ||
        paymentIntent.status !== "succeeded" ||
        paymentIntent.amount !== amount ||
        paymentIntent.amount_received !== amount ||
        paymentIntent.amount_capturable !== 0 ||
        paymentIntent.canceled_at !== null ||
        paymentIntent.last_payment_error !== null ||
        !validId(
            paymentIntent.latest_charge,
            /^ch_[A-Za-z0-9]+$/
        )
    ) {
        conflict();
    }

    // Invoice-generated PaymentIntents do not necessarily
    // inherit the original subscription metadata.
    // Ownership is established through the independently
    // verified invoice payment association and customer.

    const metadata = paymentIntent.metadata;

    if (
        !metadata ||
        typeof metadata !== "object" ||
        Array.isArray(metadata) ||
        (
            Object.hasOwn(metadata, "system") &&
            metadata.system !== "store"
        ) ||
        (
            Object.hasOwn(metadata, "uid") &&
            metadata.uid !== record.uid
        ) ||
        (
            Object.hasOwn(metadata, "checkoutIntentId") &&
            metadata.checkoutIntentId !== record.intentId
        )
    ) {
        conflict();
    }

    if (
        !charge ||
        charge.object !== "charge" ||
        charge.id !== paymentIntent.latest_charge ||
        charge.payment_intent !== paymentIntent.id ||
        charge.customer !== record.stripeCustomerId ||
        charge.livemode !== expectedLiveMode ||
        charge.currency !== verified.currency ||
        charge.status !== "succeeded" ||
        charge.paid !== true ||
        charge.captured !== true ||
        charge.amount !== amount ||
        charge.amount_captured !== amount ||
        charge.amount_refunded !== 0 ||
        charge.refunded !== false ||
        charge.disputed !== false ||
        charge.failure_code !== null ||
        charge.failure_message !== null
    ) {
        conflict();
    }

    return Object.freeze({
        ...verified,
        stripeChargeId: charge.id,
        amountReceived: paymentIntent.amount_received,
        amountCaptured: charge.amount_captured,
        paymentIntentVerified: true,
        capturedChargeVerified: true,
        settlementVerified: true,
        paymentVerified: true,
        fulfillmentAuthorized: false,
        action: "verify_persistent_payment_identity"
    });
}