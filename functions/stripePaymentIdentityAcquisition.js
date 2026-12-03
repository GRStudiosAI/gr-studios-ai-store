import { FieldValue } from "firebase-admin/firestore";
import { HttpError } from "./auth.js";

import {
    preparePersistentPaymentIdentity
} from "./stripePersistentPaymentIdentity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

function conflict() {
    throw new HttpError(
        409,
        "Persistent payment identity conflict"
    );
}

export async function executePaymentIdentityAcquisition({
    db,
    settlement,
    expectedLiveMode
} = {}) {
    const identity = preparePersistentPaymentIdentity({
        settlement,
        expectedLiveMode
    });

    const keys = [
        ["payment", identity.paymentIdentityId],
        ["charge", identity.chargeIdentityId],
        ["checkout", identity.checkoutIdentityId]
    ];

    if (identity.invoiceIdentityId !== null) {
        keys.push([
            "invoice",
            identity.invoiceIdentityId
        ]);
    }

    const record = Object.freeze({
        version: identity.version,
        environment: identity.environment,
        livemode: identity.livemode,
        mode: identity.mode,
        intentId: identity.intentId,
        stripeSessionId: identity.stripeSessionId,
        stripePaymentIntentId:
            identity.stripePaymentIntentId,
        stripeChargeId: identity.stripeChargeId,
        stripeInvoiceId: identity.stripeInvoiceId,
        stripeSubscriptionId:
            identity.stripeSubscriptionId,
        currency: identity.currency,
        amountReceived: identity.amountReceived,
        paymentIdentityId: identity.paymentIdentityId,
        chargeIdentityId: identity.chargeIdentityId,
        checkoutIdentityId: identity.checkoutIdentityId,
        invoiceIdentityId: identity.invoiceIdentityId,
        fingerprint: identity.fingerprint,
        status: "identity_registered"
    });

    try {
        const collection =
            db.collection("store_payment_events");

        const entries = keys.map(([kind, id]) => ({
            kind,
            id,
            reference: collection.doc(
                `identity_v1_${kind}_${id}`
            )
        }));

        const checkoutReference = db
            .collection("store_checkout_intents")
            .doc(identity.intentId);

        return await db.runTransaction(
            async transaction => {
                const checkoutSnapshot =
                    await transaction.get(checkoutReference);

                if (!checkoutSnapshot.exists) {
                    conflict();
                }

                const checkout = checkoutSnapshot.data();

                if (
                    !checkout ||
                    checkout.version !== 1 ||
                    checkout.status !== "session_created" ||
                    checkout.intentId !== identity.intentId ||
                    checkout.stripeSessionId !==
                        identity.stripeSessionId ||
                    checkout.expectedLiveMode !==
                        identity.livemode ||
                    checkout.mode !== identity.mode ||
                    checkout.currency !== identity.currency ||
                    checkout.subtotal !== identity.amountReceived ||
                    checkout.sessionLockToken != null ||
                    checkout.sessionLockAcquiredAt != null
                ) {
                    conflict();
                }

                const snapshots = [];

                for (const entry of entries) {
                    snapshots.push(
                        await transaction.get(entry.reference)
                    );
                }

                const existingCount = snapshots.filter(
                    snapshot => snapshot.exists
                ).length;

                if (
                    existingCount !== 0 &&
                    existingCount !== entries.length
                ) {
                    conflict();
                }

                if (existingCount === entries.length) {
                    for (
                        let index = 0;
                        index < entries.length;
                        index++
                    ) {
                        const existing =
                            snapshots[index].data();

                        const entry = entries[index];

                        if (
                            !existing ||
                            existing.identityKind !==
                                entry.kind ||
                            existing.identityId !==
                                entry.id
                        ) {
                            conflict();
                        }

                        for (
                            const [key, value]
                            of Object.entries(record)
                        ) {
                            if (existing[key] !== value) {
                                conflict();
                            }
                        }
                    }

                    return Object.freeze({
                        ...identity,
                        persistenceCompleted: true,
                        identityCreated: false,
                        duplicatePayment: true,
                        fulfillmentAuthorized: false
                    });
                }

                for (const entry of entries) {
                    transaction.create(entry.reference, {
                        ...record,
                        identityKind: entry.kind,
                        identityId: entry.id,
                        createdAt:
                            FieldValue.serverTimestamp()
                    });
                }

                return Object.freeze({
                    ...identity,
                    persistenceCompleted: true,
                    identityCreated: true,
                    duplicatePayment: false,
                    fulfillmentAuthorized: false
                });
            }
        );
    } catch (error) {
        if (error instanceof HttpError) {
            throw error;
        }

        throw new HttpError(
            503,
            "Payment identity persistence temporarily unavailable"
        );
    }
}

export async function acquirePaymentIdentity(input) {
    requirePaymentAvailability("webhookProcessing");

    return executePaymentIdentityAcquisition(input);
}