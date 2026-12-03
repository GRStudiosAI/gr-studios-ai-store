import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { HttpError } from "./auth.js";

import {
    preparePersistentPaymentIdentity
} from "./stripePersistentPaymentIdentity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

const categories = new Set([
    "Music",
    "Movies",
    "Pictures",
    "Digital",
    "Merch",
    "Storage"
]);

function conflict() {
    throw new HttpError(
        409,
        "Purchase persistence conflict"
    );
}

function digest(parts) {
    return createHash("sha256")
        .update(JSON.stringify(parts), "utf8")
        .digest("hex");
}

function validString(value, maximum) {
    return typeof value === "string" &&
        value.length > 0 &&
        value.length <= maximum &&
        value.trim() === value &&
        !/[\x00-\x1f\x7f]/.test(value);
}

export function preparePurchaseRecords({
    checkout,
    persistence,
    expectedLiveMode
} = {}) {
    if (
        !persistence ||
        persistence.persistenceCompleted !== true ||
        persistence.identityPrepared !== true ||
        persistence.fulfillmentAuthorized !== false ||
        ![
            "prepare_purchase_persistence",
            "reconcile_registered_payment"
        ].includes(persistence.action)
    ) {
        conflict();
    }

    const identity = preparePersistentPaymentIdentity({
        expectedLiveMode,
        settlement: {
            ...persistence,
            action: persistence.mode === "payment"
                ? "prepare_transactional_fulfillment"
                : "verify_persistent_payment_identity"
        }
    });

    for (const key of [
        "paymentIdentityId",
        "chargeIdentityId",
        "checkoutIdentityId",
        "invoiceIdentityId",
        "fingerprint"
    ]) {
        if (persistence[key] !== identity[key]) {
            conflict();
        }
    }

    if (
        !checkout ||
        checkout.version !== 1 ||
        checkout.status !== "session_created" ||
        checkout.intentId !== identity.intentId ||
        checkout.stripeSessionId !== identity.stripeSessionId ||
        checkout.expectedLiveMode !== identity.livemode ||
        checkout.mode !== identity.mode ||
        checkout.currency !== identity.currency ||
        checkout.subtotal !== identity.amountReceived ||
        checkout.sessionLockToken != null ||
        checkout.sessionLockAcquiredAt != null ||
        !validString(checkout.uid, 128) ||
        !Array.isArray(checkout.items) ||
        checkout.items.length < 1 ||
        checkout.items.length > 50 ||
        !Array.isArray(checkout.parameters?.line_items) ||
        checkout.parameters.line_items.length !==
            checkout.items.length
    ) {
        conflict();
    }

    const productIds = new Set();
    const priceIds = new Set();

    let subtotal = 0;
    let totalQuantity = 0;
    let recurringCount = 0;
    let oneTimeCount = 0;

    const intervals = new Set();

    const records = checkout.items.map(item => {
        if (
            !item ||
            !validString(item.itemId, 255) ||
            item.itemId.includes("/") ||
            !validString(item.name, 250) ||
            !categories.has(item.category) ||
            !validString(item.stripeProductId, 255) ||
            !/^prod_[A-Za-z0-9]+$/.test(item.stripeProductId) ||
            !validString(item.stripePriceId, 255) ||
            !/^price_[A-Za-z0-9]+$/.test(item.stripePriceId) ||
            item.currency !== "usd" ||
            !Number.isSafeInteger(item.quantity) ||
            item.quantity < 1 ||
            item.quantity > 99 ||
            !Number.isSafeInteger(item.unitAmount) ||
            item.unitAmount <= 0 ||
            typeof item.hasDownload !== "boolean" ||
            typeof item.requiresShipping !== "boolean" ||
            item.requiresShipping !== (item.category === "Merch") ||
            productIds.has(item.itemId) ||
            priceIds.has(item.stripePriceId)
        ) {
            conflict();
        }

        if (
            (item.hasDownload || item.category === "Storage") &&
            item.quantity !== 1
        ) {
            conflict();
        }

        if (
            item.category === "Storage" &&
            (
                !Number.isSafeInteger(item.storageCapacityGB) ||
                item.storageCapacityGB <= 0
            )
        ) {
            conflict();
        }

        if (item.billingType === "recurring") {
            recurringCount++;

            if (
                !["day", "week", "month", "year"]
                    .includes(item.billingInterval) ||
                !Number.isSafeInteger(item.billingIntervalCount) ||
                item.billingIntervalCount < 1
            ) {
                conflict();
            }

            intervals.add(
                `${item.billingInterval}:${item.billingIntervalCount}`
            );
        } else if (item.billingType === "one_time") {
            oneTimeCount++;

            if (
                item.billingInterval != null ||
                item.billingIntervalCount != null
            ) {
                conflict();
            }
        } else {
            conflict();
        }

        const matching = checkout.parameters.line_items.filter(
            line => line.price === item.stripePriceId &&
                line.quantity === item.quantity
        );

        if (matching.length !== 1) {
            conflict();
        }

        productIds.add(item.itemId);
        priceIds.add(item.stripePriceId);

        const amountMinor = item.unitAmount * item.quantity;

        subtotal += amountMinor;
        totalQuantity += item.quantity;

        if (
            !Number.isSafeInteger(amountMinor) ||
            !Number.isSafeInteger(subtotal) ||
            totalQuantity > 100
        ) {
            conflict();
        }

        const purchaseId = digest([
            "store-purchase-v1",
            identity.environment,
            identity.paymentIdentityId,
            item.itemId,
            item.stripePriceId
        ]);

        return Object.freeze({
            purchaseId,
            version: 1,
            userId: checkout.uid,
            transactionId: identity.stripePaymentIntentId,
            productId: item.itemId,
            productName: item.name,
            category: item.category,
            type: "product",
            planId: "",
            amount: amountMinor / 100,
            amountMinor,
            currency: "usd",
            quantity: item.quantity,
            unitAmountMinor: item.unitAmount,
            billingType: item.billingType,
            billingInterval: item.billingInterval ?? null,
            billingIntervalCount:
                item.billingIntervalCount ?? null,
            stripeProductId: item.stripeProductId,
            stripePriceId: item.stripePriceId,
            stripeSessionId: identity.stripeSessionId,
            stripePaymentIntentId:
                identity.stripePaymentIntentId,
            stripeChargeId: identity.stripeChargeId,
            stripeInvoiceId: identity.stripeInvoiceId,
            stripeSubscriptionId:
                identity.stripeSubscriptionId,
            paymentIdentityId: identity.paymentIdentityId,
            paymentFingerprint: identity.fingerprint,
            checkoutIntentId: identity.intentId,
            livemode: identity.livemode,
            hasDownload: item.hasDownload,
            storageCapacityGB:
                item.category === "Storage"
                    ? item.storageCapacityGB
                    : null,
            requiresShipping: item.requiresShipping,
            status: "completed",
            fulfillmentStatus: "pending"
        });
    });

    if (
        subtotal !== identity.amountReceived ||
        (recurringCount > 0
            ? "subscription"
            : "payment") !== identity.mode ||
        intervals.size > 1 ||
        (
            recurringCount > 0 &&
            (recurringCount > 20 || oneTimeCount > 20)
        ) ||
        checkout.requiresShipping !==
            records.some(record => record.requiresShipping)
    ) {
        conflict();
    }

    return Object.freeze({
        identity,
        records: Object.freeze(records)
    });
}

export async function executePurchasePersistence({
    db,
    persistence,
    expectedLiveMode
} = {}) {
    // Never mix synthetic/test purchases into customer history.
    if (expectedLiveMode !== true) {
        conflict();
    }

    if (
        !persistence ||
        !/^[a-f0-9]{64}$/.test(persistence.intentId ?? "")
    ) {
        conflict();
    }

    try {
        const checkoutReference = db
            .collection("store_checkout_intents")
            .doc(persistence.intentId);

        return await db.runTransaction(async transaction => {
            const checkoutSnapshot =
                await transaction.get(checkoutReference);

            if (!checkoutSnapshot.exists) {
                conflict();
            }

            const { identity, records } =
                preparePurchaseRecords({
                    checkout: checkoutSnapshot.data(),
                    persistence,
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

            for (const [kind, id] of keys) {
                const reference = db
                    .collection("store_payment_events")
                    .doc(`identity_v1_${kind}_${id}`);

                const snapshot =
                    await transaction.get(reference);

                const stored = snapshot.exists
                    ? snapshot.data()
                    : null;

                if (
                    !stored ||
                    stored.identityKind !== kind ||
                    stored.identityId !== id ||
                    stored.status !== "identity_registered"
                ) {
                    conflict();
                }

                for (const key of [
                    "version",
                    "environment",
                    "livemode",
                    "mode",
                    "intentId",
                    "stripeSessionId",
                    "stripePaymentIntentId",
                    "stripeChargeId",
                    "stripeInvoiceId",
                    "stripeSubscriptionId",
                    "currency",
                    "amountReceived",
                    "paymentIdentityId",
                    "chargeIdentityId",
                    "checkoutIdentityId",
                    "invoiceIdentityId",
                    "fingerprint"
                ]) {
                    if (stored[key] !== identity[key]) {
                        conflict();
                    }
                }
            }

            const purchases = db.collection("purchases");

            const entries = records.map(record => ({
                record,
                reference: purchases.doc(record.purchaseId)
            }));

            const snapshots = [];

            for (const entry of entries) {
                snapshots.push(
                    await transaction.get(entry.reference)
                );
            }

            const expectedPurchaseIds = new Set(
                records.map(record => record.purchaseId)
            );

            const historicalPurchaseQueries = [
                ["transactionId", identity.stripePaymentIntentId],
                ["transactionId", identity.stripeChargeId],
                ["transactionId", identity.stripeSessionId],
                ["transactionId", identity.stripeInvoiceId],
                ["stripePaymentIntentId", identity.stripePaymentIntentId],
                ["stripeChargeId", identity.stripeChargeId],
                ["stripeSessionId", identity.stripeSessionId],
                ["stripeInvoiceId", identity.stripeInvoiceId]
            ];

            for (const [field, value] of historicalPurchaseQueries) {
                if (typeof value !== "string" || !value) {
                    continue;
                }

                const historicalSnapshot = await transaction.get(
                    purchases.where(field, "==", value)
                );

                if (!Array.isArray(historicalSnapshot.docs)) {
                    conflict();
                }

                for (const document of historicalSnapshot.docs) {
                    if (!expectedPurchaseIds.has(document.id)) {
                        throw new HttpError(
                            409,
                            "Historical purchase requires manual reconciliation"
                        );
                    }
                }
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
                for (let i = 0; i < entries.length; i++) {
                    const stored = snapshots[i].data();

                    for (const [key, value] of Object.entries(
                        entries[i].record
                    )) {
                        if (stored?.[key] !== value) {
                            conflict();
                        }
                    }
                }
            } else {
                for (const entry of entries) {
                    transaction.create(entry.reference, {
                        ...entry.record,
                        createdAt: FieldValue.serverTimestamp()
                    });
                }
            }

            return Object.freeze({
                paymentIdentityId: identity.paymentIdentityId,
                purchaseIds: Object.freeze(
                    records.map(record => record.purchaseId)
                ),
                purchaseCount: records.length,
                amountMinor: identity.amountReceived,
                purchasePersistenceCompleted: true,
                purchasesCreated: existingCount === 0,
                duplicatePurchase: existingCount !== 0,
                fulfillmentAuthorized: false
            });
        });
    } catch (error) {
        if (error instanceof HttpError) {
            throw error;
        }

        throw new HttpError(
            503,
            "Purchase persistence temporarily unavailable"
        );
    }
}

export async function persistPurchases(input = {}) {
    requirePaymentAvailability("webhookProcessing");

    return executePurchasePersistence(input);
}