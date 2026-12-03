import { HttpError } from "./auth.js";

import {
    validateCustomerIdentity,
    validateStripeCustomerId
} from "./paymentSecurity.js";

import {
    validateShippingRevision,
    requireShippingLockOwnership
} from "./shippingConcurrency.js";

import {
    prepareShippingSynchronization
} from "./shippingSync.js";

export const MAX_RECOVERY_AGE_MS =
    12 * 60 * 60 * 1000;

export function validateShippingRecovery({
    customer,
    profile,
    expectedRevision,
    operationId,
    now = Date.now()
}) {
    const uid = validateCustomerIdentity(
        customer,
        customer?.uid
    );

    validateShippingRevision(expectedRevision);

    if (!profile || profile.uid !== uid) {
        throw new HttpError(
            403,
            "Customer profile ownership verification failed"
        );
    }

    if (
        typeof operationId !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(operationId)
    ) {
        throw new HttpError(
            400,
            "Invalid shipping operation identifier"
        );
    }

    requireShippingLockOwnership({
        profile,
        operationId,
        expectedRevision
    });

    const lock = profile.shippingSyncLock;

    const billingId = validateStripeCustomerId(
        lock.stripeCustomerId
    );

    if (profile.stripeCustomerId !== billingId) {
        throw new HttpError(
            409,
            "Billing profile has changed"
        );
    }

    if (
        typeof lock.idempotencyKey !== "string" ||
        !/^store-shipping-[a-f0-9]{64}$/.test(
            lock.idempotencyKey
        )
    ) {
        throw new HttpError(
            409,
            "Recovery key unavailable"
        );
    }

    let createdAt;

    try {
        createdAt = lock.createdAt.toMillis();
    } catch {
        throw new HttpError(
            409,
            "Recovery timestamp unavailable"
        );
    }

    if (
        !Number.isSafeInteger(now) ||
        !Number.isSafeInteger(createdAt) ||
        createdAt <= 0 ||
        createdAt > now ||
        now - createdAt >= MAX_RECOVERY_AGE_MS
    ) {
        throw new HttpError(
            409,
            "Recovery requires manual reconciliation"
        );
    }

    const prepared = prepareShippingSynchronization({
        customer,
        profile,
        expectedRevision
    });

    if (
        prepared.required !== true ||
        prepared.idempotencyKey !== lock.idempotencyKey
    ) {
        throw new HttpError(
            409,
            "Shipping recovery state has changed"
        );
    }

    return Object.freeze({
        uid,
        operationId,
        shippingRevision: expectedRevision,
        stripeCustomerId: billingId,
        idempotencyKey: lock.idempotencyKey,
        createdAt
    });
}