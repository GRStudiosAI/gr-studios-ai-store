import { HttpError } from "./auth.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

const EVENT_OBJECTS = Object.freeze({
    "checkout.session.completed":
        "checkout.session",

    "checkout.session.async_payment_succeeded":
        "checkout.session",

    "checkout.session.async_payment_failed":
        "checkout.session",

    "checkout.session.expired":
        "checkout.session",

    "payment_intent.succeeded":
        "payment_intent",

    "payment_intent.payment_failed":
        "payment_intent",

    "invoice.paid":
        "invoice",

    "invoice.payment_failed":
        "invoice",

    "customer.subscription.updated":
        "subscription",

    "customer.subscription.deleted":
        "subscription"
});

export const SUPPORTED_PAYMENT_EVENTS =
    Object.freeze(Object.keys(EVENT_OBJECTS));

const CATALOG_EVENTS = Object.freeze([
    "product.created",
    "product.updated",
    "product.deleted",
    "price.created",
    "price.updated",
    "price.deleted"
]);

const MAX_BODY_BYTES = 1024 * 1024;
const SIGNATURE_TOLERANCE = 300;

function invalid() {
    throw new HttpError(
        400,
        "Invalid payment event"
    );
}

function unavailable() {
    throw new HttpError(
        503,
        "Payment event verification unavailable"
    );
}

function validIdentifier(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

function validateEnvelope(event, expectedLiveMode) {
    if (
        !event ||
        typeof event !== "object" ||
        Array.isArray(event) ||
        event.object !== "event" ||
        !validIdentifier(
            event.id,
            /^evt_[A-Za-z0-9]+$/
        ) ||
        typeof event.type !== "string" ||
        event.type.length > 128 ||
        !/^[a-z][a-z0-9_.]+$/.test(event.type) ||
        event.livemode !== expectedLiveMode ||
        !Number.isSafeInteger(event.created) ||
        event.created <= 0 ||
        event.created >
            Math.floor(Date.now() / 1000) + 300 ||
        !event.data ||
        typeof event.data !== "object" ||
        Array.isArray(event.data) ||
        !event.data.object ||
        typeof event.data.object !== "object" ||
        Array.isArray(event.data.object)
    ) {
        invalid();
    }

    // Connected-account events require a separate policy.
    if (
        event.account != null ||
        event.context != null
    ) {
        invalid();
    }
}

function classifyEvent(event, expectedLiveMode) {
    const object = event.data.object;

    if (CATALOG_EVENTS.includes(event.type)) {
        return Object.freeze({
            eventId: event.id,
            eventType: event.type,
            created: event.created,
            livemode: event.livemode,
            action: "catalog_pipeline_required",
            fulfillmentAuthorized: false
        });
    }

    if (!Object.hasOwn(EVENT_OBJECTS, event.type)) {
        return Object.freeze({
            eventId: event.id,
            eventType: event.type,
            created: event.created,
            livemode: event.livemode,
            action: "ignore_unsupported_event",
            fulfillmentAuthorized: false
        });
    }

    const expectedObject = EVENT_OBJECTS[event.type];

    if (
        object.object !== expectedObject ||
        object.livemode !== expectedLiveMode
    ) {
        invalid();
    }

    const patterns = {
        "checkout.session": expectedLiveMode
            ? /^cs_live_[A-Za-z0-9]+$/
            : /^cs_test_[A-Za-z0-9]+$/,

        payment_intent:
            /^pi_[A-Za-z0-9]+$/,

        invoice:
            /^in_[A-Za-z0-9]+$/,

        subscription:
            /^sub_[A-Za-z0-9]+$/
    };

    if (
        !validIdentifier(
            object.id,
            patterns[expectedObject]
        )
    ) {
        invalid();
    }

    let action = "verify_store_payment_ownership";

    if (expectedObject === "checkout.session") {
        const system = object.metadata?.system;

        if (system !== "store") {
            action = "ignore_unrelated_checkout";
        } else {
            const uid = object.metadata?.uid;
            const intentId =
                object.metadata?.checkoutIntentId;

            if (
                typeof uid !== "string" ||
                !uid.trim() ||
                uid.length > 128 ||
                /[\u0000-\u001f\u007f/]/.test(uid) ||
                uid === "." ||
                uid === ".." ||
                uid === "guest_user" ||
                !validIdentifier(
                    intentId,
                    /^[a-f0-9]{64}$/
                ) ||
                object.client_reference_id !== intentId ||
                !validIdentifier(
                    object.customer,
                    /^cus_[A-Za-z0-9]+$/
                ) ||
                !["payment", "subscription"].includes(
                    object.mode
                )
            ) {
                invalid();
            }

            action = "verify_store_checkout_intent";
        }
    }

    return Object.freeze({
        eventId: event.id,
        eventType: event.type,
        objectId: object.id,
        objectType: expectedObject,
        created: event.created,
        livemode: event.livemode,
        action,
        fulfillmentAuthorized: false
    });
}

export function executeStripePaymentEventValidation({
    stripe,
    rawBody,
    signature,
    webhookSecret,
    expectedLiveMode
} = {}) {
    if (
        typeof expectedLiveMode !== "boolean" ||
        typeof webhookSecret !== "string" ||
        !/^whsec_[A-Za-z0-9]+$/.test(
            webhookSecret
        ) ||
        typeof stripe?.webhooks?.constructEvent !==
            "function"
    ) {
        unavailable();
    }

    if (
        !Buffer.isBuffer(rawBody) ||
        rawBody.length === 0 ||
        rawBody.length > MAX_BODY_BYTES ||
        typeof signature !== "string" ||
        !signature.trim() ||
        signature.length > 8192 ||
        /[\r\n]/.test(signature)
    ) {
        invalid();
    }

    let event;

    try {
        event = stripe.webhooks.constructEvent(
            rawBody,
            signature,
            webhookSecret,
            SIGNATURE_TOLERANCE
        );
    } catch {
        throw new HttpError(
            400,
            "Payment event signature verification failed"
        );
    }

    validateEnvelope(
        event,
        expectedLiveMode
    );

    return classifyEvent(
        event,
        expectedLiveMode
    );
}

export function validateStripePaymentEvent(input) {
    requirePaymentAvailability(
        "webhookProcessing"
    );

    return executeStripePaymentEventValidation(
        input
    );
}