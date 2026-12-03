import { HttpError } from "./auth.js";

import {
    prepareCheckoutIntentIdentity
} from "./checkoutIntentIdentity.js";

import {
    buildCheckoutSessionParameters
} from "./checkoutSessionParameters.js";

import {
    isDeepStrictEqual
} from "node:util";

export const CHECKOUT_RECOVERY_POLICY = Object.freeze({
    automaticReplay: false,
    automaticLockExpiration: false,
    automaticLockRelease: false,
    automaticSessionRecreation: false,
    manualReconciliationRequired: true
});

export const MAX_CHECKOUT_RECOVERY_AGE_MS =
    12 * 60 * 60 * 1000;

function conflict() {
    throw new HttpError(
        409,
        "Checkout recovery requires reconciliation"
    );
}

function timestampMillis(value) {
    let milliseconds;

    try {
        milliseconds = value.toMillis();
    } catch {
        conflict();
    }

    if (
        !Number.isSafeInteger(milliseconds) ||
        milliseconds <= 0
    ) {
        conflict();
    }

    return milliseconds;
}

function validToken(value) {
    return (
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
    );
}

export function requireAutomaticCheckoutRecovery() {
    throw new HttpError(
        503,
        "Automatic checkout recovery is disabled"
    );
}

export function validateCheckoutRecovery({
    record,
    verified,
    billing,
    requestId,
    expectedLiveMode,
    now = Date.now()
} = {}) {
    const identity = prepareCheckoutIntentIdentity({
        verified,
        billing,
        requestId,
        expectedLiveMode
    });

    if (!record || typeof record !== "object") {
        conflict();
    }

    if (record.uid !== identity.uid) {
        throw new HttpError(
            403,
            "Checkout ownership verification failed"
        );
    }

    for (const [key, value] of Object.entries(identity)) {
        if (record[key] !== value) {
            conflict();
        }
    }

    const parameters = buildCheckoutSessionParameters({
        verified,
        billing,
        intentId: identity.intentId
    });

    if (
        !isDeepStrictEqual(
            record.parameters,
            parameters
        )
    ) {
        conflict();
    }

    const catalog = verified.catalog;

    const expectedItems = catalog.items.map(item => ({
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

    if (
        record.mode !== catalog.mode ||
        record.currency !== catalog.currency ||
        record.subtotal !== catalog.subtotal ||
        record.requiresShipping !==
            catalog.requiresShipping ||
        !isDeepStrictEqual(
            record.items,
            expectedItems
        )
    ) {
        conflict();
    }

    if (
        !Number.isSafeInteger(now) ||
        now <= 0
    ) {
        conflict();
    }

    const createdAt = timestampMillis(
        record.createdAt
    );

    const updatedAt = timestampMillis(
        record.updatedAt
    );

    if (
        createdAt > updatedAt ||
        updatedAt > now
    ) {
        conflict();
    }

    if (record.status === "creating") {
        if (
            record.stripeSessionId !== null ||
            record.sessionCompletionToken != null ||
            !validToken(record.sessionLockToken)
        ) {
            conflict();
        }

        const lockedAt = timestampMillis(
            record.sessionLockAcquiredAt
        );

        if (
            lockedAt < createdAt ||
            lockedAt > updatedAt ||
            now - lockedAt >=
                MAX_CHECKOUT_RECOVERY_AGE_MS
        ) {
            conflict();
        }

        return Object.freeze({
            intentId: identity.intentId,
            status: "creating",
            recoveryAction: "reconcile_only",
            automaticReplayAllowed: false,
            sessionRecreationAllowed: false
        });
    }

    if (record.status === "session_created") {
        const prefix = expectedLiveMode
            ? "cs_live_"
            : "cs_test_";

        if (
            typeof record.stripeSessionId !== "string" ||
            record.stripeSessionId.length > 255 ||
            !record.stripeSessionId.startsWith(prefix) ||
            !/^cs_(live|test)_[A-Za-z0-9]+$/.test(
                record.stripeSessionId
            ) ||
            record.sessionLockToken != null ||
            record.sessionLockAcquiredAt != null ||
            !validToken(record.sessionCompletionToken) ||
            !Number.isSafeInteger(
                record.stripeSessionExpiresAt
            ) ||
            record.stripeSessionExpiresAt <= 0
        ) {
            conflict();
        }

        const sessionCreatedAt = timestampMillis(
            record.sessionCreatedAt
        );

        if (
            sessionCreatedAt < createdAt ||
            sessionCreatedAt > updatedAt
        ) {
            conflict();
        }

        return Object.freeze({
            intentId: identity.intentId,
            status: "session_created",
            stripeSessionId: record.stripeSessionId,
            recoveryAction: "retrieve_existing",
            automaticReplayAllowed: false,
            sessionRecreationAllowed: false
        });
    }

    conflict();
}