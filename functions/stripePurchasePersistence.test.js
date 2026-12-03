import test from "node:test";
import assert from "node:assert/strict";

import {
    executePaymentIdentityAcquisition
} from "./stripePaymentIdentityAcquisition.js";

import {
    preparePurchaseRecords,
    executePurchasePersistence,
    persistPurchases
} from "./stripePurchasePersistence.js";

function mockDatabase() {
    const records = new Map();
    let queue = Promise.resolve();

    const db = {
        collection(name) {
            return {
                doc(id) {
                    return `${name}/${id}`;
                },

                where(field, operator, value) {
                    assert.equal(operator, "==");

                    return {
                        query: true,
                        collection: name,
                        field,
                        value
                    };
                }
            };
        },

        runTransaction(callback) {
            const operation = queue.then(async () => {
                const pending = new Map();
                let writing = false;

                const result = await callback({
                    async get(reference) {
                        assert.equal(writing, false);

                        if (reference?.query === true) {
                            const docs = [...records.entries()]
                                .filter(([key, data]) =>
                                    key.startsWith(
                                        `${reference.collection}/`
                                    ) &&
                                    data?.[reference.field] ===
                                        reference.value
                                )
                                .map(([key, data]) => ({
                                    id: key.slice(
                                        reference.collection.length + 1
                                    ),
                                    exists: true,
                                    data: () => data
                                }));

                            return {
                                docs,
                                empty: docs.length === 0,
                                size: docs.length
                            };
                        }

                        return {
                            exists: records.has(reference),
                            data: () => records.get(reference)
                        };
                    },

                    create(reference, data) {
                        writing = true;

                        assert.equal(records.has(reference), false);
                        assert.equal(pending.has(reference), false);

                        pending.set(reference, data);
                    }
                });

                for (const [key, value] of pending) {
                    records.set(key, value);
                }

                return result;
            });

            queue = operation.catch(() => {});

            return operation;
        }
    };

    return { db, records };
}

async function setup(kind = "one_time") {
    const f = mockDatabase();

    const recurring = kind !== "one_time";

    const item = {
        itemId: "product-1",
        name: "Example product",
        category: "Music",
        quantity: 1,
        unitAmount: 1999,
        currency: "usd",
        billingType: recurring ? "recurring" : "one_time",
        billingInterval: recurring ? "month" : null,
        billingIntervalCount: recurring ? 1 : null,
        stripeProductId: "prod_Example1",
        stripePriceId: "price_Example1",
        hasDownload: false,
        storageCapacityGB: null,
        requiresShipping: false
    };

    const items = [item];

    if (kind === "mixed") {
        items.push({
            ...item,
            itemId: "product-2",
            stripeProductId: "prod_Example2",
            stripePriceId: "price_Example2",
            billingType: "one_time",
            billingInterval: null,
            billingIntervalCount: null,
            unitAmount: 500
        });
    }

    const subtotal = items.reduce(
        (sum, value) => sum + value.unitAmount * value.quantity,
        0
    );

    const settlement = {
        action: recurring
            ? "verify_persistent_payment_identity"
            : "prepare_transactional_fulfillment",
        livemode: true,
        mode: recurring ? "subscription" : "payment",
        intentId: "a".repeat(64),
        stripeSessionId: "cs_live_Synthetic123",
        stripePaymentIntentId: "pi_Synthetic123",
        stripeChargeId: "ch_Synthetic123",
        stripeInvoiceId: recurring ? "in_Synthetic123" : null,
        stripeSubscriptionId: recurring ? "sub_Synthetic123" : null,
        currency: "usd",
        subtotal,
        total: subtotal,
        amountReceived: subtotal,
        sessionStatus: "complete",
        paymentStatus: "paid",
        ownershipVerified: true,
        lineItemsVerified: true,
        settlementVerified: true,
        paymentVerified: true,
        fulfillmentAuthorized: false
    };

    const checkout = {
        version: 1,
        status: "session_created",
        uid: "customer-test",
        intentId: settlement.intentId,
        stripeSessionId: settlement.stripeSessionId,
        expectedLiveMode: true,
        mode: settlement.mode,
        currency: "usd",
        subtotal,
        sessionLockToken: null,
        sessionLockAcquiredAt: null,
        requiresShipping: false,
        items,
        parameters: {
            line_items: items.map(value => ({
                price: value.stripePriceId,
                quantity: value.quantity
            }))
        }
    };

    const checkoutKey =
        `store_checkout_intents/${checkout.intentId}`;

    f.records.set(checkoutKey, checkout);

    const identity = await executePaymentIdentityAcquisition({
        db: f.db,
        settlement,
        expectedLiveMode: true
    });

    const persistence = {
        ...settlement,
        ...identity,
        action: "prepare_purchase_persistence"
    };

    return {
        ...f,
        checkout,
        checkoutKey,
        persistence,
        input: {
            db: f.db,
            persistence,
            expectedLiveMode: true
        }
    };
}

function purchases(f) {
    return [...f.records.entries()].filter(
        ([key]) => key.startsWith("purchases/")
    );
}

for (const kind of ["one_time", "recurring", "mixed"]) {
    test(`${kind} purchases persist atomically`, async () => {
        const f = await setup(kind);
        const result = await executePurchasePersistence(f.input);

        assert.equal(result.purchasesCreated, true);
        assert.equal(result.purchasePersistenceCompleted, true);
        assert.equal(result.fulfillmentAuthorized, false);

        assert.equal(
            result.purchaseCount,
            kind === "mixed" ? 2 : 1
        );

        const stored = purchases(f).map(([, value]) => value);

        assert.equal(
            stored.reduce((sum, value) => sum + value.amountMinor, 0),
            f.checkout.subtotal
        );

        assert.equal(stored[0].amount, 19.99);
        assert.equal(stored[0].type, "product");
        assert.equal(stored[0].status, "completed");
        assert.equal(stored[0].fulfillmentStatus, "pending");
        assert.equal(stored[0].userId, "customer-test");
        assert.ok(stored[0].createdAt);
    });
}

test("duplicate delivery creates no additional purchases", async () => {
    const f = await setup("mixed");

    const first = await executePurchasePersistence(f.input);

    f.persistence.action = "reconcile_registered_payment";

    const second = await executePurchasePersistence(f.input);

    assert.deepEqual(first.purchaseIds, second.purchaseIds);
    assert.equal(second.duplicatePurchase, true);
    assert.equal(second.purchasesCreated, false);
    assert.equal(purchases(f).length, 2);
});

test("twenty concurrent deliveries create one cart", async () => {
    const f = await setup("mixed");

    const results = await Promise.all(
        Array.from({ length: 20 }, () =>
            executePurchasePersistence(f.input)
        )
    );

    assert.equal(
        results.filter(value => value.purchasesCreated).length,
        1
    );

    assert.equal(
        results.filter(value => value.duplicatePurchase).length,
        19
    );

    assert.equal(purchases(f).length, 2);
});

test("partial purchase records require reconciliation", async () => {
    const f = await setup("mixed");

    await executePurchasePersistence(f.input);

    f.records.delete(purchases(f)[0][0]);

    await assert.rejects(
        () => executePurchasePersistence(f.input),
        error => error.status === 409
    );

    assert.equal(purchases(f).length, 1);
});

test("changed purchase amount is rejected", async () => {
    const f = await setup();

    await executePurchasePersistence(f.input);

    const [key, value] = purchases(f)[0];

    f.records.set(key, {
        ...value,
        amountMinor: 1
    });

    await assert.rejects(
        () => executePurchasePersistence(f.input),
        error => error.status === 409
    );
});

test("missing identity record is rejected", async () => {
    const f = await setup();

    const key = [...f.records.keys()].find(
        value => value.startsWith("store_payment_events/")
    );

    f.records.delete(key);

    await assert.rejects(
        () => executePurchasePersistence(f.input),
        error => error.status === 409
    );

    assert.equal(purchases(f).length, 0);
});

test("conflicting identity is rejected", async () => {
    const f = await setup();

    const key = [...f.records.keys()].find(
        value => value.startsWith("store_payment_events/")
    );

    f.records.set(key, {
        ...f.records.get(key),
        fingerprint: "invalid"
    });

    await assert.rejects(
        () => executePurchasePersistence(f.input),
        error => error.status === 409
    );

    assert.equal(purchases(f).length, 0);
});

for (const [field, value] of [
    ["category", "Membership"],
    ["category", "Donations"],
    ["category", "AI"],
    ["quantity", 0],
    ["quantity", 100],
    ["unitAmount", 0],
    ["unitAmount", 1.5],
    ["currency", "eur"],
    ["billingType", "membership"],
    ["stripePriceId", "invalid"],
    ["stripeProductId", "invalid"],
    ["name", ""],
    ["hasDownload", "true"],
    ["requiresShipping", true]
]) {
    test(`rejects invalid item ${field}: ${value}`, async () => {
        const f = await setup();

        f.checkout.items[0][field] = value;

        await assert.rejects(
            () => executePurchasePersistence(f.input),
            error => error.status === 409
        );

        assert.equal(purchases(f).length, 0);
    });
}

test("historical purchases remain unchanged", async () => {
    const f = await setup();

    const historical = {
        amount: 5.99,
        type: "subscription",
        status: "completed",
        userId: "historical-customer"
    };

    f.records.set("purchases/historical-1", historical);

    await executePurchasePersistence(f.input);

    assert.deepEqual(
        f.records.get("purchases/historical-1"),
        historical
    );
});

test("checkout and payment identities remain unchanged", async () => {
    const f = await setup();

    const before = [...f.records.entries()];

    await executePurchasePersistence(f.input);

    for (const [key, value] of before) {
        assert.deepEqual(f.records.get(key), value);
    }
});

test("private download URLs are not persisted", async () => {
    const f = await setup();

    f.checkout.items[0].downloadUrl =
        "https://example.invalid/private";

    f.persistence.webhookSecret = "synthetic-secret";

    await executePurchasePersistence(f.input);

    const record = purchases(f)[0][1];

    assert.equal(record.downloadUrl, undefined);
    assert.equal(record.webhookSecret, undefined);
});

test("test mode cannot write customer purchase history", async () => {
    const f = await setup();

    await assert.rejects(
        () => executePurchasePersistence({
            ...f.input,
            expectedLiveMode: false
        }),
        error => error.status === 409
    );

    assert.equal(purchases(f).length, 0);
});

test("maintenance blocks purchase persistence", async () => {
    const f = await setup();

    await assert.rejects(
        () => persistPurchases(f.input),
        error => error.status === 503
    );

    assert.equal(purchases(f).length, 0);
});

test("unverified settlement is rejected", async () => {
    const f = await setup();

    f.persistence.paymentVerified = false;

    await assert.rejects(
        () => executePurchasePersistence(f.input),
        error => error.status === 409
    );

    assert.equal(purchases(f).length, 0);
});

test("database failure returns a sanitized error", async () => {
    const f = await setup();

    f.db.runTransaction = async () => {
        throw new Error("Private database details");
    };

    await assert.rejects(
        () => executePurchasePersistence(f.input),
        error => error.status === 503 &&
            !error.message.includes("Private database details")
    );

    assert.equal(purchases(f).length, 0);
});

test("purchase preparation is immutable", async () => {
    const f = await setup();

    const result = preparePurchaseRecords({
        checkout: f.checkout,
        persistence: f.persistence,
        expectedLiveMode: true
    });

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.records));
    assert.ok(Object.isFrozen(result.records[0]));
});

for (const [field, identityField, kind] of [
    ["transactionId", "stripePaymentIntentId", "one_time"],
    ["transactionId", "stripeChargeId", "one_time"],
    ["transactionId", "stripeSessionId", "one_time"],
    ["transactionId", "stripeInvoiceId", "recurring"],
    ["stripePaymentIntentId", "stripePaymentIntentId", "one_time"],
    ["stripeChargeId", "stripeChargeId", "one_time"],
    ["stripeSessionId", "stripeSessionId", "one_time"],
    ["stripeInvoiceId", "stripeInvoiceId", "recurring"]
]) {
    test(
        `historical ${field}/${identityField} prevents duplicate purchase`,
        async () => {
            const f = await setup(kind);

            const historical = {
                userId: f.checkout.uid,
                productId: f.checkout.items[0].itemId,
                amount: 19.99,
                currency: "usd",
                status: "completed",
                [field]: f.persistence[identityField]
            };

            f.records.set("purchases/legacy-record", historical);

            const before = structuredClone(historical);

            await assert.rejects(
                () => executePurchasePersistence(f.input),
                error => error.status === 409
            );

            assert.equal(purchases(f).length, 1);

            assert.deepEqual(
                f.records.get("purchases/legacy-record"),
                before
            );
        }
    );
}

test("conflicting historical customer requires reconciliation",
    async () => {
        const f = await setup();

        f.records.set("purchases/legacy-conflict", {
            userId: "another-customer",
            transactionId: f.persistence.stripePaymentIntentId
        });

        await assert.rejects(
            () => executePurchasePersistence(f.input),
            error => error.status === 409
        );

        assert.equal(purchases(f).length, 1);
    }
);

test("partial historical mixed cart prevents all new writes",
    async () => {
        const f = await setup("mixed");

        f.records.set("purchases/legacy-partial", {
            userId: f.checkout.uid,
            productId: f.checkout.items[0].itemId,
            transactionId: f.persistence.stripePaymentIntentId
        });

        await assert.rejects(
            () => executePurchasePersistence(f.input),
            error => error.status === 409
        );

        assert.equal(purchases(f).length, 1);
    }
);

test("unrelated historical purchase remains unchanged",
    async () => {
        const f = await setup();

        const historical = {
            userId: f.checkout.uid,
            transactionId: "pi_Unrelated123",
            amount: 9.99
        };

        f.records.set("purchases/unrelated", historical);

        const before = structuredClone(historical);

        const result = await executePurchasePersistence(f.input);

        assert.equal(result.purchasesCreated, true);
        assert.equal(purchases(f).length, 2);

        assert.deepEqual(
            f.records.get("purchases/unrelated"),
            before
        );
    }
);

test("historical query failure prevents purchase creation",
    async () => {
        const f = await setup();

        const original = f.db.runTransaction.bind(f.db);

        f.db.runTransaction = callback =>
            original(transaction =>
                callback({
                    ...transaction,

                    async get(reference) {
                        if (reference?.query === true) {
                            throw new Error("Private database error");
                        }

                        return transaction.get(reference);
                    }
                })
            );

        await assert.rejects(
            () => executePurchasePersistence(f.input),
            error =>
                error.status === 503 &&
                !error.message.includes("Private database error")
        );

        assert.equal(purchases(f).length, 0);
    }
);

test("concurrent historical deliveries cannot duplicate records",
    async () => {
        const f = await setup("mixed");

        f.records.set("purchases/legacy-concurrent", {
            userId: f.checkout.uid,
            transactionId: f.persistence.stripePaymentIntentId
        });

        const results = await Promise.allSettled(
            Array.from(
                { length: 20 },
                () => executePurchasePersistence(f.input)
            )
        );

        assert.ok(results.every(result =>
            result.status === "rejected" &&
            result.reason.status === 409
        ));

        assert.equal(purchases(f).length, 1);
    }
);
