import { createHash } from "node:crypto";
import { HttpError } from "./auth.js";

function conflict() {
    throw new HttpError(
        409,
        "Persistent payment identity verification failed"
    );
}

function validId(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

function digest(parts) {
    return createHash("sha256")
        .update(JSON.stringify(parts), "utf8")
        .digest("hex");
}

export function preparePersistentPaymentIdentity({
    settlement,
    expectedLiveMode
} = {}) {
    if (
        typeof expectedLiveMode !== "boolean" ||
        !settlement ||
        typeof settlement !== "object" ||
        Array.isArray(settlement) ||
        settlement.livemode !== expectedLiveMode ||
        settlement.ownershipVerified !== true ||
        settlement.lineItemsVerified !== true ||
        settlement.settlementVerified !== true ||
        settlement.paymentVerified !== true ||
        settlement.fulfillmentAuthorized !== false ||
        settlement.currency !== "usd" ||
        !Number.isSafeInteger(settlement.amountReceived) ||
        settlement.amountReceived <= 0 ||
        settlement.amountReceived !== settlement.total ||
        settlement.amountReceived !== settlement.subtotal ||
        settlement.sessionStatus !== "complete" ||
        settlement.paymentStatus !== "paid" ||
        !validId(
            settlement.intentId,
            /^[a-f0-9]{64}$/
        ) ||
        !validId(
            settlement.stripeSessionId,
            expectedLiveMode
                ? /^cs_live_[A-Za-z0-9]+$/
                : /^cs_test_[A-Za-z0-9]+$/
        ) ||
        !validId(
            settlement.stripePaymentIntentId,
            /^pi_[A-Za-z0-9]+$/
        ) ||
        !validId(
            settlement.stripeChargeId,
            /^ch_[A-Za-z0-9]+$/
        )
    ) {
        conflict();
    }

    const mode = settlement.mode;

    if (mode === "payment") {
        if (
            settlement.action !==
                "prepare_transactional_fulfillment" ||
            settlement.stripeInvoiceId != null ||
            settlement.stripeSubscriptionId != null
        ) {
            conflict();
        }
    } else if (mode === "subscription") {
        if (
            settlement.action !==
                "verify_persistent_payment_identity" ||
            !validId(
                settlement.stripeInvoiceId,
                /^in_[A-Za-z0-9]+$/
            ) ||
            !validId(
                settlement.stripeSubscriptionId,
                /^sub_[A-Za-z0-9]+$/
            )
        ) {
            conflict();
        }
    } else {
        conflict();
    }

    const environment = expectedLiveMode
        ? "live"
        : "test";

    const identity = {
        version: 1,
        environment,
        livemode: expectedLiveMode,
        mode,
        intentId: settlement.intentId,
        stripeSessionId: settlement.stripeSessionId,
        stripePaymentIntentId:
            settlement.stripePaymentIntentId,
        stripeChargeId:
            settlement.stripeChargeId,
        stripeInvoiceId:
            settlement.stripeInvoiceId ?? null,
        stripeSubscriptionId:
            settlement.stripeSubscriptionId ?? null,
        currency: settlement.currency,
        amountReceived: settlement.amountReceived
    };

    const paymentIdentityId = digest([
        "store-payment-v1",
        environment,
        identity.stripePaymentIntentId
    ]);

    const chargeIdentityId = digest([
        "store-charge-v1",
        environment,
        identity.stripeChargeId
    ]);

    const checkoutIdentityId = digest([
        "store-checkout-settlement-v1",
        environment,
        identity.intentId
    ]);

    const invoiceIdentityId =
        identity.stripeInvoiceId === null
            ? null
            : digest([
                "store-invoice-v1",
                environment,
                identity.stripeInvoiceId
            ]);

    const fingerprint = digest([
        "store-payment-fingerprint-v1",
        identity.version,
        identity.environment,
        identity.mode,
        identity.intentId,
        identity.stripeSessionId,
        identity.stripePaymentIntentId,
        identity.stripeChargeId,
        identity.stripeInvoiceId,
        identity.stripeSubscriptionId,
        identity.currency,
        identity.amountReceived
    ]);

    return Object.freeze({
        ...identity,
        paymentIdentityId,
        chargeIdentityId,
        checkoutIdentityId,
        invoiceIdentityId,
        fingerprint,
        identityPrepared: true,
        persistenceCompleted: false,
        fulfillmentAuthorized: false
    });
}