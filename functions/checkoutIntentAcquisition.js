import { FieldValue } from "firebase-admin/firestore";
import { HttpError } from "./auth.js";

import {
    prepareCheckoutIntentIdentity
} from "./checkoutIntentIdentity.js";

import {
    buildCheckoutSessionParameters
} from "./checkoutSessionParameters.js";

function conflict() {
    throw new HttpError(
        409,
        "Checkout request conflicts with an existing intent"
    );
}

function unavailable() {
    throw new HttpError(
        503,
        "Checkout intent temporarily unavailable"
    );
}

export async function acquireCheckoutIntent({
    db,
    verified,
    billing,
    requestId,
    expectedLiveMode
}) {
    const identity = prepareCheckoutIntentIdentity({
        verified,
        billing,
        requestId,
        expectedLiveMode
    });

    const parameters = buildCheckoutSessionParameters({
        verified,
        billing,
        intentId: identity.intentId
    });

    const catalog = verified.catalog;

    const items = catalog.items.map(item => ({
        itemId: item.itemId,
        name: item.name,
        category: item.category,
        quantity: item.quantity,
        unitAmount: item.unitAmount,
        currency: item.currency,
        billingType: item.billingType,
        billingInterval: item.billingInterval ?? null,
        billingIntervalCount:
            item.billingIntervalCount ?? null,
        stripeProductId: item.stripeProductId,
        stripePriceId: item.stripePriceId,
        hasDownload: item.hasDownload === true,
        storageCapacityGB:
            item.storageCapacityGB ?? null,
        requiresShipping:
            item.requiresShipping === true
    }));

    const record = {
        ...identity,
        status: "prepared",
        mode: catalog.mode,
        currency: catalog.currency,
        subtotal: catalog.subtotal,
        requiresShipping: catalog.requiresShipping,
        items,
        parameters,
        stripeSessionId: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
    };

    try {
        const reference = db
            .collection("store_checkout_intents")
            .doc(identity.intentId);

        return await db.runTransaction(
            async transaction => {
                const snapshot = await transaction.get(
                    reference
                );

                if (snapshot.exists) {
                    const existing = snapshot.data();

                    if (
                        !existing ||
                        existing.version !== identity.version ||
                        existing.intentId !== identity.intentId ||
                        existing.uid !== identity.uid ||
                        existing.stripeCustomerId !==
                            identity.stripeCustomerId ||
                        existing.expectedLiveMode !==
                            identity.expectedLiveMode ||
                        existing.fingerprint !==
                            identity.fingerprint ||
                        existing.idempotencyKey !==
                            identity.idempotencyKey
                    ) {
                        conflict();
                    }

                    if (
                        existing.status !== "prepared" ||
                        existing.stripeSessionId !== null
                    ) {
                        conflict();
                    }

                    return Object.freeze({
                        ...identity,
                        status: "prepared",
                        created: false
                    });
                }

                transaction.create(
                    reference,
                    record
                );

                return Object.freeze({
                    ...identity,
                    status: "prepared",
                    created: true
                });
            }
        );
    } catch (error) {
        if (error instanceof HttpError) {
            throw error;
        }

        unavailable();
    }
}