import { HttpError } from "./auth.js";

import {
    executePurchasePersistence
} from "./stripePurchasePersistence.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    executeOneTimePaymentSettlement
} from "./stripePaymentSettlement.js";

import {
    executeRecurringPaymentRetrieval
} from "./stripeRecurringPaymentRetrieval.js";

import {
    executePaymentIdentityAcquisition
} from "./stripePaymentIdentityAcquisition.js";

export async function executeSignedPaymentPersistence(
    input = {}
) {
    let settlement =
        await executeOneTimePaymentSettlement(input);

    if (
        settlement.action ===
        "verify_recurring_invoice_settlement"
    ) {
        settlement =
            await executeRecurringPaymentRetrieval(input);
    }

    if (
        settlement.paymentVerified !== true ||
        settlement.settlementVerified !== true
    ) {
        return Object.freeze({
            ...settlement,
            persistenceCompleted: false,
            identityCreated: false,
            duplicatePayment: false,
            fulfillmentAuthorized: false
        });
    }

    const expectedAction =
        settlement.mode === "payment"
            ? "prepare_transactional_fulfillment"
            : settlement.mode === "subscription"
                ? "verify_persistent_payment_identity"
                : null;

    if (
        expectedAction === null ||
        settlement.action !== expectedAction ||
        settlement.ownershipVerified !== true ||
        settlement.lineItemsVerified !== true ||
        settlement.fulfillmentAuthorized !== false ||
        settlement.livemode !== input.expectedLiveMode
    ) {
        throw new HttpError(
            409,
            "Verified payment persistence conflict"
        );
    }

    const identity =
        await executePaymentIdentityAcquisition({
            db: input.db,
            settlement,
            expectedLiveMode: input.expectedLiveMode
        });

    const persistence = Object.freeze({
        ...settlement,
        ...identity,
        action: identity.duplicatePayment
            ? "reconcile_registered_payment"
            : "prepare_purchase_persistence",
        fulfillmentAuthorized: false
    });

    // Test-mode identities must never create customer purchases.
    if (input.expectedLiveMode !== true) {
        return Object.freeze({
            ...persistence,
            purchasePersistenceCompleted: false,
            purchasesCreated: false,
            duplicatePurchase: false,
            purchaseCount: 0,
            purchaseIds: Object.freeze([]),
            fulfillmentAuthorized: false
        });
    }

    // Both initial and repeated deliveries must reconcile purchases.
    const purchases = await executePurchasePersistence({
        db: input.db,
        persistence,
        expectedLiveMode: input.expectedLiveMode
    });

    return Object.freeze({
        ...persistence,
        ...purchases,
        action: purchases.duplicatePurchase
            ? "purchase_already_persisted"
            : "purchase_persisted",
        fulfillmentAuthorized: false
    });
}

export async function persistSignedStripePayment(
    input = {}
) {
    requirePaymentAvailability("webhookProcessing");

    return executeSignedPaymentPersistence(input);
}