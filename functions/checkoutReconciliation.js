import { HttpError } from "./auth.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    prepareCheckoutIntentIdentity
} from "./checkoutIntentIdentity.js";

import {
    validateCheckoutRecovery
} from "./checkoutRecoveryValidation.js";

import {
    executeCheckoutSessionRetrieval
} from "./checkoutSessionRetrieval.js";

export const CHECKOUT_RECONCILIATION_POLICY =
    Object.freeze({
        automaticSessionRecreation: false,
        automaticLockRelease: false,
        automaticRefund: false,
        automaticFulfillment: false,
        automaticEntitlementGrant: false
    });

function conflict() {
    throw new HttpError(
        409,
        "Checkout requires manual reconciliation"
    );
}

function decision(intentId, status, action, extra = {}) {
    return Object.freeze({
        intentId,
        status,
        action,
        ...extra,
        sessionRecreationAllowed: false,
        lockReleaseAllowed: false,
        fulfillmentAuthorized: false,
        refundAuthorized: false,
        entitlementGrantAuthorized: false
    });
}

export async function executeCheckoutReconciliation({
    db,
    stripe,
    verified,
    billing,
    requestId,
    expectedLiveMode,
    now = Date.now()
} = {}) {
    const input = {
        verified,
        billing,
        requestId,
        expectedLiveMode,
        now
    };

    const identity =
        prepareCheckoutIntentIdentity(input);

    let snapshot;

    try {
        snapshot = await db
            .collection("store_checkout_intents")
            .doc(identity.intentId)
            .get();
    } catch {
        throw new HttpError(
            503,
            "Checkout reconciliation temporarily unavailable"
        );
    }

    if (!snapshot.exists) {
        throw new HttpError(
            404,
            "Checkout intent unavailable"
        );
    }

    const recovery = validateCheckoutRecovery({
        ...input,
        record: snapshot.data()
    });

    if (recovery.recoveryAction === "reconcile_only") {
        return decision(
            identity.intentId,
            "creating",
            "manual_session_reconciliation"
        );
    }

    if (recovery.recoveryAction !== "retrieve_existing") {
        conflict();
    }

    const session =
        await executeCheckoutSessionRetrieval({
            db,
            stripe,
            ...input
        });

    if (
        session.intentId !== identity.intentId ||
        session.stripeSessionId !==
            recovery.stripeSessionId
    ) {
        conflict();
    }

    const details = {
        stripeSessionId: session.stripeSessionId,
        paymentStatus: session.paymentStatus,
        expiresAt: session.expiresAt
    };

    if (session.status === "open") {
        return decision(
            identity.intentId,
            "open",
            "resume_existing_checkout",
            {
                ...details,
                url: session.url
            }
        );
    }

    if (session.status === "complete") {
        if (session.paymentStatus === "paid") {
            return decision(
                identity.intentId,
                "complete",
                "verify_payment_and_fulfillment",
                details
            );
        }

        if (session.paymentStatus === "unpaid") {
            return decision(
                identity.intentId,
                "complete",
                "await_payment_reconciliation",
                details
            );
        }

        if (
            session.paymentStatus ===
                "no_payment_required"
        ) {
            return decision(
                identity.intentId,
                "complete",
                "verify_no_payment_required",
                details
            );
        }

        conflict();
    }

    if (session.status === "expired") {
        return decision(
            identity.intentId,
            "expired",
            "manual_expiration_reconciliation",
            details
        );
    }

    conflict();
}

export async function reconcileCheckoutSession(input) {
    requirePaymentAvailability("checkout");

    return executeCheckoutReconciliation(input);
}