import { HttpError } from "./auth.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    executeStripePaymentOwnership
} from "./stripePaymentOwnership.js";

import {
    validatePurchasedLineItems
} from "./stripePaymentAmounts.js";

function conflict() {
    throw new HttpError(
        409,
        "Payment verification consistency check failed"
    );
}

function unavailable() {
    throw new HttpError(
        503,
        "Payment verification temporarily unavailable"
    );
}

export async function retrievePurchasedLineItems({
    stripe,
    stripeSessionId,
    expectedLiveMode
} = {}) {
    if (typeof expectedLiveMode !== "boolean") {
        conflict();
    }

    const pattern = expectedLiveMode
        ? /^cs_live_[A-Za-z0-9]+$/
        : /^cs_test_[A-Za-z0-9]+$/;

    if (
        typeof stripeSessionId !== "string" ||
        stripeSessionId.length > 255 ||
        !pattern.test(stripeSessionId)
    ) {
        conflict();
    }

    const items = [];
    const seen = new Set();

    let cursor;

    for (let pageNumber = 0; pageNumber < 50; pageNumber++) {
        const parameters = {
            limit: 50
        };

        if (cursor) {
            parameters.starting_after = cursor;
        }

        let page;

        try {
            page = await stripe.checkout.sessions.listLineItems(
                stripeSessionId,
                parameters
            );
        } catch {
            unavailable();
        }

        if (
            !page ||
            page.object !== "list" ||
            !Array.isArray(page.data) ||
            typeof page.has_more !== "boolean" ||
            page.data.length > 50
        ) {
            conflict();
        }

        if (
            page.data.length === 0 &&
            page.has_more
        ) {
            conflict();
        }

        for (const item of page.data) {
            if (
                !item ||
                item.object !== "item" ||
                typeof item.id !== "string" ||
                item.id.length > 255 ||
                !/^li_[A-Za-z0-9]+$/.test(item.id) ||
                seen.has(item.id)
            ) {
                conflict();
            }

            seen.add(item.id);
            items.push(item);

            if (items.length > 50) {
                conflict();
            }
        }

        if (!page.has_more) {
            if (items.length === 0) {
                conflict();
            }

            return Object.freeze({
                lineItems: Object.freeze(items),
                inventoryComplete: true
            });
        }

        if (items.length >= 50) {
            conflict();
        }

        cursor = page.data.at(-1)?.id;

        if (!cursor) {
            conflict();
        }
    }

    conflict();
}

export async function executeStripePaymentVerification(
    input = {}
) {
    const ownership =
        await executeStripePaymentOwnership(input);

    if (!ownership.ownershipVerified) {
        return Object.freeze({
            ...ownership,
            lineItemsVerified: false,
            paymentVerified: false,
            fulfillmentAuthorized: false
        });
    }

    const { db, stripe } = input;

    let snapshot;
    let session;

    try {
        snapshot = await db
            .collection("store_checkout_intents")
            .doc(ownership.intentId)
            .get();

        session = await stripe.checkout.sessions.retrieve(
            ownership.stripeSessionId
        );
    } catch {
        unavailable();
    }

    if (!snapshot.exists) {
        conflict();
    }

    const record = snapshot.data();

    if (
        !record ||
        !session ||
        record.intentId !== ownership.intentId ||
        record.stripeSessionId !==
            ownership.stripeSessionId ||
        record.expectedLiveMode !==
            ownership.livemode ||
        record.status !== "session_created" ||
        record.sessionLockToken != null ||
        record.sessionLockAcquiredAt != null ||
        record.stripeSessionExpiresAt !==
            session.expires_at ||
        session.id !== ownership.stripeSessionId ||
        session.mode !== ownership.mode ||
        session.currency !== ownership.currency ||
        session.amount_subtotal !== ownership.subtotal ||
        session.amount_total !== ownership.total ||
        session.status !== ownership.sessionStatus ||
        session.payment_status !== ownership.paymentStatus
    ) {
        conflict();
    }

    let customer;

    try {
        customer = await stripe.customers.retrieve(
            record.stripeCustomerId
        );
    } catch {
        unavailable();
    }

    const {
        verifyStripeCustomerOwnership
    } = await import("./paymentSecurity.js");

    verifyStripeCustomerOwnership(
        customer,
        record.stripeCustomerId,
        record.uid,
        ownership.livemode
    );

    const inventory =
        await retrievePurchasedLineItems({
            stripe,
            stripeSessionId:
                ownership.stripeSessionId,
            expectedLiveMode:
                ownership.livemode
        });

    const amounts =
        validatePurchasedLineItems({
            record,
            session,
            lineItems: inventory.lineItems,
            inventoryComplete:
                inventory.inventoryComplete,
            expectedLiveMode:
                ownership.livemode
        });

    let action;

    if (session.status === "expired") {
        action = "reconcile_expired_checkout";
    } else if (session.status === "open") {
        action = "await_checkout_completion";
    } else if (session.payment_status === "unpaid") {
        action = "await_payment_settlement";
    } else if (
        amounts.additionalPricingReviewRequired
    ) {
        action = "review_additional_pricing";
    } else if (
        session.payment_status === "no_payment_required"
    ) {
        action = "verify_payment_exemption";
    } else if (
        session.status === "complete" &&
        session.payment_status === "paid"
    ) {
        action = session.mode === "subscription"
            ? "verify_recurring_invoice_settlement"
            : "verify_payment_intent_settlement";
    } else {
        conflict();
    }

    return Object.freeze({
        ...ownership,
        ...amounts,
        action,
        ownershipVerified: true,
        lineItemsVerified: true,
        paymentVerified: false,
        fulfillmentAuthorized: false
    });
}

export async function verifyStripePayment(input) {
    requirePaymentAvailability(
        "webhookProcessing"
    );

    return executeStripePaymentVerification(input);
}