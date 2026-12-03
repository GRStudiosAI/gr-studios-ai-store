import { HttpError } from "./auth.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    acquireCheckoutIntent
} from "./checkoutIntentAcquisition.js";

import {
    acquireCheckoutSessionLock
} from "./checkoutSessionLock.js";

import {
    completeCheckoutSessionLock
} from "./checkoutSessionCompletion.js";

import {
    buildCheckoutSessionParameters
} from "./checkoutSessionParameters.js";

import {
    prepareCheckoutIntentIdentity
} from "./checkoutIntentIdentity.js";

export async function executeCheckoutSessionCreation({
    db,
    stripe,
    verified,
    billing,
    requestId,
    expectedLiveMode
} = {}) {
    const input = {
        verified,
        billing,
        requestId,
        expectedLiveMode
    };

    const identity =
        prepareCheckoutIntentIdentity(input);

    const parameters =
        buildCheckoutSessionParameters({
            verified,
            billing,
            intentId: identity.intentId
        });

    // Shipping integration must be completed before
    // merchandise checkout is permitted.
    if (verified.catalog.requiresShipping) {
        throw new HttpError(
            503,
            "Shipping checkout temporarily unavailable"
        );
    }

    if (
        typeof stripe?.checkout?.sessions?.create !==
            "function"
    ) {
        throw new HttpError(
            503,
            "Checkout temporarily unavailable"
        );
    }

    const intent = await acquireCheckoutIntent({
        db,
        ...input
    });

    if (
        intent.intentId !== identity.intentId ||
        intent.fingerprint !== identity.fingerprint
    ) {
        throw new HttpError(
            409,
            "Checkout intent changed"
        );
    }

    const lock = await acquireCheckoutSessionLock({
        db,
        identity: intent
    });

    let session;

    try {
        session = await stripe.checkout.sessions.create(
            parameters,
            {
                idempotencyKey: lock.idempotencyKey
            }
        );
    } catch {
        // Do not release the lock after an uncertain
        // provider outcome. Recovery must reconcile it.
        throw new HttpError(
            503,
            "Checkout session requires reconciliation"
        );
    }

    const completed =
        await completeCheckoutSessionLock({
            db,
            lock,
            session
        });

    return Object.freeze({
        intentId: completed.intentId,
        stripeSessionId: completed.stripeSessionId,
        status: completed.status,
        url: session.url
    });
}

export async function createCheckoutSession(input) {
    requirePaymentAvailability("checkout");

    return executeCheckoutSessionCreation(input);
}