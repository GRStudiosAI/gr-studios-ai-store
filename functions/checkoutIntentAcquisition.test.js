import test from "node:test";
import assert from "node:assert/strict";

import {
    acquireCheckoutIntent
} from "./checkoutIntentAcquisition.js";

function fixture() {
    const records = new Map();

    let writes = 0;
    let transactions = 0;
    let fail = false;
    let queue = Promise.resolve();

    const db = {
        collection(name) {
            assert.equal(
                name,
                "store_checkout_intents"
            );

            return {
                doc(id) {
                    assert.match(id, /^[a-f0-9]{64}$/);
                    return { id };
                }
            };
        },

        runTransaction(callback) {
            const operation = queue.then(async () => {
                transactions++;

                if (fail) {
                    throw new Error("Mock database failure");
                }

                const pending = [];

                const result = await callback({
                    async get(reference) {
                        return {
                            exists: records.has(reference.id),
                            data: () => records.get(reference.id)
                        };
                    },

                    create(reference, value) {
                        assert.equal(
                            records.has(reference.id),
                            false
                        );

                        pending.push({
                            reference,
                            value
                        });
                    }
                });

                for (const entry of pending) {
                    records.set(
                        entry.reference.id,
                        entry.value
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
        }
    };

    return {
        input,
        records,
        get writes() {
            return writes;
        },
        get transactions() {
            return transactions;
        },
        failDatabase() {
            fail = true;
        }
    };
}

const acquire = acquireCheckoutIntent;

test("creates a persistent prepared intent", async () => {
    const f = fixture();
    const result = await acquire(f.input);

    assert.equal(result.created, true);
    assert.equal(result.status, "prepared");
    assert.equal(f.writes, 1);
    assert.equal(f.records.size, 1);

    const stored = f.records.get(result.intentId);

    assert.equal(stored.uid, f.input.billing.uid);
    assert.equal(stored.subtotal, 500);
    assert.equal(stored.stripeSessionId, null);
    assert.equal(stored.mode, "payment");

    assert.equal(
        stored.parameters.client_reference_id,
        result.intentId
    );

    assert.equal(
        stored.parameters.customer,
        "cus_Test123"
    );

    assert.ok(stored.createdAt);
    assert.ok(stored.updatedAt);
});

test("identical request reuses intent", async () => {
    const f = fixture();

    const first = await acquire(f.input);
    const second = await acquire(f.input);

    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(first.intentId, second.intentId);

    assert.equal(
        first.idempotencyKey,
        second.idempotencyKey
    );

    assert.equal(f.writes, 1);
});

test("concurrent identical requests create one record", async () => {
    const f = fixture();

    const results = await Promise.all(
        Array.from(
            { length: 10 },
            () => acquire(f.input)
        )
    );

    assert.equal(
        results.filter(result => result.created).length,
        1
    );

    assert.equal(f.writes, 1);
    assert.equal(f.records.size, 1);

    assert.equal(
        new Set(results.map(r => r.intentId)).size,
        1
    );
});

test("changed price rejects reused request", async () => {
    const f = fixture();

    await acquire(f.input);

    f.input.verified.catalog.items[0].unitAmount = 700;
    f.input.verified.catalog.subtotal = 700;

    await assert.rejects(
        () => acquire(f.input),
        error => error.status === 409
    );

    assert.equal(f.writes, 1);
});

test("changed quantity rejects reused request", async () => {
    const f = fixture();

    await acquire(f.input);

    f.input.verified.catalog.items[0].quantity = 2;
    f.input.verified.lineItems[0].quantity = 2;
    f.input.verified.catalog.subtotal = 1000;

    await assert.rejects(
        () => acquire(f.input),
        error => error.status === 409
    );

    assert.equal(f.writes, 1);
});

test("changed billing customer rejects reused request", async () => {
    const f = fixture();

    await acquire(f.input);

    f.input.billing.stripeCustomerId = "cus_Other123";

    await assert.rejects(
        () => acquire(f.input),
        error => error.status === 409
    );

    assert.equal(f.writes, 1);
});

test("new request permits a separate purchase", async () => {
    const f = fixture();

    const first = await acquire(f.input);

    f.input.requestId = "different_request_123456";

    const second = await acquire(f.input);

    assert.notEqual(first.intentId, second.intentId);
    assert.equal(f.writes, 2);
});

test("different customers have isolated intents", async () => {
    const f = fixture();

    const first = await acquire(f.input);

    f.input.billing.uid = "another_customer";
    f.input.billing.stripeCustomerId = "cus_Other123";

    const second = await acquire(f.input);

    assert.notEqual(first.intentId, second.intentId);
    assert.equal(f.writes, 2);
});

test("live and test environments remain isolated", async () => {
    const f = fixture();

    const first = await acquire(f.input);

    f.input.expectedLiveMode = true;

    const second = await acquire(f.input);

    assert.notEqual(first.intentId, second.intentId);
    assert.equal(f.writes, 2);
});

for (const interval of [
    "day",
    "week",
    "month",
    "year"
]) {
    test(`persists recurring ${interval} product`, async () => {
        const f = fixture();
        const item = f.input.verified.catalog.items[0];

        item.billingType = "recurring";
        item.billingInterval = interval;
        item.billingIntervalCount = 1;

        f.input.verified.catalog.mode = "subscription";

        const result = await acquire(f.input);
        const stored = f.records.get(result.intentId);

        assert.equal(stored.mode, "subscription");
        assert.equal(
            stored.items[0].billingInterval,
            interval
        );

        assert.equal(
            stored.parameters.subscription_data.metadata
                .checkoutIntentId,
            result.intentId
        );
    });
}

test("mixed cart preserves both billing types", async () => {
    const f = fixture();

    const catalog = f.input.verified.catalog;

    catalog.kind = "cart";
    catalog.mode = "subscription";

    catalog.items.push({
        ...catalog.items[0],
        itemId: "product_recurring",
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

    const result = await acquire(f.input);
    const stored = f.records.get(result.intentId);

    assert.equal(stored.items.length, 2);
    assert.equal(stored.items[0].billingType, "one_time");
    assert.equal(stored.items[1].billingType, "recurring");
});

for (const status of [
    "creating",
    "session_created",
    "completed",
    "expired",
    "failed",
    "unknown"
]) {
    test(`does not overwrite ${status} intent`, async () => {
        const f = fixture();

        const first = await acquire(f.input);

        f.records.get(first.intentId).status = status;

        await assert.rejects(
            () => acquire(f.input),
            error => error.status === 409
        );

        assert.equal(f.writes, 1);
    });
}

test("does not overwrite an attached Stripe session", async () => {
    const f = fixture();

    const first = await acquire(f.input);

    f.records.get(first.intentId).stripeSessionId =
        "cs_test_existing";

    await assert.rejects(
        () => acquire(f.input),
        error => error.status === 409
    );

    assert.equal(f.writes, 1);
});

test("rejects inconsistent stored ownership", async () => {
    const f = fixture();

    const first = await acquire(f.input);

    f.records.get(first.intentId).uid = "another_customer";

    await assert.rejects(
        () => acquire(f.input),
        error => error.status === 409
    );
});

test("rejects inconsistent stored fingerprint", async () => {
    const f = fixture();

    const first = await acquire(f.input);

    f.records.get(first.intentId).fingerprint =
        "invalid";

    await assert.rejects(
        () => acquire(f.input),
        error => error.status === 409
    );
});

test("invalid request never reaches database", async () => {
    const f = fixture();

    f.input.requestId = "invalid";

    await assert.rejects(
        () => acquire(f.input)
    );

    assert.equal(f.transactions, 0);
    assert.equal(f.writes, 0);
});

test("database failure returns controlled error", async () => {
    const f = fixture();

    f.failDatabase();

    await assert.rejects(
        () => acquire(f.input),
        error => error.status === 503
    );

    assert.equal(f.writes, 0);
});

test("private fulfillment URLs are not persisted", async () => {
    const f = fixture();

    f.input.verified.catalog.items[0].downloadUrl =
        "https://example.com/private-download";

    const result = await acquire(f.input);

    assert.equal(
        JSON.stringify(
            f.records.get(result.intentId)
        ).includes("private-download"),
        false
    );
});

test("membership requests are rejected before database access", async () => {
    const f = fixture();

    f.input.verified.catalog.items[0].kind =
        "subscription";

    await assert.rejects(
        () => acquire(f.input)
    );

    assert.equal(f.transactions, 0);
});

test("donation requests are rejected before database access", async () => {
    const f = fixture();

    f.input.verified.catalog.items[0].kind =
        "donation";

    await assert.rejects(
        () => acquire(f.input)
    );

    assert.equal(f.transactions, 0);
});

test("returned intent identity is immutable", async () => {
    const f = fixture();

    assert.equal(
        Object.isFrozen(await acquire(f.input)),
        true
    );
});