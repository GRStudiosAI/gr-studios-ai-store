import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

import {
    executeSignedPaymentPersistence,
    persistSignedStripePayment
} from "./stripeSignedPaymentPersistence.js";

import {
    validateOneTimeSettlement,
    executeOneTimePaymentSettlement,
    verifyOneTimePaymentSettlement
} from "./stripePaymentSettlement.js";

import {
    executeRecurringPaymentRetrieval,
    verifyRecurringPaymentRetrieval
} from "./stripeRecurringPaymentRetrieval.js";

import {
    executeStripePaymentEventValidation
} from "./stripePaymentEvents.js";

import {
    executeStripePaymentOwnership
} from "./stripePaymentOwnership.js";

import {
    executeStripePaymentVerification
} from "./stripePaymentVerification.js";


const makeOneTime = (() => {
const sdk = new Stripe("sk_test_LocalMock123");
const secret = "whsec_LocalMock123";

function fixture() {
    const intentId = "a".repeat(64);
    const expiresAt =
        Math.floor(Date.now() / 1000) + 1800;

    const metadata = {
        system: "store",
        uid: "customer_test",
        checkoutIntentId: intentId
    };

    const item = {
        itemId: "product_test",
        category: "Music",
        stripeProductId: "prod_Example123",
        stripePriceId: "price_Example123",
        quantity: 1,
        unitAmount: 500,
        currency: "usd",
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null
    };

    const record = {
        version: 1,
        intentId,
        uid: metadata.uid,
        expectedLiveMode: false,
        stripeCustomerId: "cus_Example123",
        stripeSessionId: "cs_test_Example123",
        stripeSessionExpiresAt: expiresAt,
        status: "session_created",
        sessionLockToken: null,
        sessionLockAcquiredAt: null,
        sessionCompletionToken:
            "12345678-1234-4234-8234-123456789abc",
        fingerprint: "b".repeat(64),
        idempotencyKey:
            `store-checkout-v1-${intentId}`,
        mode: "payment",
        currency: "usd",
        subtotal: 500,
        requiresShipping: false,
        items: [item],

        parameters: {
            customer: "cus_Example123",
            mode: "payment",
            client_reference_id: intentId,
            metadata: { ...metadata },

            line_items: [{
                price: item.stripePriceId,
                quantity: 1
            }]
        }
    };

    const session = {
        object: "checkout.session",
        id: record.stripeSessionId,
        customer: record.stripeCustomerId,
        livemode: false,
        mode: "payment",
        status: "complete",
        payment_status: "paid",
        currency: "usd",
        client_reference_id: intentId,
        metadata: { ...metadata },
        expires_at: expiresAt,
        amount_subtotal: 500,
        amount_total: 500,
        payment_intent: "pi_Example123",
        subscription: null,

        total_details: {
            amount_discount: 0,
            amount_tax: 0,
            amount_shipping: 0
        }
    };

    const paymentIntent = {
        object: "payment_intent",
        id: session.payment_intent,
        livemode: false,
        customer: record.stripeCustomerId,
        currency: "usd",
        status: "succeeded",
        amount: 500,
        amount_received: 500,
        amount_capturable: 0,
        metadata: { ...metadata },
        latest_charge: "ch_Example123"
    };

    const charge = {
        object: "charge",
        id: paymentIntent.latest_charge,
        payment_intent: paymentIntent.id,
        livemode: false,
        customer: record.stripeCustomerId,
        currency: "usd",
        status: "succeeded",
        paid: true,
        captured: true,
        refunded: false,
        disputed: false,
        amount_refunded: 0,
        amount: 500,
        amount_captured: 500
    };

    const line = {
        object: "item",
        id: "li_Example123",
        quantity: 1,
        currency: "usd",
        amount_subtotal: 500,
        amount_discount: 0,
        amount_tax: 0,
        amount_total: 500,

        price: {
            object: "price",
            id: item.stripePriceId,
            product: item.stripeProductId,
            livemode: false,
            currency: "usd",
            unit_amount: 500,
            type: "one_time",
            billing_scheme: "per_unit",
            tax_behavior: "exclusive",
            recurring: null
        }
    };

    const event = {
        object: "event",
        id: "evt_Example123",
        type: "checkout.session.completed",
        livemode: false,
        created: Math.floor(Date.now() / 1000),

        data: {
            object: structuredClone(session)
        }
    };

    const calls = {
        paymentIntent: 0,
        charge: 0,
        database: 0,
        session: 0
    };

    const controls = {
        paymentFailure: false,
        chargeFailure: false
    };

    const input = {
        expectedLiveMode: false,
        webhookSecret: secret,

        stripe: {
            webhooks: sdk.webhooks,

            checkout: {
                sessions: {
                    async retrieve(id) {
                        calls.session++;
                        assert.equal(id, session.id);
                        return structuredClone(session);
                    },

                    async listLineItems(id) {
                        assert.equal(id, session.id);

                        return {
                            object: "list",
                            data: [structuredClone(line)],
                            has_more: false
                        };
                    }
                }
            },

            customers: {
                async retrieve(id) {
                    return {
                        id,
                        livemode: false,

                        metadata: {
                            userId: record.uid
                        }
                    };
                }
            },

            paymentIntents: {
                async retrieve(id) {
                    calls.paymentIntent++;

                    assert.equal(
                        id,
                        session.payment_intent
                    );

                    if (controls.paymentFailure) {
                        throw new Error(
                            "Private Stripe error"
                        );
                    }

                    return structuredClone(paymentIntent);
                }
            },

            charges: {
                async retrieve(id) {
                    calls.charge++;

                    assert.equal(
                        id,
                        paymentIntent.latest_charge
                    );

                    if (controls.chargeFailure) {
                        throw new Error(
                            "Private Stripe error"
                        );
                    }

                    return structuredClone(charge);
                }
            }
        },

        db: {
            collection(name) {
                assert.equal(
                    name,
                    "store_checkout_intents"
                );

                return {
                    doc(id) {
                        assert.equal(id, intentId);

                        return {
                            async get() {
                                calls.database++;

                                return {
                                    exists: true,
                                    data: () =>
                                        structuredClone(record)
                                };
                            }
                        };
                    }
                };
            },

            async runTransaction() {
                assert.fail(
                    "Database writes prohibited"
                );
            }
        }
    };

    function sign() {
        const payload = JSON.stringify(event);

        input.rawBody = Buffer.from(payload);

        input.signature =
            sdk.webhooks.generateTestHeaderString({
                payload,
                secret
            });
    }

    sign();

    return {
        record,
        session,
        paymentIntent,
        charge,
        event,
        line,
        input,
        calls,
        controls,
        sign,

        settlement: {
            record,
            session,
            paymentIntent,
            charge,
            expectedLiveMode: false
        }
    };
}

const validate = validateOneTimeSettlement;
const execute = executeOneTimePaymentSettlement;


    return fixture;
})();

const makeRecurring = (() => {
function fixture() {
    const intentId = "a".repeat(64);

    const metadata = {
        system: "store",
        uid: "customer_test",
        checkoutIntentId: intentId
    };

    const record = {
        version: 1,
        intentId,
        uid: metadata.uid,
        stripeCustomerId: "cus_Example123",
        expectedLiveMode: false,
        status: "session_created",
        stripeSessionId: "cs_test_Example123",
        stripeSessionExpiresAt: 1900000000,
        sessionLockToken: null,
        sessionLockAcquiredAt: null,
        mode: "subscription",
        currency: "usd",
        subtotal: 500,

        items: [{
            itemId: "product_test",
            category: "Storage",
            stripeProductId: "prod_Example123",
            stripePriceId: "price_Example123",
            quantity: 1,
            unitAmount: 500,
            currency: "usd",
            billingType: "recurring",
            billingInterval: "month",
            billingIntervalCount: 1
        }]
    };

    const session = {
        object: "checkout.session",
        id: record.stripeSessionId,
        livemode: false,
        customer: record.stripeCustomerId,
        client_reference_id: intentId,
        metadata: { ...metadata },
        mode: "subscription",
        status: "complete",
        payment_status: "paid",
        currency: "usd",
        expires_at: record.stripeSessionExpiresAt,
        amount_subtotal: 500,
        amount_total: 500,
        subscription: "sub_Example123",
        invoice: "in_Example123",

        total_details: {
            amount_discount: 0,
            amount_tax: 0,
            amount_shipping: 0
        }
    };

    const subscription = {
        object: "subscription",
        id: session.subscription,
        livemode: false,
        customer: record.stripeCustomerId,
        currency: "usd",
        status: "active",
        collection_method: "charge_automatically",
        metadata: { ...metadata },

        items: {
            object: "list",
            has_more: false,

            data: [{
                object: "subscription_item",
                id: "si_Example123",
                subscription: session.subscription,
                quantity: 1,

                price: {
                    object: "price",
                    id: "price_Example123",
                    product: "prod_Example123",
                    livemode: false,
                    currency: "usd",
                    unit_amount: 500,
                    type: "recurring",
                    billing_scheme: "per_unit",
                    tax_behavior: "exclusive",

                    recurring: {
                        interval: "month",
                        interval_count: 1,
                        usage_type: "licensed"
                    }
                }
            }]
        }
    };

    const invoice = {
        object: "invoice",
        id: session.invoice,
        livemode: false,
        customer: record.stripeCustomerId,
        currency: "usd",
        status: "paid",
        billing_reason: "subscription_create",
        collection_method: "charge_automatically",
        subtotal: 500,
        total: 500,
        amount_due: 500,
        amount_paid: 500,
        amount_remaining: 0,
        amount_overpaid: 0,
        starting_balance: 0,
        ending_balance: 0,

        status_transitions: {
            paid_at: 1800000000
        },

        parent: {
            type: "subscription_details",

            subscription_details: {
                subscription: subscription.id,
                metadata: { ...metadata }
            }
        }
    };

    const payment = {
        object: "invoice_payment",
        id: "inpay_Example123",
        invoice: invoice.id,
        livemode: false,
        currency: "usd",
        status: "paid",
        is_default: true,
        amount_requested: 500,
        amount_paid: 500,
        created: 1799999999,

        status_transitions: {
            paid_at: 1800000000,
            canceled_at: null
        },

        payment: {
            type: "payment_intent",
            payment_intent: "pi_Example123"
        }
    };

    const invoicePayments = {
        object: "list",
        has_more: false,
        data: [payment]
    };

    return {
        record,
        session,
        subscription,
        invoice,
        payment,
        invoicePayments,

        input: {
            record,
            session,
            subscription,
            invoice,
            invoicePayments,
            expectedLiveMode: false
        }
    };
}
function lineFixture() {
    const f = fixture();
    const item = f.record.items[0];

    const line = {
        object: "line_item",
        id: "il_Example123",
        invoice: f.invoice.id,
        livemode: false,
        currency: "usd",
        quantity: item.quantity,
        amount: item.unitAmount * item.quantity,
        discounts: [],
        discount_amounts: [],
        taxes: [],

        period: {
            start: 1800000000,
            end: 1802678400
        },

        pricing: {
            type: "price_details",
            unit_amount_decimal: String(item.unitAmount),

            price_details: {
                price: item.stripePriceId,
                product: item.stripeProductId
            }
        },

        parent: {
            type: "subscription_item_details",
            invoice_item_details: null,

            subscription_item_details: {
                subscription: f.subscription.id,
                subscription_item:
                    f.subscription.items.data[0].id,
                proration: false
            }
        }
    };

    f.line = line;

    f.invoiceLines = {
        object: "list",
        has_more: false,
        data: [line]
    };

    f.input.invoiceLines = f.invoiceLines;

    return f;
}
function mixedFixture() {
    const f = lineFixture();

    f.record.items.push({
        ...f.record.items[0],
        itemId: "product_music",
        category: "Music",
        stripeProductId: "prod_Music123",
        stripePriceId: "price_Music123",
        unitAmount: 300,
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null
    });

    f.record.subtotal = 800;
    f.session.amount_subtotal = 800;
    f.session.amount_total = 800;

    for (const field of [
        "subtotal",
        "total",
        "amount_due",
        "amount_paid"
    ]) {
        f.invoice[field] = 800;
    }

    f.payment.amount_paid = 800;
    f.payment.amount_requested = 800;

    const oneTimeLine = {
        ...structuredClone(f.line),
        id: "il_Music123",
        amount: 300,

        pricing: {
            type: "price_details",
            unit_amount_decimal: "300",

            price_details: {
                price: "price_Music123",
                product: "prod_Music123"
            }
        },

        parent: {
            type: "invoice_item_details",
            subscription_item_details: null,

            invoice_item_details: {
                invoice_item: "ii_Music123",
                subscription: f.subscription.id,
                proration: false
            }
        }
    };

    f.invoiceLines.data.push(oneTimeLine);
    f.oneTimeLine = oneTimeLine;

    return f;
}

function settlementFixture(mixed = false) {
    const f = mixed
        ? mixedFixture()
        : lineFixture();

    const amount = f.invoice.amount_paid;

    const paymentIntent = {
        object: "payment_intent",
        id: f.payment.payment.payment_intent,
        livemode: false,
        customer: f.record.stripeCustomerId,
        currency: "usd",
        status: "succeeded",
        amount,
        amount_received: amount,
        amount_capturable: 0,
        canceled_at: null,
        last_payment_error: null,
        latest_charge: "ch_Example123",
        metadata: {}
    };

    const charge = {
        object: "charge",
        id: paymentIntent.latest_charge,
        payment_intent: paymentIntent.id,
        customer: f.record.stripeCustomerId,
        livemode: false,
        currency: "usd",
        status: "succeeded",
        paid: true,
        captured: true,
        amount,
        amount_captured: amount,
        amount_refunded: 0,
        refunded: false,
        disputed: false,
        failure_code: null,
        failure_message: null
    };

    f.paymentIntent = paymentIntent;
    f.charge = charge;
    f.input.paymentIntent = paymentIntent;
    f.input.charge = charge;

    return f;
}


function retrievalFixture(mixed = false) {
    const f = settlementFixture(mixed);

    const calls = [];

    function respond(name, result) {
        return async (...args) => {
            calls.push({ name, args });
            return structuredClone(result);
        };
    }

    const stripe = {
        customers: {
            retrieve: respond("customer", {
                object: "customer",
                id: f.record.stripeCustomerId,
                livemode: false,
                metadata: {
                    userId: f.record.uid
                }
            })
        },

        subscriptions: {
            retrieve: respond(
                "subscription",
                f.subscription
            )
        },

        invoices: {
            retrieve: respond(
                "invoice",
                f.invoice
            ),

            listLineItems: respond(
                "invoiceLines",
                f.invoiceLines
            )
        },

        invoicePayments: {
            list: respond(
                "invoicePayments",
                f.invoicePayments
            )
        },

        paymentIntents: {
            retrieve: respond(
                "paymentIntent",
                f.paymentIntent
            )
        },

        charges: {
            retrieve: respond(
                "charge",
                f.charge
            )
        }
    };

    return {
        ...f,
        stripe,
        calls,

        retrievalInput: {
            stripe,
            record: f.record,
            session: f.session,
            expectedLiveMode: false
        }
    };
}


const webhookSecret = "whsec_LocalRecurringMock123";
const sdk = new Stripe("sk_test_LocalMock123");

function integrationFixture(mixed = false) {
    const f = retrievalFixture(mixed);
    const record = f.record;
    const session = f.session;

    record.fingerprint = "b".repeat(64);

    record.idempotencyKey =
        `store-checkout-v1-${record.intentId}`;

    record.sessionCompletionToken =
        "12345678-1234-4234-8234-123456789abc";

    record.requiresShipping = false;

    record.parameters = {
        customer: record.stripeCustomerId,
        mode: record.mode,
        client_reference_id: record.intentId,
        metadata: { ...session.metadata },

        line_items: record.items.map(item => ({
            price: item.stripePriceId,
            quantity: item.quantity
        }))
    };

    const reads = [];
    const writes = [];

    const db = {
        collection(name) {
            assert.equal(name, "store_checkout_intents");

            return {
                doc(id) {
                    assert.equal(id, record.intentId);

                    return {
                        async get() {
                            reads.push(id);

                            return {
                                exists: true,
                                data: () => structuredClone(record)
                            };
                        },

                        async set() {
                            writes.push("set");
                            throw new Error("Unexpected write");
                        },

                        async update() {
                            writes.push("update");
                            throw new Error("Unexpected update");
                        },

                        async delete() {
                            writes.push("delete");
                            throw new Error("Unexpected deletion");
                        }
                    };
                }
            };
        },

        async runTransaction() {
            writes.push("transaction");
            throw new Error("Unexpected transaction");
        }
    };

    const lineItems = record.items.map((item, index) => ({
        object: "item",
        id: "li_Example" + index,
        currency: item.currency,
        quantity: item.quantity,
        amount_subtotal: item.unitAmount * item.quantity,
        amount_total: item.unitAmount * item.quantity,
        amount_discount: 0,
        amount_tax: 0,

        price: {
            object: "price",
            id: item.stripePriceId,
            product: item.stripeProductId,
            livemode: false,
            currency: item.currency,
            unit_amount: item.unitAmount,
            type: item.billingType,
            billing_scheme: "per_unit",
            custom_unit_amount: null,
            transform_quantity: null,
            tax_behavior: "exclusive",

            recurring: item.billingType === "recurring"
                ? {
                    interval: item.billingInterval,
                    interval_count: item.billingIntervalCount,
                    usage_type: "licensed"
                }
                : null
        }
    }));

    f.stripe.webhooks = sdk.webhooks;

    f.stripe.checkout = {
        sessions: {
            async retrieve(id) {
                assert.equal(id, session.id);
                f.calls.push({ name: "checkoutSession" });

                return structuredClone(session);
            },

            async listLineItems(id) {
                assert.equal(id, session.id);
                f.calls.push({ name: "checkoutLines" });

                return {
                    object: "list",
                    has_more: false,
                    data: structuredClone(lineItems)
                };
            }
        }
    };

    const event = {
        id: "evt_RecurringExample123",
        object: "event",
        type: "checkout.session.completed",
        created: Math.floor(Date.now() / 1000),
        livemode: false,

        data: {
            object: structuredClone(session)
        }
    };

    function sign() {
        const payload = JSON.stringify(event);

        return {
            db,
            stripe: f.stripe,
            webhookSecret,
            expectedLiveMode: false,
            rawBody: Buffer.from(payload, "utf8"),

            signature:
                sdk.webhooks.generateTestHeaderString({
                    payload,
                    secret: webhookSecret
                })
        };
    }

    return {
        ...f,
        db,
        event,
        reads,
        writes,
        lineItems,
        sign
    };
}

const execute = executeRecurringPaymentRetrieval;

function reached(f, name) {
    return f.calls.some(call => call.name === name);
}

function assertNoWrites(f) {
    assert.equal(f.writes.length, 0);
}

async function assertVerified(f, amount) {
    const result = await execute(f.sign());

    assert.equal(result.ownershipVerified, true);
    assert.equal(result.lineItemsVerified, true);
    assert.equal(result.settlementVerified, true);
    assert.equal(result.paymentVerified, true);
    assert.equal(result.amountReceived, amount);
    assert.equal(result.fulfillmentAuthorized, false);

    for (const name of [
        "checkoutSession",
        "checkoutLines",
        "customer",
        "subscription",
        "invoice",
        "invoicePayments",
        "invoiceLines",
        "paymentIntent",
        "charge"
    ]) {
        assert.ok(reached(f, name), `Missing stage: ${name}`);
    }

    assert.ok(f.reads.length > 0);
    assert.ok(Object.isFrozen(result));
    assertNoWrites(f);

    return result;
}


    return integrationFixture;
})();


function syntheticLiveFixture(recurring = false, mixed = false) {
    const f = recurring
        ? makeRecurring(mixed)
        : makeOneTime();

    function promote(value, seen = new Set()) {
        if (!value || typeof value !== "object" ||
            seen.has(value) || Buffer.isBuffer(value)) {
            return;
        }

        seen.add(value);

        for (const key of Object.keys(value)) {
            if (key === "livemode" ||
                key === "expectedLiveMode") {
                value[key] = true;
            } else if (
                typeof value[key] === "string" &&
                value[key].startsWith("cs_test_")
            ) {
                value[key] = value[key].replace(
                    "cs_test_",
                    "cs_live_"
                );
            } else {
                promote(value[key], seen);
            }
        }
    }

    promote(f.record);
    promote(f.session);
    promote(f.event);
    promote(f.paymentIntent);
    promote(f.charge);
    promote(f.line);
    promote(f.lineItems);
    promote(f.subscription);
    promote(f.invoice);
    promote(f.payment);
    promote(f.invoicePayments);
    promote(f.invoiceLines);

    for (const item of f.record.items) {
        item.name = "Synthetic integration product";
        item.hasDownload = false;
        item.requiresShipping = false;
        item.storageCapacityGB =
            item.category === "Storage" ? 100 : null;
    }

    f.event.data.object = structuredClone(f.session);

    const input = recurring
        ? f.sign()
        : (f.sign(), f.input);

    input.expectedLiveMode = true;

    const originalCustomer =
        input.stripe.customers.retrieve;

    input.stripe.customers.retrieve = async (...args) => ({
        ...await originalCustomer(...args),
        livemode: true
    });

    input.db = db;

    return { f, input };
}


import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, after } from "node:test";
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8089");
const PROJECT = "demo-gr-store-security";
assert.ok(PROJECT.startsWith("demo-"));
const app = initializeApp({ projectId: PROJECT }, "signed-purchase-emulator");
const db = getFirestore(app);
beforeEach(async () => {
    for (const name of ["purchases", "store_payment_events", "store_checkout_intents"]) {
        await db.recursiveDelete(db.collection(name));
    }
});
after(async () => { await db.terminate(); await deleteApp(app); });
async function seed(f) { await db.collection("store_checkout_intents").doc(f.record.intentId).create(f.record); }
async function purchases() { return (await db.collection("purchases").get()).docs; }
for (const [label, recurring, mixed, count] of [["one-time",false,false,1],["recurring",true,false,1],["mixed",true,true,2]]) {
    test(`${label}: real Firestore purchase persistence`, async () => {
        const { f, input } = syntheticLiveFixture(recurring,mixed);
        await seed(f);
        const result = await executeSignedPaymentPersistence(input);
        assert.equal(result.purchasePersistenceCompleted,true);
        assert.equal(result.purchasesCreated,true);
        assert.equal(result.purchaseCount,count);
        assert.equal(result.fulfillmentAuthorized,false);
        const docs = await purchases();
        assert.equal(docs.length,count);
        for (const doc of docs) {
            assert.equal(doc.data().livemode,true);
            assert.equal(doc.data().fulfillmentStatus,"pending");
            assert.ok(doc.data().createdAt);
        }
        const duplicate = await executeSignedPaymentPersistence(input);
        assert.equal(duplicate.duplicatePurchase,true);
        assert.equal(duplicate.purchasesCreated,false);
        assert.equal((await purchases()).length,count);
        for (const doc of docs) {
            const current = await doc.ref.get();
            assert.ok(current.updateTime.isEqual(doc.updateTime));
        }
    });
}
test("concurrent signed deliveries remain idempotent", async () => {
    const { f, input } = syntheticLiveFixture();
    await seed(f);
    const results = await Promise.all(Array.from({length:20},()=>executeSignedPaymentPersistence(input)));
    assert.equal(results.filter(r=>r.purchasesCreated).length,1);
    assert.equal(results.filter(r=>r.duplicatePurchase).length,19);
    assert.ok(results.every(r=>r.fulfillmentAuthorized===false));
    assert.equal((await purchases()).length,1);
});
test("historical purchase conflict preserves original record", async () => {
    const { f, input } = syntheticLiveFixture();
    await seed(f);
    const legacy = {transactionId:f.paymentIntent.id,userId:f.record.uid,amount:5,status:"completed"};
    const ref = db.collection("purchases").doc("legacy-record");
    await ref.create(legacy);
    await assert.rejects(()=>executeSignedPaymentPersistence(input),e=>e.status===409);
    assert.deepEqual((await ref.get()).data(),legacy);
    assert.equal((await purchases()).length,1);
});
test("test-mode payment cannot create purchases", async () => {
    const f = makeOneTime();
    await seed(f);
    const result = await executeSignedPaymentPersistence({...f.input,db});
    assert.equal(result.persistenceCompleted,true);
    assert.equal(result.purchasePersistenceCompleted,false);
    assert.equal((await purchases()).length,0);
});
test("maintenance prevents signed purchase persistence", async () => {
    const { f,input } = syntheticLiveFixture();
    await seed(f);
    await assert.rejects(()=>persistSignedStripePayment(input),e=>e.status===503);
    assert.equal((await purchases()).length,0);
    assert.equal((await db.collection("store_payment_events").get()).size,0);
});
test("interrupted purchase transaction recovers on retry", async () => {
    const { f,input } = syntheticLiveFixture();
    await seed(f);
    let calls=0;
    input.db={collection:db.collection.bind(db),runTransaction(callback){if(++calls===2)throw new Error("Synthetic transaction failure");return db.runTransaction(callback);}};
    await assert.rejects(()=>executeSignedPaymentPersistence(input),e=>e.status===503);
    assert.equal((await purchases()).length,0);
    input.db=db;
    const result=await executeSignedPaymentPersistence(input);
    assert.equal(result.duplicatePayment,true);
    assert.equal(result.purchasesCreated,true);
    assert.equal(result.fulfillmentAuthorized,false);
    assert.equal((await purchases()).length,1);
});
