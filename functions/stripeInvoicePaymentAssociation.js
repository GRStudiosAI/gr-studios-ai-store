import { HttpError } from "./auth.js";

import {
    validateInitialRecurringInvoice
} from "./stripeRecurringSettlement.js";

function conflict() {
    throw new HttpError(
        409,
        "Invoice payment association verification failed"
    );
}

function validId(value, pattern) {
    return (
        typeof value === "string" &&
        value.length <= 255 &&
        pattern.test(value)
    );
}

function positiveInteger(value) {
    return Number.isSafeInteger(value) && value > 0;
}

export function validateInvoicePaymentAssociation({
    record,
    session,
    subscription,
    invoice,
    expectedLiveMode,
    invoicePayments
} = {}) {
    const verified = validateInitialRecurringInvoice({
        record,
        session,
        subscription,
        invoice,
        expectedLiveMode
    });

    if (
        !invoicePayments ||
        invoicePayments.object !== "list" ||
        invoicePayments.has_more !== false ||
        !Array.isArray(invoicePayments.data) ||
        invoicePayments.data.length !== 1
    ) {
        conflict();
    }

    const payment = invoicePayments.data[0];

    if (
        !payment ||
        payment.object !== "invoice_payment" ||
        !validId(
            payment.id,
            /^inpay_[A-Za-z0-9]+$/
        ) ||
        payment.invoice !== verified.stripeInvoiceId ||
        payment.livemode !== expectedLiveMode ||
        payment.currency !== verified.currency ||
        payment.status !== "paid" ||
        payment.is_default !== true ||
        payment.amount_requested !==
            verified.invoiceAmountPaid ||
        payment.amount_paid !==
            verified.invoiceAmountPaid ||
        !positiveInteger(payment.created) ||
        !positiveInteger(
            payment.status_transitions?.paid_at
        ) ||
        payment.status_transitions.paid_at <
            payment.created ||
        payment.status_transitions.canceled_at !== null ||
        payment.payment?.type !== "payment_intent" ||
        !validId(
            payment.payment?.payment_intent,
            /^pi_[A-Za-z0-9]+$/
        ) ||
        payment.payment.charge != null ||
        payment.payment.payment_record != null
    ) {
        conflict();
    }

    return Object.freeze({
        ...verified,
        stripeInvoicePaymentId: payment.id,
        stripePaymentIntentId:
            payment.payment.payment_intent,
        invoicePaymentAssociationVerified: true,
        invoicePaymentAmountVerified: true,
        invoiceLineItemsVerified: false,
        settlementVerified: false,
        paymentVerified: false,
        fulfillmentAuthorized: false,
        action: "verify_invoice_lines_and_captured_payment"
    });
}