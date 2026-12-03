import { HttpError } from "./auth.js";

import {
    verifyStripeCustomerOwnership
} from "./paymentSecurity.js";

import {
    requirePaymentAvailability
} from "./paymentMaintenance.js";

import {
    executeStripePaymentVerification
} from "./stripePaymentVerification.js";

import {
    validateInitialRecurringInvoice
} from "./stripeRecurringSettlement.js";

import {
    validateInvoicePaymentAssociation
} from "./stripeInvoicePaymentAssociation.js";

import {
    validateInitialInvoiceLines
} from "./stripeInvoiceLineVerification.js";

import {
    validateRecurringCapturedSettlement
} from "./stripeRecurringCapturedSettlement.js";

function conflict() {
    throw new HttpError(
        409,
        "Recurring payment resource verification failed"
    );
}

function unavailable() {
    throw new HttpError(
        503,
        "Recurring payment resources unavailable"
    );
}

function validId(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

async function retrieve(operation) {
    try {
        return await operation();
    } catch {
        unavailable();
    }
}

export async function retrieveCompleteInvoiceLines({
    stripe,
    stripeInvoiceId
} = {}) {
    if (!validId(
        stripeInvoiceId,
        /^in_[A-Za-z0-9]+$/
    )) {
        conflict();
    }

    const data = [];
    const seen = new Set();

    let cursor;

    for (let pageNumber = 0;
        pageNumber < 50;
        pageNumber++
    ) {
        const parameters = {
            limit: 50
        };

        if (cursor) {
            parameters.starting_after = cursor;
        }

        const page = await retrieve(
            () => stripe.invoices.listLineItems(
                stripeInvoiceId,
                parameters
            )
        );

        if (
            !page ||
            page.object !== "list" ||
            !Array.isArray(page.data) ||
            typeof page.has_more !== "boolean" ||
            page.data.length > 50 ||
            (
                page.has_more &&
                page.data.length === 0
            )
        ) {
            conflict();
        }

        for (const line of page.data) {
            if (
                !line ||
                line.object !== "line_item" ||
                !validId(
                    line.id,
                    /^il_[A-Za-z0-9]+$/
                ) ||
                line.invoice !== stripeInvoiceId ||
                seen.has(line.id)
            ) {
                conflict();
            }

            seen.add(line.id);
            data.push(line);

            if (data.length > 50) {
                conflict();
            }
        }

        if (!page.has_more) {
            if (data.length === 0) {
                conflict();
            }

            return Object.freeze({
                object: "list",
                has_more: false,
                data: Object.freeze(data)
            });
        }

        cursor = page.data.at(-1).id;
    }

    conflict();
}

export async function retrieveRecurringInvoiceSettlement({
    stripe,
    record,
    session,
    expectedLiveMode
} = {}) {
    if (
        typeof expectedLiveMode !== "boolean" ||
        !record ||
        !session ||
        record.expectedLiveMode !== expectedLiveMode ||
        session.livemode !== expectedLiveMode ||
        session.id !== record.stripeSessionId ||
        session.customer !== record.stripeCustomerId ||
        session.mode !== "subscription" ||
        session.status !== "complete" ||
        session.payment_status !== "paid" ||
        !validId(
            session.subscription,
            /^sub_[A-Za-z0-9]+$/
        ) ||
        !validId(
            session.invoice,
            /^in_[A-Za-z0-9]+$/
        )
    ) {
        conflict();
    }

    const customer = await retrieve(
        () => stripe.customers.retrieve(
            record.stripeCustomerId
        )
    );

    verifyStripeCustomerOwnership(
        customer,
        record.stripeCustomerId,
        record.uid,
        expectedLiveMode
    );

    const subscription = await retrieve(
        () => stripe.subscriptions.retrieve(
            session.subscription
        )
    );

    const invoice = await retrieve(
        () => stripe.invoices.retrieve(
            session.invoice
        )
    );

    const input = {
        record,
        session,
        subscription,
        invoice,
        expectedLiveMode
    };

    const initial = validateInitialRecurringInvoice(
        input
    );

    const invoicePayments = await retrieve(
        () => stripe.invoicePayments.list({
            invoice: initial.stripeInvoiceId,
            limit: 100
        })
    );

    input.invoicePayments = invoicePayments;

    const association =
        validateInvoicePaymentAssociation(input);

    input.invoiceLines =
        await retrieveCompleteInvoiceLines({
            stripe,
            stripeInvoiceId:
                initial.stripeInvoiceId
        });

    validateInitialInvoiceLines(input);

    const paymentIntent = await retrieve(
        () => stripe.paymentIntents.retrieve(
            association.stripePaymentIntentId
        )
    );

    if (
        !paymentIntent ||
        paymentIntent.object !== "payment_intent" ||
        paymentIntent.id !==
            association.stripePaymentIntentId ||
        paymentIntent.customer !==
            record.stripeCustomerId ||
        paymentIntent.livemode !==
            expectedLiveMode ||
        !validId(
            paymentIntent.latest_charge,
            /^ch_[A-Za-z0-9]+$/
        )
    ) {
        conflict();
    }

    input.paymentIntent = paymentIntent;

    input.charge = await retrieve(
        () => stripe.charges.retrieve(
            paymentIntent.latest_charge
        )
    );

    return validateRecurringCapturedSettlement(
        input
    );
}

export async function executeRecurringPaymentRetrieval(
    input = {}
) {
    const verification =
        await executeStripePaymentVerification(
            input
        );

    if (
        verification.action !==
            "verify_recurring_invoice_settlement"
    ) {
        return Object.freeze({
            ...verification,
            settlementVerified: false,
            fulfillmentAuthorized: false
        });
    }

    const {
        db,
        stripe,
        expectedLiveMode
    } = input;

    const snapshot = await retrieve(
        () => db.collection(
            "store_checkout_intents"
        ).doc(
            verification.intentId
        ).get()
    );

    if (!snapshot?.exists) {
        conflict();
    }

    const record = snapshot.data();

    if (
        !record ||
        record.intentId !== verification.intentId ||
        record.stripeSessionId !==
            verification.stripeSessionId ||
        record.expectedLiveMode !== expectedLiveMode ||
        record.status !== "session_created" ||
        record.mode !== "subscription" ||
        record.currency !== verification.currency ||
        record.subtotal !== verification.subtotal ||
        record.sessionLockToken != null ||
        record.sessionLockAcquiredAt != null
    ) {
        conflict();
    }

    const session = await retrieve(
        () => stripe.checkout.sessions.retrieve(
            verification.stripeSessionId
        )
    );

    if (
        !session ||
        session.id !== verification.stripeSessionId ||
        session.amount_subtotal !==
            verification.subtotal ||
        session.amount_total !== verification.total ||
        session.status !== verification.sessionStatus ||
        session.payment_status !==
            verification.paymentStatus
    ) {
        conflict();
    }

    const settlement =
        await retrieveRecurringInvoiceSettlement({
            stripe,
            record,
            session,
            expectedLiveMode
        });

    return Object.freeze({
        ...verification,
        ...settlement,
        settlementVerified: true,
        paymentVerified: true,
        fulfillmentAuthorized: false,
        action: "verify_persistent_payment_identity"
    });
}

export async function verifyRecurringPaymentRetrieval(
    input = {}
) {
    requirePaymentAvailability(
        "webhookProcessing"
    );

    return executeRecurringPaymentRetrieval(
        input
    );
}