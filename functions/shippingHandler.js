import {
    HttpError,
    requireCustomer,
    sendError
} from "./auth.js";

import {
    validatePaymentBody
} from "./paymentSecurity.js";

import {
    validateShippingRequest
} from "./shippingValidation.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    persistShippingAddresses
} from "./shippingPersistence.js";

import {
    synchronizeCustomerShipping
} from "./shippingOrchestration.js";

export function validateShippingHandlerRequest(
    customer,
    body
) {
    const input = validatePaymentBody(body);

    const allowed = [
        "userId",
        "shippingAddresses",
        "primaryAddressIndex",
        "expectedRevision"
    ];

    for (const key of Object.keys(input)) {
        if (!allowed.includes(key)) {
            throw new HttpError(
                400,
                "Unsupported shipping field"
            );
        }
    }

    const {
        expectedRevision,
        ...shippingBody
    } = input;

    if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0
    ) {
        throw new HttpError(
            400,
            "Invalid shipping revision"
        );
    }

    validateShippingRequest(
        customer,
        shippingBody
    );

    return Object.freeze({
        body: shippingBody,
        expectedRevision
    });
}

export function createShippingHandler({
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

            const input =
                validateShippingHandlerRequest(
                    customer,
                    request.body
                );

            requirePaymentAvailability("shipping");

            if (typeof expectedLiveMode !== "boolean") {
                throw new HttpError(
                    503,
                    "Payment environment unavailable"
                );
            }

            const result = await executeShippingHandler({
                db,
                customer,
                input,
                getStripe,
                expectedLiveMode
            }, {
                persist: persistShippingAddresses,
                synchronize: synchronizeCustomerShipping
            });

            return response.status(200).json(result);

        } catch (error) {
            return sendError(response, error);
        }
    };
}

export async function executeShippingHandler(
    {
        db,
        customer,
        input,
        getStripe,
        expectedLiveMode
    },
    {
        persist,
        synchronize
    }
) {
    if (typeof expectedLiveMode !== "boolean") {
        throw new HttpError(
            503,
            "Payment environment unavailable"
        );
    }

    const validated = validateShippingHandlerRequest(
        customer,
        {
            ...input.body,
            expectedRevision: input.expectedRevision
        }
    );

    const result = await persist({
        db,
        customer,
        body: validated.body,
        expectedRevision: validated.expectedRevision
    });

    let synchronization = result.synchronization;

    if (synchronization === "pending") {
        try {
            const synced = await synchronize({
                db,
                stripe: getStripe(),
                customer,
                expectedRevision: result.shippingRevision,
                expectedLiveMode
            });

            if (
                synced?.shippingRevision !==
                    result.shippingRevision ||
                synced?.synchronization !== "synced"
            ) {
                synchronization = "unconfirmed";
            } else {
                synchronization = "synced";
            }

        } catch {
            synchronization = "unconfirmed";
        }
    }

    return Object.freeze({
        shippingAddresses: result.shippingAddresses,
        primaryAddress: result.primaryAddress,
        shippingRevision: result.shippingRevision,
        synchronization
    });
}
