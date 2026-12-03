import { FieldValue } from "firebase-admin/firestore";
import { HttpError } from "./auth.js";

import {
    validateCustomerIdentity,
    validateStripeCustomerId
} from "./paymentSecurity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

export async function persistShippingSyncStatus(input) {
    requirePaymentAvailability("shipping");

    return executeShippingSyncStatusTransaction(input);
}

export async function executeShippingSyncStatusTransaction({
    db,
    customer,
    expectedRevision,
    stripeCustomerId,
    status
}) {
    const uid = validateCustomerIdentity(
        customer,
        customer?.uid
    );

    if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 1
    ) {
        throw new HttpError(
            400,
            "Invalid shipping revision"
        );
    }

    if (status !== "synced" && status !== "failed") {
        throw new HttpError(
            400,
            "Invalid synchronization status"
        );
    }

    const billingId = validateStripeCustomerId(
        stripeCustomerId
    );

    const reference = db.collection("users").doc(uid);

    return db.runTransaction(async transaction => {
        const snapshot = await transaction.get(reference);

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

        if (
            profile.shippingRevision !== expectedRevision ||
            profile.stripeCustomerId !== billingId
        ) {
            throw new HttpError(
                409,
                "Shipping or billing profile has changed"
            );
        }

        if (profile.shippingSyncStatus === "synced") {
            return Object.freeze({
                shippingRevision: expectedRevision,
                synchronization: "synced",
                changed: false
            });
        }

        if (
            profile.shippingSyncStatus !== "pending" &&
            profile.shippingSyncStatus !== "failed"
        ) {
            throw new HttpError(
                409,
                "Shipping synchronization unavailable"
            );
        }

        if (profile.shippingSyncStatus === status) {
            return Object.freeze({
                shippingRevision: expectedRevision,
                synchronization: status,
                changed: false
            });
        }

        transaction.update(reference, {
            shippingSyncStatus: status,
            updatedAt: FieldValue.serverTimestamp()
        });

        return Object.freeze({
            shippingRevision: expectedRevision,
            synchronization: status,
            changed: true
        });
    });
}
