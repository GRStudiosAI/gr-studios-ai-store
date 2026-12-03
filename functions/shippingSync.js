import { createHash } from "node:crypto";
import { HttpError } from "./auth.js";
import { validateShippingAddress } from "./shippingValidation.js";
import { validateCustomerIdentity } from "./paymentSecurity.js";
import { requirePaymentAvailability } from "./paymentMaintenance.js";
import { getOwnedBillingCustomer } from "./billingCustomer.js";

export function prepareShippingSynchronization({
    customer,
    profile,
    expectedRevision
}) {
    const uid = validateCustomerIdentity(
        customer,
        customer?.uid
    );

    if (!profile || profile.uid !== uid) {
        throw new HttpError(
            403,
            "Customer profile ownership verification failed"
        );
    }

    if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 1
    ) {
        throw new HttpError(
            400,
            "Invalid shipping revision"
        );
    }

    if (profile.shippingRevision !== expectedRevision) {
        throw new HttpError(
            409,
            "Shipping addresses have changed"
        );
    }

    if (!profile.stripeCustomerId) {
        return Object.freeze({
            required: false,
            revision: expectedRevision
        });
    }

    if (profile.shippingSyncStatus === "synced") {
        return Object.freeze({
            required: false,
            revision: expectedRevision
        });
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

    const primary = profile.primaryShippingAddress;

    const shipping = primary === null
        ? ""
        : validateShippingAddress(primary);

    const fingerprint = createHash("sha256")
        .update(JSON.stringify([
            uid,
            profile.stripeCustomerId,
            expectedRevision,
            shipping
        ]))
        .digest("hex");

    return Object.freeze({
        required: true,
        revision: expectedRevision,
        shipping,
        idempotencyKey: `store-shipping-${fingerprint}`
    });
}

export async function prepareOwnedShippingSynchronization({
    db,
    stripe,
    customer,
    expectedRevision,
    expectedLiveMode
}) {
    const uid = validateCustomerIdentity(
        customer,
        customer?.uid
    );

    requirePaymentAvailability("shipping");

    const snapshot = await db
        .collection("users")
        .doc(uid)
        .get();

    if (!snapshot.exists) {
        throw new HttpError(
            404,
            "Customer profile unavailable"
        );
    }

    const profile = snapshot.data();

    const prepared = prepareShippingSynchronization({
        customer,
        profile,
        expectedRevision
    });

    if (!prepared.required) {
        return prepared;
    }

    const billing = await getOwnedBillingCustomer({
        db,
        stripe,
        customer,
        requestedUid: uid,
        expectedLiveMode
    });

    if (billing.stripeCustomerId !== profile.stripeCustomerId) {
        throw new HttpError(
            409,
            "Billing profile has changed"
        );
    }

    return Object.freeze({
        ...prepared,
        stripeCustomerId: billing.stripeCustomerId
    });
}
