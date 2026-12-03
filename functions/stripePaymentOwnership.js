import { HttpError } from "./auth.js";

import {
    verifyStripeCustomerOwnership
} from "./paymentSecurity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    executeStripePaymentEventValidation
} from "./stripePaymentEvents.js";

function conflict() {
    throw new HttpError(
        409,
        "Payment ownership verification failed"
    );
}

function unavailable() {
    throw new HttpError(
        503,
        "Payment ownership temporarily unavailable"
    );
}

function validId(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

function validUid(value) {
    return (
        typeof value === "string" &&
        value.trim().length > 0 &&
        value.length <= 128 &&
        !/[\u0000-\u001f\u007f/]/.test(value) &&
        ![".", "..", "guest_user"].includes(value)
    );
}

function validateSession(session, event) {
    const pattern = event.livemode
        ? /^cs_live_[A-Za-z0-9]+$/
        : /^cs_test_[A-Za-z0-9]+$/;

    if (
        !session ||
        session.object !== "checkout.session" ||
        session.id !== event.objectId ||
        !validId(session.id, pattern) ||
        session.livemode !== event.livemode ||
        session.metadata?.system !== "store" ||
        !validUid(session.metadata?.uid) ||
        !validId(
            session.metadata?.checkoutIntentId,
            /^[a-f0-9]{64}$/
        ) ||
        session.client_reference_id !==
            session.metadata.checkoutIntentId ||
        !validId(
            session.customer,
            /^cus_[A-Za-z0-9]+$/
        ) ||
        !["payment", "subscription"].includes(
            session.mode
        ) ||
        session.currency !== "usd" ||
        !Number.isSafeInteger(
            session.amount_subtotal
        ) ||
        session.amount_subtotal <= 0 ||
        !Number.isSafeInteger(
            session.amount_total
        ) ||
        session.amount_total < 0 ||
        !Number.isSafeInteger(
            session.expires_at
        ) ||
        session.expires_at <= 0 ||
        !["open", "complete", "expired"].includes(
            session.status
        ) ||
        ![
            "paid",
            "unpaid",
            "no_payment_required"
        ].includes(session.payment_status)
    ) {
        conflict();
    }

    if (
        session.status !== "complete" &&
        session.payment_status !== "unpaid"
    ) {
        conflict();
    }
}

function validateRecord(record, session, event) {
    const intentId =
        session.metadata.checkoutIntentId;

    if (
        !record ||
        record.version !== 1 ||
        record.intentId !== intentId ||
        record.uid !== session.metadata.uid ||
        record.stripeCustomerId !== session.customer ||
        record.expectedLiveMode !== event.livemode ||
        !validId(
            record.fingerprint,
            /^[a-f0-9]{64}$/
        ) ||
        record.idempotencyKey !==
            `store-checkout-v1-${intentId}` ||
        record.status !== "session_created" ||
        record.stripeSessionId !== session.id ||
        record.stripeSessionExpiresAt !==
            session.expires_at ||
        record.sessionLockToken != null ||
        record.sessionLockAcquiredAt != null ||
        !validId(
            record.sessionCompletionToken,
            /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
        ) ||
        record.mode !== session.mode ||
        record.currency !== session.currency ||
        record.subtotal !== session.amount_subtotal ||
        record.parameters?.customer !== session.customer ||
        record.parameters?.mode !== session.mode ||
        record.parameters?.client_reference_id !==
            intentId ||
        record.parameters?.metadata?.system !==
            "store" ||
        record.parameters?.metadata?.uid !==
            record.uid ||
        record.parameters?.metadata?.checkoutIntentId !==
            intentId ||
        !Array.isArray(record.items) ||
        record.items.length < 1 ||
        record.items.length > 50
    ) {
        conflict();
    }
}

export async function executeStripePaymentOwnership(
    input = {}
) {
    // Signature verification is mandatory.
    // Never accept a caller-provided event classification.
    const event =
        executeStripePaymentEventValidation(input);

    if (
        event.action !==
            "verify_store_checkout_intent"
    ) {
        return Object.freeze({
            eventId: event.eventId,
            eventType: event.eventType,
            action: event.action,
            ownershipVerified: false,
            fulfillmentAuthorized: false
        });
    }

    const { db, stripe } = input;

    let session;

    try {
        session = await stripe.checkout.sessions.retrieve(
            event.objectId
        );
    } catch {
        unavailable();
    }

    validateSession(session, event);

    const intentId =
        session.metadata.checkoutIntentId;

    let snapshot;

    try {
        snapshot = await db
            .collection("store_checkout_intents")
            .doc(intentId)
            .get();
    } catch {
        unavailable();
    }

    if (!snapshot.exists) {
        conflict();
    }

    const record = snapshot.data();

    validateRecord(record, session, event);

    let customer;

    try {
        customer = await stripe.customers.retrieve(
            session.customer
        );
    } catch {
        unavailable();
    }

    verifyStripeCustomerOwnership(
        customer,
        record.stripeCustomerId,
        record.uid,
        event.livemode
    );

    return Object.freeze({
        eventId: event.eventId,
        eventType: event.eventType,
        intentId,
        stripeSessionId: session.id,
        livemode: event.livemode,
        mode: session.mode,
        currency: session.currency,
        subtotal: session.amount_subtotal,
        total: session.amount_total,
        sessionStatus: session.status,
        paymentStatus: session.payment_status,
        action: "verify_payment_details",
        ownershipVerified: true,
        fulfillmentAuthorized: false
    });
}

export async function verifyStripePaymentOwnership(
    input
) {
    requirePaymentAvailability(
        "webhookProcessing"
    );

    return executeStripePaymentOwnership(input);
}