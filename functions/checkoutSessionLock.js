import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { HttpError } from "./auth.js";

function conflict() {
    throw new HttpError(
        409,
        "Checkout intent is unavailable for session creation"
    );
}

function validateIdentity(identity) {
    if (
        !identity ||
        identity.version !== 1 ||
        typeof identity.intentId !== "string" ||
        !/^[a-f0-9]{64}$/.test(identity.intentId) ||
        typeof identity.fingerprint !== "string" ||
        !/^[a-f0-9]{64}$/.test(identity.fingerprint) ||
        typeof identity.uid !== "string" ||
        !identity.uid.trim() ||
        identity.uid.length > 128 ||
        /[\u0000-\u001f\u007f]/.test(identity.uid) ||
        typeof identity.stripeCustomerId !== "string" ||
        !/^cus_[A-Za-z0-9]+$/.test(
            identity.stripeCustomerId
        ) ||
        typeof identity.expectedLiveMode !== "boolean" ||
        identity.idempotencyKey !==
            `store-checkout-v1-${identity.intentId}`
    ) {
        conflict();
    }
}

export async function acquireCheckoutSessionLock({
    db,
    identity
} = {}) {
    validateIdentity(identity);

    const expected = Object.freeze({
        version: identity.version,
        intentId: identity.intentId,
        fingerprint: identity.fingerprint,
        uid: identity.uid,
        stripeCustomerId: identity.stripeCustomerId,
        expectedLiveMode: identity.expectedLiveMode,
        idempotencyKey: identity.idempotencyKey
    });

    const lockToken = randomUUID();

    try {
        const reference = db
            .collection("store_checkout_intents")
            .doc(expected.intentId);

        return await db.runTransaction(
            async transaction => {
                const snapshot = await transaction.get(
                    reference
                );

                if (!snapshot.exists) {
                    conflict();
                }

                const record = snapshot.data();

                if (!record) {
                    conflict();
                }

                for (const [key, value] of Object.entries(
                    expected
                )) {
                    if (record[key] !== value) {
                        conflict();
                    }
                }

                if (
                    record.status !== "prepared" ||
                    record.stripeSessionId !== null ||
                    record.sessionLockToken != null ||
                    record.sessionLockAcquiredAt != null
                ) {
                    conflict();
                }

                transaction.update(reference, {
                    status: "creating",
                    sessionLockToken: lockToken,
                    sessionLockAcquiredAt:
                        FieldValue.serverTimestamp(),
                    updatedAt:
                        FieldValue.serverTimestamp()
                });

                return Object.freeze({
                    ...expected,
                    status: "creating",
                    lockToken
                });
            }
        );
    } catch (error) {
        if (error instanceof HttpError) {
            throw error;
        }

        throw new HttpError(
            503,
            "Checkout session lock temporarily unavailable"
        );
    }
}