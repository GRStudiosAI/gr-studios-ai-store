import { requireShippingUnlocked } from "./shippingConcurrency.js";
import { FieldValue } from "firebase-admin/firestore";
import { HttpError } from "./auth.js";
import { validateShippingRequest } from "./shippingValidation.js";
import { requirePaymentAvailability } from "./paymentMaintenance.js";

export async function persistShippingAddresses({
    db,
    customer,
    body,
    expectedRevision
}) {
    const validated = validateShippingRequest(customer, body);

    requirePaymentAvailability("shipping");

    return executeShippingTransaction({
        db,
        customer,
        body,
        expectedRevision
    });
}

export async function executeShippingTransaction({
    db,
    customer,
    body,
    expectedRevision
}) {
    const validated = validateShippingRequest(customer, body);

    if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0
    ) {
        throw new HttpError(
            400,
            "Invalid shipping revision"
        );
    }

    const {
        uid,
        shippingAddresses,
        primaryAddress
    } = validated;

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

        const revision = profile.shippingRevision ?? 0;

        if (
            !Number.isSafeInteger(revision) ||
            revision < 0 ||
            revision >= Number.MAX_SAFE_INTEGER
        ) {
            throw new HttpError(
                409,
                "Shipping revision unavailable"
            );
        }

        if (revision !== expectedRevision) {
            throw new HttpError(
                409,
                "Shipping addresses have changed"
            );
        }

        const nextRevision = revision + 1;

        const synchronization = profile.stripeCustomerId
            ? "pending"
            : "not_required";

        transaction.update(reference, {
            shippingAddresses,
            primaryShippingAddress: primaryAddress ?? null,
            shippingRevision: nextRevision,
            shippingSyncStatus: synchronization,
            updatedAt: FieldValue.serverTimestamp()
        });

        return {
            shippingAddresses,
            primaryAddress: primaryAddress ?? null,
            shippingRevision: nextRevision,
            synchronization
        };
    });
}
