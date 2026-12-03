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
    requireShippingUnlocked,
    createShippingLock
} from "./shippingConcurrency.js";

import {
    prepareShippingSynchronization
} from "./shippingSync.js";

export async function acquireShippingSynchronizationLock(input) {
    requirePaymentAvailability("shipping");

    return executeShippingLockAcquisition(input);
}

export async function executeShippingLockAcquisition({
    db,
    customer,
    expectedRevision
}) {
    const uid = validateCustomerIdentity(
        customer,
        customer?.uid
    );

    validateShippingRevision(expectedRevision);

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

        requireShippingUnlocked(profile);

        const prepared = prepareShippingSynchronization({
            customer,
            profile,
            expectedRevision
        });

        if (!prepared.required) {
            return Object.freeze({
                required: false,
                revision: expectedRevision
            });
        }

        const stripeCustomerId = validateStripeCustomerId(
            profile.stripeCustomerId
        );

        const lock = createShippingLock({
            profile,
            expectedRevision
        });

        transaction.update(reference, {
            shippingSyncLock: {
                operationId: lock.operationId,
                revision: lock.revision,
                stripeCustomerId,
                idempotencyKey: prepared.idempotencyKey,
                createdAt: FieldValue.serverTimestamp()
            },
            updatedAt: FieldValue.serverTimestamp()
        });

        return Object.freeze({
            required: true,
            revision: expectedRevision,
            operationId: lock.operationId,
            stripeCustomerId,
            shipping: prepared.shipping,
            idempotencyKey: prepared.idempotencyKey
        });
    });
}
