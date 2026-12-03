import {
    HttpError,
    requireCustomer,
    sendError
} from "./auth.js";

import {
    validatePaymentBody,
    validateCustomerIdentity,
    validateStoreReturnUrl
} from "./paymentSecurity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    getOwnedBillingCustomer
} from "./billingCustomer.js";

export async function createOwnedPortalSession({
    db,
    stripe,
    customer,
    body,
    expectedLiveMode
}) {
    const input = validatePaymentBody(body);

    const uid = validateCustomerIdentity(
        customer,
        input.userId
    );

    const returnUrl = validateStoreReturnUrl(
        input.returnUrl,
        "/"
    );

    const billing = await getOwnedBillingCustomer({
        db,
        stripe,
        customer,
        requestedUid: uid,
        expectedLiveMode
    });

    let session;

    try {
        session = await stripe.billingPortal.sessions.create({
            customer: billing.stripeCustomerId,
            return_url: returnUrl
        });
    } catch {
        throw new HttpError(
            503,
            "Billing portal temporarily unavailable"
        );
    }

    let destination;

    try {
        destination = new URL(session?.url);
    } catch {
        throw new HttpError(
            502,
            "Invalid billing portal response"
        );
    }

    if (
        destination.origin !== "https://billing.stripe.com" ||
        destination.username ||
        destination.password
    ) {
        throw new HttpError(
            502,
            "Invalid billing portal response"
        );
    }

    return {
        url: destination.href
    };
}

export function createBillingPortalHandler({
    auth,
    db,
    getStripe,
    expectedLiveMode
}) {
    return async (request, response) => {
        response.set(
            "Cache-Control",
            "no-store"
        );

        response.set(
            "X-Content-Type-Options",
            "nosniff"
        );

        try {
            if (request.method !== "POST") {
                response.set("Allow", "POST");

                throw new HttpError(
                    405,
                    "Method not allowed"
                );
            }

            const customer = await requireCustomer(
                request,
                auth
            );

            const body = validatePaymentBody(
                request.body
            );

            validateCustomerIdentity(
                customer,
                body.userId
            );

            requirePaymentAvailability(
                "billingPortal"
            );

            const result = await createOwnedPortalSession({
                db,
                stripe: getStripe(),
                customer,
                body,
                expectedLiveMode
            });

            return response.status(200).json(result);

        } catch (error) {
            return sendError(response, error);
        }
    };
}
