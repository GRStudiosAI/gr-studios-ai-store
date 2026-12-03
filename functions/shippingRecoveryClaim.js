import {
    requireAutomaticShippingRecovery
} from "./shippingRecoveryPolicy.js";

import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { HttpError } from "./auth.js";

import {
    validateCustomerIdentity
} from "./paymentSecurity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    validateShippingRecovery
} from "./shippingRecoveryValidation.js";

export async function claimShippingRecovery(input) {
    requirePaymentAvailability("shipping");
    requireAutomaticShippingRecovery();

    return executeShippingRecoveryClaim(input);
}

export async function executeShippingRecoveryClaim({
    db,
    customer,
    expectedRevision,
    operationId
}) {
    const uid = validateCustomerIdentity(
        customer,
        customer?.uid
    );

    const reference = db.collection("users").doc(uid);

    const recoveryId = randomUUID();

    return db.runTransaction(async transaction => {
        const snapshot = await transaction.get(reference);

        if (!snapshot.exists) {
            throw new HttpError(
                404,
                "Customer profile unavailable"
            );
        }

        const profile = snapshot.data();

        const recovery = validateShippingRecovery({
            customer,
            profile,
            expectedRevision,
            operationId
        });

        const lock = profile.shippingSyncLock;

        if (Object.hasOwn(lock, "recoveryClaim")) {
            throw new HttpError(
                409,
                "Shipping recovery already claimed"
            );
        }

        transaction.update(reference, {
            "shippingSyncLock.recoveryClaim": {
                recoveryId,
                claimedAt: FieldValue.serverTimestamp()
            },
            updatedAt: FieldValue.serverTimestamp()
        });

        return Object.freeze({
            uid,
            recoveryId,
            operationId: recovery.operationId,
            shippingRevision: recovery.shippingRevision,
            stripeCustomerId: recovery.stripeCustomerId,
            idempotencyKey: recovery.idempotencyKey
        });
    });
}