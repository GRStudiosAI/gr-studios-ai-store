import { HttpError } from "./auth.js";

import {
    validateCustomerIdentity
} from "./paymentSecurity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    validateShippingRevision
} from "./shippingConcurrency.js";

import {
    acquireShippingSynchronizationLock
} from "./shippingLockAcquisition.js";

import {
    releaseShippingSynchronizationLock
} from "./shippingLockRelease.js";

import {
    getOwnedBillingCustomer
} from "./billingCustomer.js";

export async function synchronizeCustomerShipping(input) {
    requirePaymentAvailability("shipping");

    return executeShippingOrchestration(
        input,
        {
            acquire: acquireShippingSynchronizationLock,
            release: releaseShippingSynchronizationLock,
            verifyBilling: getOwnedBillingCustomer
        }
    );
}

export async function executeShippingOrchestration(
    {
        db,
        stripe,
        customer,
        expectedRevision,
        expectedLiveMode
    },
    {
        acquire,
        release,
        verifyBilling
    }
) {
    const uid = validateCustomerIdentity(
        customer,
        customer?.uid
    );

    validateShippingRevision(expectedRevision);

    if (typeof expectedLiveMode !== "boolean") {
        throw new HttpError(
            503,
            "Payment environment unavailable"
        );
    }

    const operation = await acquire({
        db,
        customer,
        expectedRevision
    });

    if (!operation.required) {
        return Object.freeze({
            shippingRevision: expectedRevision,
            synchronization: "not_needed"
        });
    }

    const releaseInput = {
        db,
        customer,
        expectedRevision,
        operationId: operation.operationId,
        stripeCustomerId: operation.stripeCustomerId
    };

    let billing;

    try {
        billing = await verifyBilling({
            db,
            stripe,
            customer,
            requestedUid: uid,
            expectedLiveMode
        });

        if (
            billing.uid !== uid ||
            billing.stripeCustomerId !==
                operation.stripeCustomerId
        ) {
            throw new HttpError(
                409,
                "Billing profile has changed"
            );
        }
    } catch (error) {
        try {
            await release({
                ...releaseInput,
                status: "failed"
            });
        } catch {
            throw new HttpError(
                503,
                "Shipping synchronization requires recovery"
            );
        }

        if (error instanceof HttpError) {
            throw error;
        }

        throw new HttpError(
            503,
            "Billing verification unavailable"
        );
    }

    let updated;

    try {
        updated = await stripe.customers.update(
            billing.stripeCustomerId,
            {
                shipping: operation.shipping
            },
            {
                idempotencyKey: operation.idempotencyKey
            }
        );
    } catch {
        // An uncertain provider outcome must not unlock
        // the profile or permit a newer shipping mutation.
        throw new HttpError(
            503,
            "Shipping synchronization requires recovery"
        );
    }

    if (
        !updated ||
        updated.deleted === true ||
        updated.id !== billing.stripeCustomerId ||
        updated.livemode !== expectedLiveMode ||
        updated.metadata?.userId !== uid
    ) {
        throw new HttpError(
            503,
            "Shipping synchronization requires recovery"
        );
    }

    let result;

    try {
        result = await release({
            ...releaseInput,
            status: "synced"
        });
    } catch {
        throw new HttpError(
            503,
            "Shipping synchronization requires recovery"
        );
    }

    if (
        result?.released !== true ||
        result.shippingRevision !== expectedRevision ||
        result.synchronization !== "synced"
    ) {
        throw new HttpError(
            503,
            "Shipping synchronization requires recovery"
        );
    }

    return Object.freeze({
        shippingRevision: expectedRevision,
        synchronization: "synced"
    });
}
