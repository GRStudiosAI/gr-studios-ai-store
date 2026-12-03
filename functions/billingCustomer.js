import { HttpError } from "./auth.js";

import {
    validateCustomerIdentity,
    validateStripeCustomerId,
    verifyStripeCustomerOwnership
} from "./paymentSecurity.js";

export async function getOwnedBillingCustomer({
    db,
    stripe,
    customer,
    requestedUid,
    expectedLiveMode
}) {
    const uid = validateCustomerIdentity(
        customer,
        requestedUid
    );

    if (typeof expectedLiveMode !== "boolean") {
        throw new HttpError(
            503,
            "Payment environment unavailable"
        );
    }

    const snapshot = await db
        .collection("users")
        .doc(uid)
        .get();

    if (!snapshot.exists) {
        throw new HttpError(
            404,
            "Customer profile unavailable"
        );
    }

    const profile = snapshot.data();

    if (!profile || profile.uid !== uid) {
        throw new HttpError(
            403,
            "Customer profile ownership verification failed"
        );
    }

    if (!profile.stripeCustomerId) {
        throw new HttpError(
            409,
            "Billing profile unavailable"
        );
    }

    const stripeCustomerId = validateStripeCustomerId(
        profile.stripeCustomerId
    );

    let billingCustomer;

    try {
        billingCustomer = await stripe.customers.retrieve(
            stripeCustomerId
        );
    } catch {
        throw new HttpError(
            503,
            "Billing profile temporarily unavailable"
        );
    }

    verifyStripeCustomerOwnership(
        billingCustomer,
        stripeCustomerId,
        uid,
        expectedLiveMode
    );

    return Object.freeze({
        uid,
        stripeCustomerId
    });
}
