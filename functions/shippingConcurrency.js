import { randomUUID } from "node:crypto";
import { HttpError } from "./auth.js";

export function validateShippingRevision(revision) {
    if (
        !Number.isSafeInteger(revision) ||
        revision < 1
    ) {
        throw new HttpError(
            400,
            "Invalid shipping revision"
        );
    }

    return revision;
}

export function validateShippingLock(lock) {
    if (
        !lock ||
        typeof lock !== "object" ||
        Array.isArray(lock) ||
        typeof lock.operationId !== "string" ||
        !/^[a-f0-9-]{36}$/i.test(lock.operationId) ||
        !Number.isSafeInteger(lock.revision) ||
        lock.revision < 1
    ) {
        throw new HttpError(
            409,
            "Shipping synchronization lock unavailable"
        );
    }

    return lock;
}

export function requireShippingUnlocked(profile) {
    if (!profile || typeof profile !== "object") {
        throw new HttpError(
            409,
            "Shipping profile unavailable"
        );
    }

    if (
        profile.shippingSyncLock !== undefined &&
        profile.shippingSyncLock !== null
    ) {
        throw new HttpError(
            409,
            "Shipping synchronization already in progress"
        );
    }
}

export function createShippingLock({
    profile,
    expectedRevision
}) {
    validateShippingRevision(expectedRevision);

    requireShippingUnlocked(profile);

    if (profile.shippingRevision !== expectedRevision) {
        throw new HttpError(
            409,
            "Shipping addresses have changed"
        );
    }

    if (
        profile.shippingSyncStatus !== "pending" &&
        profile.shippingSyncStatus !== "failed"
    ) {
        throw new HttpError(
            409,
            "Shipping synchronization unavailable"
        );
    }

    return Object.freeze({
        operationId: randomUUID(),
        revision: expectedRevision
    });
}

export function requireShippingLockOwnership({
    profile,
    operationId,
    expectedRevision
}) {
    validateShippingRevision(expectedRevision);

    if (!profile || typeof profile !== "object") {
        throw new HttpError(
            409,
            "Shipping profile unavailable"
        );
    }

    const lock = validateShippingLock(
        profile.shippingSyncLock
    );

    if (
        lock.operationId !== operationId ||
        lock.revision !== expectedRevision ||
        profile.shippingRevision !== expectedRevision
    ) {
        throw new HttpError(
            409,
            "Shipping synchronization ownership changed"
        );
    }

    return true;
}