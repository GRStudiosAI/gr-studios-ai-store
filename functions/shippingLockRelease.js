import { FieldValue } from "firebase-admin/firestore";

import { HttpError } from "./auth.js";

import {
    validateCustomerIdentity,
    validateStripeCustomerId
} from "./paymentSecurity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    validateShippingRevision,
    requireShippingLockOwnership
} from "./shippingConcurrency.js";

export async function releaseShippingSynchronizationLock(input) {
    requirePaymentAvailability("shipping");

    return executeShippingLockRelease(input);
}

export async function executeShippingLockRelease({
    db,
    customer,
    expectedRevision,
    operationId,
    stripeCustomerId,
    status,
    recoveryId
}) {
    const uid = validateCustomerIdentity(
        customer,
        customer?.uid
    );

    validateShippingRevision(expectedRevision);

    if (
        typeof operationId !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(operationId)
    ) {
        throw new HttpError(
            400,
            "Invalid shipping operation identifier"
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

        requireShippingLockOwnership({
            profile,
            operationId,
            expectedRevision
        });

        const lock = profile.shippingSyncLock;

        if (Object.hasOwn(lock, "recoveryClaim")) {
            const claim = lock.recoveryClaim;

            if (
                !claim ||
                typeof claim !== "object" ||
                Array.isArray(claim) ||
                typeof recoveryId !== "string" ||
                !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(recoveryId) ||
                claim.recoveryId !== recoveryId
            ) {
                throw new HttpError(
                    409,
                    "Shipping recovery ownership changed"
                );
            }

            if (lock.stripeCustomerId !== billingId) {
                throw new HttpError(
                    409,
                    "Recovery billing profile has changed"
                );
            }

            if (status !== "synced") {
                throw new HttpError(
                    409,
                    "Unresolved recovery must preserve lock"
                );
            }
        } else if (recoveryId !== undefined) {
            throw new HttpError(
                409,
                "Shipping recovery claim unavailable"
            );
        }

        if (profile.stripeCustomerId !== billingId) {
            throw new HttpError(
                409,
                "Billing profile has changed"
            );
        }

        if (
            profile.shippingSyncStatus !== "pending" &&
            profile.shippingSyncStatus !== "failed" &&
            profile.shippingSyncStatus !== "synced"
        ) {
            throw new HttpError(
                409,
                "Shipping synchronization unavailable"
            );
        }

        const finalStatus =
            profile.shippingSyncStatus === "synced"
                ? "synced"
                : status;

        transaction.update(reference, {
            shippingSyncStatus: finalStatus,
            shippingSyncLock: null,
            updatedAt: FieldValue.serverTimestamp()
        });

        return Object.freeze({
            shippingRevision: expectedRevision,
            synchronization: finalStatus,
            released: true
        });
    });
}
