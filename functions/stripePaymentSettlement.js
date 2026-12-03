import { HttpError } from "./auth.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    executeStripePaymentVerification
} from "./stripePaymentVerification.js";

import {
    verifyStripeCustomerOwnership
} from "./paymentSecurity.js";

function conflict() {
    throw new HttpError(
        409,
        "Payment settlement verification failed"
    );
}

function unavailable() {
    throw new HttpError(
        503,
        "Payment settlement temporarily unavailable"
    );
}

function validId(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

export function validateOneTimeSettlement({
    record,
    session,
    paymentIntent,
    charge,
    expectedLiveMode
} = {}) {
    if (
        typeof expectedLiveMode !== "boolean" ||
        !record ||
        record.version !== 1 ||
        record.status !== "session_created" ||
        record.expectedLiveMode !== expectedLiveMode ||
        record.mode !== "payment" ||
        record.currency !== "usd" ||
        !validId(
            record.intentId,
            /^[a-f0-9]{64}$/
        ) ||
        !validId(
            record.stripeCustomerId,
            /^cus_[A-Za-z0-9]+$/
        ) ||
        typeof record.uid !== "string" ||
        !record.uid.trim() ||
        record.uid.length > 128 ||
        !Number.isSafeInteger(record.subtotal) ||
        record.subtotal <= 0 ||
        record.sessionLockToken != null ||
        record.sessionLockAcquiredAt != null
    ) {
        conflict();
    }

    const sessionPattern = expectedLiveMode
        ? /^cs_live_[A-Za-z0-9]+$/
        : /^cs_test_[A-Za-z0-9]+$/;

    if (
        !session ||
        session.object !== "checkout.session" ||
        !validId(session.id, sessionPattern) ||
        session.id !== record.stripeSessionId ||
        session.livemode !== expectedLiveMode ||
        session.customer !== record.stripeCustomerId ||
        session.mode !== "payment" ||
        session.status !== "complete" ||
        session.payment_status !== "paid" ||
        session.currency !== record.currency ||
        session.client_reference_id !== record.intentId ||
        session.metadata?.system !== "store" ||
        session.metadata?.uid !== record.uid ||
        session.metadata?.checkoutIntentId !==
            record.intentId ||
        session.expires_at !==
            record.stripeSessionExpiresAt ||
        session.amount_subtotal !== record.subtotal ||
        session.amount_total !== record.subtotal ||
        session.total_details?.amount_discount !== 0 ||
        session.total_details?.amount_tax !== 0 ||
        session.total_details?.amount_shipping !== 0 ||
        !validId(
            session.payment_intent,
            /^pi_[A-Za-z0-9]+$/
        ) ||
        session.subscription != null
    ) {
        conflict();
    }

    if (
        !paymentIntent ||
        paymentIntent.object !== "payment_intent" ||
        paymentIntent.id !== session.payment_intent ||
        paymentIntent.livemode !== expectedLiveMode ||
        paymentIntent.customer !== record.stripeCustomerId ||
        paymentIntent.currency !== record.currency ||
        paymentIntent.status !== "succeeded" ||
        paymentIntent.amount !== session.amount_total ||
        paymentIntent.amount_received !==
            session.amount_total ||
        paymentIntent.amount_capturable !== 0 ||
        paymentIntent.metadata?.system !== "store" ||
        paymentIntent.metadata?.uid !== record.uid ||
        paymentIntent.metadata?.checkoutIntentId !==
            record.intentId ||
        !validId(
            paymentIntent.latest_charge,
            /^ch_[A-Za-z0-9]+$/
        )
    ) {
        conflict();
    }

    if (
        !charge ||
        charge.object !== "charge" ||
        charge.id !== paymentIntent.latest_charge ||
        charge.payment_intent !== paymentIntent.id ||
        charge.livemode !== expectedLiveMode ||
        charge.customer !== record.stripeCustomerId ||
        charge.currency !== record.currency ||
        charge.status !== "succeeded" ||
        charge.paid !== true ||
        charge.captured !== true ||
        charge.refunded !== false ||
        charge.disputed !== false ||
        charge.amount_refunded !== 0 ||
        charge.amount !== session.amount_total ||
        charge.amount_captured !== session.amount_total
    ) {
        conflict();
    }

    return Object.freeze({
        intentId: record.intentId,
        stripeSessionId: session.id,
        stripePaymentIntentId: paymentIntent.id,
        stripeChargeId: charge.id,
        livemode: expectedLiveMode,
        currency: record.currency,
        amountReceived: paymentIntent.amount_received,
        settlementVerified: true,
        fulfillmentAuthorized: false
    });
}

export async function executeOneTimePaymentSettlement(
    input = {}
) {
    const verification =
        await executeStripePaymentVerification(input);

    if (
        verification.action !==
            "verify_payment_intent_settlement"
    ) {
        return Object.freeze({
            ...verification,
            settlementVerified: false,
            fulfillmentAuthorized: false
        });
    }

    const { stripe, db } = input;

    let snapshot;
    let session;

    try {
        snapshot = await db
            .collection("store_checkout_intents")
            .doc(verification.intentId)
            .get();

        session = await stripe.checkout.sessions.retrieve(
            verification.stripeSessionId
        );
    } catch {
        unavailable();
    }

    if (!snapshot.exists) {
        conflict();
    }

    const record = snapshot.data();

    if (
        !record ||
        !session ||
        record.intentId !== verification.intentId ||
        record.stripeSessionId !==
            verification.stripeSessionId ||
        record.subtotal !== verification.subtotal ||
        record.expectedLiveMode !==
            verification.livemode ||
        session.id !== verification.stripeSessionId ||
        session.amount_total !== verification.total ||
        session.amount_subtotal !== verification.subtotal ||
        session.status !== "complete" ||
        session.payment_status !== "paid" ||
        session.mode !== "payment" ||
        session.livemode !== verification.livemode ||
        session.customer !== record.stripeCustomerId ||
        !validId(
            session.customer,
            /^cus_[A-Za-z0-9]+$/
        ) ||
        !validId(
            session.payment_intent,
            /^pi_[A-Za-z0-9]+$/
        )
    ) {
        conflict();
    }

    let customer;
    let paymentIntent;

    try {
        customer = await stripe.customers.retrieve(
            record.stripeCustomerId
        );

        paymentIntent =
            await stripe.paymentIntents.retrieve(
                session.payment_intent
            );
    } catch {
        unavailable();
    }

    verifyStripeCustomerOwnership(
        customer,
        record.stripeCustomerId,
        record.uid,
        verification.livemode
    );

    if (
        !paymentIntent ||
        paymentIntent.id !== session.payment_intent ||
        !validId(
            paymentIntent.latest_charge,
            /^ch_[A-Za-z0-9]+$/
        )
    ) {
        conflict();
    }

    let charge;

    try {
        charge = await stripe.charges.retrieve(
            paymentIntent.latest_charge
        );
    } catch {
        unavailable();
    }

    const settlement = validateOneTimeSettlement({
        record,
        session,
        paymentIntent,
        charge,
        expectedLiveMode: verification.livemode
    });

    return Object.freeze({
        ...verification,
        ...settlement,
        action: "prepare_transactional_fulfillment",
        paymentVerified: true,
        fulfillmentAuthorized: false
    });
}

export async function verifyOneTimePaymentSettlement(
    input
) {
    requirePaymentAvailability(
        "webhookProcessing"
    );

    return executeOneTimePaymentSettlement(input);
}