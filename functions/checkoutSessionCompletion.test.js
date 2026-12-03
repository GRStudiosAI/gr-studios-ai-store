import test from "node:test";
import assert from "node:assert/strict";

import {
    completeCheckoutSessionLock
} from "./checkoutSessionCompletion.js";

function fixture() {
    const intentId = "a".repeat(64);

    const lock = {
        version: 1,
        intentId,
        fingerprint: "b".repeat(64),
        uid: "customer_test",
        stripeCustomerId: "cus_Test123",
        expectedLiveMode: false,
        idempotencyKey:
            `store-checkout-v1-${intentId}`,
        status: "creating",
        lockToken:
            "12345678-1234-4234-8234-123456789abc"
    };

    let record = {
        version: lock.version,
        intentId: lock.intentId,
        fingerprint: lock.fingerprint,
        uid: lock.uid,
        stripeCustomerId: lock.stripeCustomerId,
        expectedLiveMode: lock.expectedLiveMode,
        idempotencyKey: lock.idempotencyKey,
        status: "creating",
        sessionLockToken: lock.lockToken,
        sessionLockAcquiredAt: new Date(),
        stripeSessionId: null,
        mode: "payment",
        currency: "usd",
        subtotal: 500,
        items: [{
            itemId: "product_test",
            billingType: "one_time"
        }]
    };

    const session = {
        object: "checkout.session",
        id: "cs_test_Example123",
        livemode: false,
        status: "open",
        customer: lock.stripeCustomerId,
        client_reference_id: intentId,
        mode: "payment",
        currency: "usd",
        amount_subtotal: 500,
        expires_at:
            Math.floor(Date.now() / 1000) + 1800,
        url:
            "https://checkout.stripe.com/c/pay/cs_test_Example123",
        metadata: {
            system: "store",
            uid: lock.uid,
            checkoutIntentId: intentId
        }
    };

    let writes = 0;
    let transactions = 0;
    let failure = false;
    let queue = Promise.resolve();

    const db = {
        collection(name) {
            assert.equal(
                name,
                "store_checkout_intents"
            );

            return {
                doc(id) {
                    assert.equal(id, intentId);
                    return { id };
                }
            };
        },

        runTransaction(callback) {
            const operation = queue.then(async () => {
                transactions++;

                if (failure) {
                    throw new Error(
                        "Private database failure"
                    );
                }

                let pending;

                const result = await callback({
                    async get() {
                        return {
                            exists: record !== undefined,
                            data: () => record
                        };
                    },

                    update(reference, changes) {
                        assert.equal(
                            reference.id,
                            intentId
                        );

                        pending = changes;
                    }
                });

                if (pending) {
                    record = {
                        ...record,
                        ...pending
                    };

                    writes++;
                }

                return result;
            });

            queue = operation.catch(() => {});

            return operation;
        }
    };

    return {
        input: { db, lock, session },

        get record() {
            return record;
        },

        get writes() {
            return writes;
        },

        get transactions() {
            return transactions;
        },

        removeRecord() {
            record = undefined;
        },

        failDatabase() {
            failure = true;
        }
    };
}

const complete = completeCheckoutSessionLock;

async function reject(f, status = 409) {
    await assert.rejects(
        () => complete(f.input),
        error => error.status === status
    );
}

test("correct owner completes checkout lock", async () => {
    const f = fixture();
    const result = await complete(f.input);

    assert.equal(result.completed, true);
    assert.equal(result.status, "session_created");
    assert.equal(f.record.status, "session_created");
    assert.equal(f.record.sessionLockToken, null);
    assert.equal(f.record.sessionLockAcquiredAt, null);

    assert.equal(
        f.record.stripeSessionId,
        f.input.session.id
    );

    assert.equal(
        f.record.sessionCompletionToken,
        f.input.lock.lockToken
    );

    assert.ok(f.record.sessionCreatedAt);
    assert.ok(f.record.updatedAt);
    assert.equal(f.writes, 1);
});

test("identical completion is idempotent", async () => {
    const f = fixture();

    const first = await complete(f.input);
    const second = await complete(f.input);

    assert.equal(first.completed, true);
    assert.equal(second.completed, false);
    assert.equal(f.writes, 1);
});

test("concurrent completions perform one write", async () => {
    const f = fixture();

    const results = await Promise.all(
        Array.from(
            { length: 20 },
            () => complete(f.input)
        )
    );

    assert.equal(
        results.filter(r => r.completed).length,
        1
    );

    assert.equal(f.writes, 1);
});

test("different lock owner cannot complete", async () => {
    const f = fixture();

    f.input.lock.lockToken =
        "87654321-1234-4234-8234-123456789abc";

    await reject(f);

    assert.equal(f.writes, 0);
});

test("different owner cannot replay completion", async () => {
    const f = fixture();

    await complete(f.input);

    f.input.lock.lockToken =
        "87654321-1234-4234-8234-123456789abc";

    await reject(f);

    assert.equal(f.writes, 1);
});

test("existing session cannot be replaced", async () => {
    const f = fixture();

    await complete(f.input);

    f.input.session.id = "cs_test_Other123";

    await reject(f);

    assert.equal(f.writes, 1);
});

test("missing intent is rejected", async () => {
    const f = fixture();

    f.removeRecord();

    await reject(f);

    assert.equal(f.writes, 0);
});

test("missing lock timestamp is rejected", async () => {
    const f = fixture();

    f.record.sessionLockAcquiredAt = null;

    await reject(f);

    assert.equal(f.writes, 0);
});

for (const status of [
    "prepared",
    "completed",
    "expired",
    "failed",
    "unknown"
]) {
    test(`rejects stored status ${status}`, async () => {
        const f = fixture();

        f.record.status = status;

        await reject(f);

        assert.equal(f.writes, 0);
    });
}

for (const [field, value] of [
    ["version", 2],
    ["intentId", "c".repeat(64)],
    ["fingerprint", "c".repeat(64)],
    ["uid", "another_customer"],
    ["stripeCustomerId", "cus_Other123"],
    ["expectedLiveMode", true],
    ["idempotencyKey", "incorrect-key"],
    ["subtotal", 700],
    ["currency", "eur"],
    ["mode", "subscription"]
]) {
    test(`rejects stored ${field} mismatch`, async () => {
        const f = fixture();

        f.record[field] = value;

        await reject(f);

        assert.equal(f.writes, 0);
    });
}

for (const [field, value] of [
    ["object", "payment_intent"],
    ["id", "invalid"],
    ["id", "cs_live_Example123"],
    ["livemode", true],
    ["status", "complete"],
    ["status", "expired"],
    ["customer", "cus_Other123"],
    ["client_reference_id", "wrong"],
    ["currency", "eur"],
    ["amount_subtotal", -500],
    ["expires_at", 1],
    ["mode", "invalid"],
    ["url", "https://example.com/checkout"],
    ["url", "http://checkout.stripe.com/c/pay/test"],
    ["url", "https://checkout.stripe.com.evil.test/c/pay/test"],
    ["url", "https://checkout.stripe.com/invalid"],
    ["url", null]
]) {
    test(`rejects invalid session ${field}`, async () => {
        const f = fixture();

        f.input.session[field] = value;

        await reject(f);

        assert.equal(f.transactions, 0);
        assert.equal(f.writes, 0);
    });
}

for (const [field, value] of [
    ["system", "ai"],
    ["uid", "another_customer"],
    ["checkoutIntentId", "incorrect"]
]) {
    test(`rejects session metadata ${field}`, async () => {
        const f = fixture();

        f.input.session.metadata[field] = value;

        await reject(f);

        assert.equal(f.transactions, 0);
    });
}

test("rejects invalid lock before database access", async () => {
    const f = fixture();

    f.input.lock.lockToken = "invalid";

    await reject(f);

    assert.equal(f.transactions, 0);
});

test("recurring product checkout completes", async () => {
    const f = fixture();

    f.record.mode = "subscription";
    f.record.items[0].billingType = "recurring";
    f.input.session.mode = "subscription";

    const result = await complete(f.input);

    assert.equal(result.completed, true);
    assert.equal(f.record.mode, "subscription");

    assert.equal(
        f.record.items[0].billingType,
        "recurring"
    );
});

test("live environment remains isolated", async () => {
    const f = fixture();

    f.input.lock.expectedLiveMode = true;
    f.record.expectedLiveMode = true;
    f.input.session.livemode = true;
    f.input.session.id = "cs_live_Example123";

    f.input.session.url =
        "https://checkout.stripe.com/c/pay/cs_live_Example123";

    const result = await complete(f.input);

    assert.equal(result.completed, true);
});

test("purchase data remains unchanged", async () => {
    const f = fixture();
    const original = structuredClone(f.record.items);

    await complete(f.input);

    assert.deepEqual(f.record.items, original);
    assert.equal(f.record.subtotal, 500);
    assert.equal(f.record.currency, "usd");
});

test("session URL is not persisted or returned", async () => {
    const f = fixture();

    const result = await complete(f.input);

    assert.equal(
        JSON.stringify(f.record).includes(
            f.input.session.url
        ),
        false
    );

    assert.equal(result.url, undefined);
});

test("lock token is not returned", async () => {
    const f = fixture();

    const result = await complete(f.input);

    assert.equal(
        JSON.stringify(result).includes(
            f.input.lock.lockToken
        ),
        false
    );
});

test("database failure returns controlled error", async () => {
    const f = fixture();

    f.failDatabase();

    await assert.rejects(
        () => complete(f.input),
        error =>
            error.status === 503 &&
            !error.message.includes(
                "Private database failure"
            )
    );

    assert.equal(f.writes, 0);
});

test("completion result is immutable", async () => {
    const result = await complete(fixture().input);

    assert.ok(Object.isFrozen(result));
});