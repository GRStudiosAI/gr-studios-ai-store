import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

import {
    retrievePurchasedLineItems,
    executeStripePaymentVerification,
    verifyStripePayment
} from "./stripePaymentVerification.js";

const sdk = new Stripe("sk_test_LocalMock123");
const secret = "whsec_LocalMock123";

function line(id = "li_Example123") {
    return {
        object: "item",
        id
    };
}

function paginationFixture(pages) {
    const calls = [];

    return {
        calls,

        input: {
            stripeSessionId: "cs_test_Example123",
            expectedLiveMode: false,

            stripe: {
                checkout: {
                    sessions: {
                        async listLineItems(id, parameters) {
                            assert.equal(
                                id,
                                "cs_test_Example123"
                            );

                            calls.push(parameters);

                            const page =
                                pages[calls.length - 1];

                            if (page instanceof Error) {
                                throw page;
                            }

                            return page;
                        }
                    }
                }
            }
        }
    };
}

function page(data, has_more = false) {
    return {
        object: "list",
        data,
        has_more
    };
}

test("single page inventory retrieved", async () => {
    const f = paginationFixture([
        page([line()])
    ]);

    const result =
        await retrievePurchasedLineItems(f.input);

    assert.equal(result.inventoryComplete, true);
    assert.equal(result.lineItems.length, 1);
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.lineItems));
});

test("multiple pages retrieved using correct cursor",
    async () => {
        const f = paginationFixture([
            page([line("li_First123")], true),
            page([line("li_Second123")])
        ]);

        const result =
            await retrievePurchasedLineItems(f.input);

        assert.equal(result.lineItems.length, 2);

        assert.deepEqual(f.calls, [
            { limit: 50 },
            {
                limit: 50,
                starting_after: "li_First123"
            }
        ]);
    }
);

for (const [name, pages] of [
    ["missing page", [null]],
    ["empty inventory", [page([])]],
    ["empty continuing page", [page([], true)]],
    ["invalid page object", [{
        object: "invalid",
        data: [line()],
        has_more: false
    }]],
    ["invalid pagination flag", [{
        object: "list",
        data: [line()],
        has_more: "false"
    }]],
    ["invalid page data", [{
        object: "list",
        data: null,
        has_more: false
    }]],
    ["invalid line identifier", [
        page([line("../invalid")])
    ]],
    ["duplicate line", [
        page([line(), line()])
    ]],
    ["repeated pagination cursor", [
        page([line()], true),
        page([line()], true)
    ]],
    ["oversized inventory", [
        page(Array.from(
            { length: 51 },
            (_, i) => line(`li_Item${i}`)
        ))
    ]],
    ["incomplete maximum inventory", [
        page(Array.from(
            { length: 50 },
            (_, i) => line(`li_Item${i}`)
        ), true)
    ]]
]) {
    test(`rejects ${name}`, async () => {
        const f = paginationFixture(pages);

        await assert.rejects(
            () => retrievePurchasedLineItems(f.input),
            error => error.status === 409
        );
    });
}

test("Stripe retrieval failure handled safely", async () => {
    const f = paginationFixture([
        new Error("Private Stripe error")
    ]);

    await assert.rejects(
        () => retrievePurchasedLineItems(f.input),
        error => error.status === 503
    );
});

test("wrong session environment rejected", async () => {
    const f = paginationFixture([]);

    f.input.stripeSessionId =
        "cs_live_Example123";

    await assert.rejects(
        () => retrievePurchasedLineItems(f.input),
        error => error.status === 409
    );

    assert.equal(f.calls.length, 0);
});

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
        stripeCustomerId: "cus_Example123",
        expectedLiveMode: false,
        fingerprint: "b".repeat(64),
        idempotencyKey:
            `store-checkout-v1-${intentId}`,
        status: "session_created",
        stripeSessionId: "cs_test_Example123",
        stripeSessionExpiresAt: expiresAt,
        sessionLockToken: null,
        sessionLockAcquiredAt: null,
        sessionCompletionToken:
            "12345678-1234-4234-8234-123456789abc",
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
        livemode: false,
        customer: record.stripeCustomerId,
        client_reference_id: intentId,
        metadata: { ...metadata },
        mode: "payment",
        currency: "usd",
        amount_subtotal: 500,
        amount_total: 500,
        status: "complete",
        payment_status: "paid",
        expires_at: expiresAt,

        total_details: {
            amount_discount: 0,
            amount_tax: 0,
            amount_shipping: 0
        }
    };

    const purchasedLine = {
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
        session: 0,
        database: 0,
        customer: 0,
        lines: 0
    };

    const controls = {
        changedSession: false,
        missingSecondRecord: false,
        lineFailure: false
    };

    const input = {
        webhookSecret: secret,
        expectedLiveMode: false,

        stripe: {
            webhooks: sdk.webhooks,

            checkout: {
                sessions: {
                    async retrieve(id) {
                        calls.session++;

                        assert.equal(
                            id,
                            record.stripeSessionId
                        );

                        const result =
                            structuredClone(session);

                        if (
                            controls.changedSession &&
                            calls.session === 2
                        ) {
                            result.amount_total++;
                        }

                        return result;
                    },

                    async listLineItems(id) {
                        calls.lines++;

                        assert.equal(
                            id,
                            record.stripeSessionId
                        );

                        if (controls.lineFailure) {
                            throw new Error(
                                "Private Stripe failure"
                            );
                        }

                        return page([purchasedLine]);
                    },

                    async create() {
                        assert.fail(
                            "Checkout creation prohibited"
                        );
                    }
                }
            },

            customers: {
                async retrieve(id) {
                    calls.customer++;

                    return {
                        id,
                        livemode: false,

                        metadata: {
                            userId: record.uid
                        }
                    };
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
                                    exists: !(
                                        controls.missingSecondRecord &&
                                        calls.database === 2
                                    ),

                                    data: () =>
                                        structuredClone(record)
                                };
                            },

                            async update() {
                                assert.fail(
                                    "Database writes prohibited"
                                );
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
        input,
        record,
        session,
        purchasedLine,
        event,
        calls,
        controls,
        sign
    };
}

const execute =
    executeStripePaymentVerification;

test("signed payment and line items verified together",
    async () => {
        const f = fixture();

        const result = await execute(f.input);

        assert.equal(result.ownershipVerified, true);
        assert.equal(result.lineItemsVerified, true);
        assert.equal(result.paymentVerified, false);
        assert.equal(result.fulfillmentAuthorized, false);

        assert.equal(
            result.action,
            "verify_payment_intent_settlement"
        );

        assert.equal(result.total, 500);
        assert.equal(f.calls.lines, 1);
        assert.ok(Object.isFrozen(result));
    }
);

test("invalid signature blocks all external reads",
    async () => {
        const f = fixture();

        f.input.signature = "invalid";

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 400
        );

        assert.deepEqual(f.calls, {
            session: 0,
            database: 0,
            customer: 0,
            lines: 0
        });
    }
);

test("unrelated AI checkout excluded", async () => {
    const f = fixture();

    f.event.data.object.metadata.system = "ai";
    f.sign();

    const result = await execute(f.input);

    assert.equal(
        result.action,
        "ignore_unrelated_checkout"
    );

    assert.equal(result.lineItemsVerified, false);
    assert.equal(f.calls.lines, 0);
});

test("changed session between reads rejected",
    async () => {
        const f = fixture();

        f.controls.changedSession = true;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 409
        );

        assert.equal(f.calls.lines, 0);
    }
);

test("missing second checkout record rejected",
    async () => {
        const f = fixture();

        f.controls.missingSecondRecord = true;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 409
        );
    }
);

test("purchased price mismatch rejected", async () => {
    const f = fixture();

    f.purchasedLine.price.unit_amount = 501;

    await assert.rejects(
        () => execute(f.input),
        error => error.status === 409
    );
});

test("line retrieval failure prevents verification",
    async () => {
        const f = fixture();

        f.controls.lineFailure = true;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 503
        );
    }
);

for (const [status, paymentStatus, action] of [
    [
        "open",
        "unpaid",
        "await_checkout_completion"
    ],
    [
        "expired",
        "unpaid",
        "reconcile_expired_checkout"
    ],
    [
        "complete",
        "unpaid",
        "await_payment_settlement"
    ],
    [
        "complete",
        "no_payment_required",
        "verify_payment_exemption"
    ]
]) {
    test(`${status} ${paymentStatus} classification`,
        async () => {
            const f = fixture();

            f.session.status = status;
            f.session.payment_status = paymentStatus;

            const result = await execute(f.input);

            assert.equal(result.action, action);
            assert.equal(result.paymentVerified, false);
            assert.equal(
                result.fulfillmentAuthorized,
                false
            );
        }
    );
}

test("additional pricing requires review", async () => {
    const f = fixture();

    f.purchasedLine.amount_discount = 100;
    f.purchasedLine.amount_total = 400;

    f.session.amount_total = 400;
    f.session.total_details.amount_discount = 100;

    const result = await execute(f.input);

    assert.equal(
        result.action,
        "review_additional_pricing"
    );

    assert.equal(result.fulfillmentAuthorized, false);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`recurring ${interval} settlement routing`,
        async () => {
            const f = fixture();

            f.session.mode = "subscription";
            f.record.mode = "subscription";
            f.record.parameters.mode = "subscription";

            const item = f.record.items[0];

            item.billingType = "recurring";
            item.billingInterval = interval;
            item.billingIntervalCount = 1;

            f.purchasedLine.price.type =
                "recurring";

            f.purchasedLine.price.recurring = {
                interval,
                interval_count: 1,
                usage_type: "licensed"
            };

            f.event.data.object.mode =
                "subscription";

            f.sign();

            const result = await execute(f.input);

            assert.equal(
                result.action,
                "verify_recurring_invoice_settlement"
            );

            assert.equal(
                result.fulfillmentAuthorized,
                false
            );
        }
    );
}

test("private payment information remains protected",
    async () => {
        const f = fixture();

        const result = await execute(f.input);

        for (const field of [
            "uid",
            "metadata",
            "stripeCustomerId",
            "parameters",
            "items",
            "lineItems",
            "fingerprint",
            "sessionCompletionToken",
            "rawBody",
            "signature",
            "webhookSecret"
        ]) {
            assert.equal(result[field], undefined);
        }
    }
);

test("payment verification preserves stored records",
    async () => {
        const f = fixture();

        const before = JSON.stringify(f.record);

        await execute(f.input);

        assert.equal(
            JSON.stringify(f.record),
            before
        );
    }
);

test("maintenance blocks integrated verification",
    async () => {
        const f = fixture();

        await assert.rejects(
            () => verifyStripePayment(f.input),
            error => error.status === 503
        );

        assert.equal(f.calls.session, 0);
        assert.equal(f.calls.database, 0);
        assert.equal(f.calls.lines, 0);
    }
);