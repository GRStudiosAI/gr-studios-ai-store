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

function conflict() {
    throw new HttpError(
        409,
        "Checkout session requires reconciliation"
    );
}

function unavailable() {
    throw new HttpError(
        503,
        "Checkout session temporarily unavailable"
    );
}

function validateRetrievedSession({
    session,
    record,
    identity,
    now
}) {
    if (
        !session ||
        session.object !== "checkout.session" ||
        session.id !== record.stripeSessionId ||
        session.livemode !== identity.expectedLiveMode ||
        session.customer !== identity.stripeCustomerId ||
        session.client_reference_id !== identity.intentId ||
        session.metadata?.system !== "store" ||
        session.metadata?.uid !== identity.uid ||
        session.metadata?.checkoutIntentId !== identity.intentId ||
        session.mode !== record.mode ||
        session.currency !== record.currency ||
        session.amount_subtotal !== record.subtotal ||
        session.expires_at !== record.stripeSessionExpiresAt ||
        !["open", "complete", "expired"].includes(
            session.status
        ) ||
        !["paid", "unpaid", "no_payment_required"].includes(
            session.payment_status
        )
    ) {
        conflict();
    }

    const result = {
        intentId: identity.intentId,
        stripeSessionId: session.id,
        status: session.status,
        paymentStatus: session.payment_status,
        expiresAt: session.expires_at,
        sessionRecreationAllowed: false
    };

    if (session.status === "open") {
        if (
            session.payment_status !== "unpaid" ||
            session.expires_at <= Math.floor(now / 1000) ||
            typeof session.url !== "string" ||
            session.url.length > 4096
        ) {
            conflict();
        }

        let url;

        try {
            url = new URL(session.url);
        } catch {
            conflict();
        }

        if (
            url.origin !== "https://checkout.stripe.com" ||
            url.username ||
            url.password ||
            !url.pathname.startsWith("/c/pay/")
        ) {
            conflict();
        }

        result.url = session.url;
        result.recoveryAction = "resume_existing";
    } else {
        result.recoveryAction = "reconcile_only";
    }

    return Object.freeze(result);
}

export async function executeCheckoutSessionRetrieval({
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
        unavailable();
    }

    if (!snapshot.exists) {
        throw new HttpError(
            404,
            "Checkout intent unavailable"
        );
    }

    const record = snapshot.data();

    const recovery = validateCheckoutRecovery({
        ...input,
        record
    });

    if (
        recovery.recoveryAction !== "retrieve_existing"
    ) {
        conflict();
    }

    if (
        typeof stripe?.checkout?.sessions?.retrieve !==
            "function"
    ) {
        unavailable();
    }

    let session;

    try {
        session = await stripe.checkout.sessions.retrieve(
            recovery.stripeSessionId
        );
    } catch {
        unavailable();
    }

    return validateRetrievedSession({
        session,
        record,
        identity,
        now: Math.max(now, Date.now())
    });
}

export async function retrieveCheckoutSession(input) {
    requirePaymentAvailability("checkout");

    return executeCheckoutSessionRetrieval(input);
}