import test from "node:test";
import assert from "node:assert/strict";

import {
    executeCheckoutSessionCreation,
    createCheckoutSession
} from "./checkoutSessionCreation.js";

function fixture() {
    const records = new Map();

    let writes = 0;
    let transactions = 0;
    let stripeCalls = 0;
    let queue = Promise.resolve();

    const controls = {
        stripeFailure: false,
        completionFailure: false,
        invalidSession: false
    };

    const db = {
        collection(name) {
            assert.equal(
                name,
                "store_checkout_intents"
            );

            return {
                doc(id) {
                    return { id };
                }
            };
        },

        runTransaction(callback) {
            const operation = queue.then(async () => {
                transactions++;

                if (
                    controls.completionFailure &&
                    stripeCalls > 0
                ) {
                    throw new Error(
                        "Private database failure"
                    );
                }

                const pending = [];

                const result = await callback({
                    async get(reference) {
                        return {
                            exists: records.has(reference.id),
                            data: () =>
                                records.get(reference.id)
                        };
                    },

                    create(reference, data) {
                        assert.equal(
                            records.has(reference.id),
                            false
                        );

                        pending.push({
                            reference,
                            data
                        });
                    },

                    update(reference, data) {
                        assert.equal(
                            records.has(reference.id),
                            true
                        );

                        pending.push({
                            reference,
                            data: {
                                ...records.get(reference.id),
                                ...data
                            }
                        });
                    }
                });

                for (const entry of pending) {
                    records.set(
                        entry.reference.id,
                        entry.data
                    );

                    writes++;
                }

                return result;
            });

            queue = operation.catch(() => {});

            return operation;
        }
    };

    const item = {
        kind: "product",
        itemId: "product_test",
        name: "Test product",
        category: "Music",
        quantity: 1,
        unitAmount: 500,
        currency: "usd",
        billingType: "one_time",
        billingInterval: null,
        billingIntervalCount: null,
        stripeProductId: "prod_Test123",
        stripePriceId: "price_Test123",
        hasDownload: true,
        storageCapacityGB: null,
        requiresShipping: false
    };

    const input = {
        db,
        requestId: "request_test_123456789",
        expectedLiveMode: false,

        billing: {
            uid: "customer_test",
            stripeCustomerId: "cus_Test123"
        },

        verified: {
            catalog: {
                kind: "product",
                mode: "payment",
                currency: "usd",
                subtotal: 500,
                items: [item],
                requiresShipping: false,
                successUrl:
                    "https://store.grstudios.shop/?checkout=success",
                cancelUrl:
                    "https://store.grstudios.shop/"
            },

            lineItems: [{
                price: "price_Test123",
                quantity: 1
            }]
        },

        stripe: {
            checkout: {
                sessions: {
                    async create(parameters, options) {
                        stripeCalls++;

                        const record = records.get(
                            parameters.client_reference_id
                        );

                        assert.equal(
                            record.status,
                            "creating"
                        );

                        assert.ok(
                            record.sessionLockToken
                        );

                        assert.equal(
                            options.idempotencyKey,
                            record.idempotencyKey
                        );

                        assert.deepEqual(
                            parameters,
                            record.parameters
                        );

                        if (controls.stripeFailure) {
                            throw new Error(
                                "Private Stripe failure"
                            );
                        }

                        const prefix =
                            input.expectedLiveMode
                                ? "cs_live_"
                                : "cs_test_";

                        const id =
                            prefix + "Example" + stripeCalls;

                        return {
                            object: "checkout.session",
                            id,
                            livemode:
                                input.expectedLiveMode,
                            status: "open",
                            customer:
                                controls.invalidSession
                                    ? "cus_Wrong123"
                                    : parameters.customer,
                            client_reference_id:
                                parameters.client_reference_id,
                            metadata:
                                parameters.metadata,
                            mode: parameters.mode,
                            currency: "usd",
                            amount_subtotal:
                                record.subtotal,
                            expires_at:
                                Math.floor(Date.now() / 1000)
                                + 1800,
                            url:
                                "https://checkout.stripe.com/c/pay/"
                                + id
                        };
                    }
                }
            }
        }
    };

    return {
        input,
        controls,
        records,

        get record() {
            return [...records.values()][0];
        },

        get writes() {
            return writes;
        },

        get transactions() {
            return transactions;
        },

        get stripeCalls() {
            return stripeCalls;
        }
    };
}

const execute = executeCheckoutSessionCreation;

test("one-time checkout completes all three transactions",
    async () => {
        const f = fixture();

        const result = await execute(f.input);

        assert.equal(
            result.status,
            "session_created"
        );

        assert.equal(
            f.record.status,
            "session_created"
        );

        assert.equal(f.writes, 3);
        assert.equal(f.stripeCalls, 1);

        assert.equal(
            result.stripeSessionId,
            f.record.stripeSessionId
        );

        assert.match(
            result.url,
            /^https:\/\/checkout\.stripe\.com\//
        );

        assert.equal(
            f.record.sessionLockToken,
            null
        );
    }
);

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`recurring ${interval} checkout`, async () => {
        const f = fixture();
        const catalog = f.input.verified.catalog;
        const item = catalog.items[0];

        item.billingType = "recurring";
        item.billingInterval = interval;
        item.billingIntervalCount = 1;

        catalog.mode = "subscription";

        await execute(f.input);

        assert.equal(
            f.record.mode,
            "subscription"
        );

        assert.equal(
            f.record.items[0].billingInterval,
            interval
        );

        assert.equal(f.stripeCalls, 1);
        assert.equal(f.writes, 3);
    });
}

test("mixed product checkout", async () => {
    const f = fixture();
    const catalog = f.input.verified.catalog;

    catalog.kind = "cart";
    catalog.mode = "subscription";

    catalog.items.push({
        ...catalog.items[0],
        itemId: "product_second",
        stripeProductId: "prod_Other123",
        stripePriceId: "price_Other123",
        billingType: "recurring",
        billingInterval: "month",
        billingIntervalCount: 1
    });

    f.input.verified.lineItems.push({
        price: "price_Other123",
        quantity: 1
    });

    catalog.subtotal = 1000;

    await execute(f.input);

    assert.equal(f.record.items.length, 2);
    assert.equal(f.record.mode, "subscription");
    assert.equal(f.stripeCalls, 1);
});

test("concurrent requests create only one Stripe session",
    async () => {
        const f = fixture();

        const results = await Promise.allSettled(
            Array.from(
                { length: 20 },
                () => execute(f.input)
            )
        );

        assert.equal(
            results.filter(
                result => result.status === "fulfilled"
            ).length,
            1
        );

        assert.equal(f.stripeCalls, 1);
        assert.equal(f.writes, 3);
    }
);

test("completed request cannot create another session",
    async () => {
        const f = fixture();

        await execute(f.input);

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 409
        );

        assert.equal(f.stripeCalls, 1);
    }
);

test("separate request permits separate checkout",
    async () => {
        const f = fixture();

        const first = await execute(f.input);

        f.input.requestId =
            "another_request_123456";

        const second = await execute(f.input);

        assert.notEqual(
            first.intentId,
            second.intentId
        );

        assert.equal(f.records.size, 2);
        assert.equal(f.stripeCalls, 2);
    }
);

test("uncertain Stripe failure preserves lock",
    async () => {
        const f = fixture();

        f.controls.stripeFailure = true;

        await assert.rejects(
            () => execute(f.input),
            error =>
                error.status === 503 &&
                !error.message.includes(
                    "Private Stripe failure"
                )
        );

        assert.equal(f.record.status, "creating");
        assert.ok(f.record.sessionLockToken);
        assert.equal(f.record.stripeSessionId, null);
        assert.equal(f.writes, 2);
        assert.equal(f.stripeCalls, 1);

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 409
        );

        assert.equal(f.stripeCalls, 1);
    }
);

test("completion failure preserves uncertain intent",
    async () => {
        const f = fixture();

        f.controls.completionFailure = true;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 503
        );

        assert.equal(f.record.status, "creating");
        assert.equal(f.stripeCalls, 1);
        assert.equal(f.writes, 2);

        f.controls.completionFailure = false;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 409
        );

        assert.equal(f.stripeCalls, 1);
    }
);

test("invalid Stripe response cannot complete intent",
    async () => {
        const f = fixture();

        f.controls.invalidSession = true;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 409
        );

        assert.equal(f.record.status, "creating");
        assert.equal(f.record.stripeSessionId, null);
        assert.equal(f.writes, 2);
    }
);

test("invalid request never reaches external connections",
    async () => {
        const f = fixture();

        f.input.requestId = "invalid";

        await assert.rejects(
            () => execute(f.input)
        );

        assert.equal(f.transactions, 0);
        assert.equal(f.stripeCalls, 0);
    }
);

for (const kind of [
    "donation",
    "subscription",
    "membership"
]) {
    test(`rejects ${kind} checkout`, async () => {
        const f = fixture();

        f.input.verified.catalog.items[0].kind =
            kind;

        await assert.rejects(
            () => execute(f.input)
        );

        assert.equal(f.transactions, 0);
        assert.equal(f.stripeCalls, 0);
    });
}

test("shipping checkout remains unavailable",
    async () => {
        const f = fixture();

        f.input.verified.catalog.requiresShipping =
            true;

        f.input.verified.catalog.items[0]
            .requiresShipping = true;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 503
        );

        assert.equal(f.transactions, 0);
        assert.equal(f.stripeCalls, 0);
    }
);

test("missing Stripe connection fails before writes",
    async () => {
        const f = fixture();

        delete f.input.stripe;

        await assert.rejects(
            () => execute(f.input),
            error => error.status === 503
        );

        assert.equal(f.transactions, 0);
    }
);

test("session URL is not persisted", async () => {
    const f = fixture();

    const result = await execute(f.input);

    assert.equal(
        JSON.stringify(f.record).includes(
            result.url
        ),
        false
    );
});

test("private checkout identity is not exposed",
    async () => {
        const f = fixture();

        const result = await execute(f.input);

        assert.deepEqual(
            Object.keys(result).sort(),
            [
                "intentId",
                "status",
                "stripeSessionId",
                "url"
            ]
        );

        assert.ok(Object.isFrozen(result));
    }
);

test("live environment identity remains isolated",
    async () => {
        const f = fixture();

        f.input.expectedLiveMode = true;

        const result = await execute(f.input);

        assert.match(
            result.stripeSessionId,
            /^cs_live_/
        );

        assert.equal(
            f.record.expectedLiveMode,
            true
        );
    }
);

test("maintenance gate blocks actual checkout entry",
    async () => {
        const f = fixture();

        await assert.rejects(
            () => createCheckoutSession(f.input),
            error => error.status === 503
        );

        assert.equal(f.transactions, 0);
        assert.equal(f.stripeCalls, 0);
        assert.equal(f.writes, 0);
    }
);