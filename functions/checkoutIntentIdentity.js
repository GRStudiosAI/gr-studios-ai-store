import { createHash } from "node:crypto";

import { HttpError } from "./auth.js";

import {
    buildCheckoutSessionParameters
} from "./checkoutSessionParameters.js";

function reject() {
    throw new HttpError(
        409,
        "Invalid checkout intent identity"
    );
}

function hash(value) {
    return createHash("sha256")
        .update(value, "utf8")
        .digest("hex");
}

function canonicalize(value) {
    if (value === null) {
        return null;
    }

    if (
        typeof value === "string" ||
        typeof value === "boolean"
    ) {
        return value;
    }

    if (
        typeof value === "number" &&
        Number.isFinite(value)
    ) {
        return value;
    }

    if (Array.isArray(value)) {
        return value.map(canonicalize);
    }

    if (
        value &&
        typeof value === "object" &&
        (
            Object.getPrototypeOf(value) === Object.prototype ||
            Object.getPrototypeOf(value) === null
        )
    ) {
        return Object.fromEntries(
            Object.keys(value)
                .sort()
                .map(key => [
                    key,
                    canonicalize(value[key])
                ])
        );
    }

    reject();
}

export function prepareCheckoutIntentIdentity({
    verified,
    billing,
    requestId,
    expectedLiveMode
} = {}) {
    if (
        typeof requestId !== "string" ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(requestId)
    ) {
        reject();
    }

    if (
        typeof billing?.uid !== "string" ||
        !billing.uid.trim() ||
        billing.uid.length > 128 ||
        /[\u0000-\u001f\u007f]/.test(billing.uid)
    ) {
        reject();
    }

    if (typeof expectedLiveMode !== "boolean") {
        reject();
    }

    const environment = expectedLiveMode
        ? "live"
        : "test";

    const intentId = hash(
        JSON.stringify([
            "store-checkout-v1",
            environment,
            billing.uid,
            requestId
        ])
    );

    const parameters =
        buildCheckoutSessionParameters({
            verified,
            billing,
            intentId
        });

    const items = verified.catalog.items.map(
        item => ({
            itemId: item.itemId,
            name: item.name,
            category: item.category,
            quantity: item.quantity,
            unitAmount: item.unitAmount,
            currency: item.currency,
            billingType: item.billingType,
            billingInterval:
                item.billingInterval ?? null,
            billingIntervalCount:
                item.billingIntervalCount ?? null,
            stripeProductId: item.stripeProductId,
            stripePriceId: item.stripePriceId,
            hasDownload: item.hasDownload === true,
            storageCapacityGB:
                item.storageCapacityGB ?? null,
            requiresShipping:
                item.requiresShipping === true
        })
    );

    const fingerprint = hash(
        JSON.stringify(
            canonicalize({
                version: 1,
                environment,
                parameters,
                catalog: {
                    kind: verified.catalog.kind,
                    subtotal: verified.catalog.subtotal,
                    currency: verified.catalog.currency,
                    requiresShipping:
                        verified.catalog.requiresShipping,
                    items
                }
            })
        )
    );

    return Object.freeze({
        version: 1,
        intentId,
        fingerprint,
        idempotencyKey:
            `store-checkout-v1-${intentId}`,
        uid: billing.uid,
        stripeCustomerId: billing.stripeCustomerId,
        expectedLiveMode
    });
}