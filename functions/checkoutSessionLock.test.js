import test from "node:test";
import assert from "node:assert/strict";

import {
    acquireCheckoutSessionLock
} from "./checkoutSessionLock.js";

function fixture() {
    const intentId = "a".repeat(64);

    const identity = {
        version: 1,
        intentId,
        fingerprint: "b".repeat(64),
        uid: "customer_test",
        stripeCustomerId: "cus_Test123",
        expectedLiveMode: false,
        idempotencyKey:
            `store-checkout-v1-${intentId}`
    };

    let record = {
        ...identity,
        status: "prepared",
        stripeSessionId: null,
        subtotal: 500,
        currency: "usd",
        mode: "payment",
        items: [{
            itemId: "product_test",
            billingType: "one_time"
        }]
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
        input: { db, identity },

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

const acquire = acquireCheckoutSessionLock;

async function reject(f, status = 409) {
    await assert.rejects(
        () => acquire(f.input),
        error => error.status === status
    );
}

test("prepared intent acquires exclusive lock", async () => {
    const f = fixture();
    const result = await acquire(f.input);

    assert.equal(result.status, "creating");
    assert.equal(f.record.status, "creating");
    assert.equal(f.writes, 1);

    assert.match(
        result.lockToken,
        /^[a-f0-9-]{36}$/
    );

    assert.equal(
        f.record.sessionLockToken,
        result.lockToken
    );

    assert.ok(f.record.sessionLockAcquiredAt);
    assert.ok(f.record.updatedAt);
});

test("lock preserves checkout identity", async () => {
    const f = fixture();
    const result = await acquire(f.input);

    for (const [key, value] of Object.entries(
        f.input.identity
    )) {
        assert.equal(result[key], value);
        assert.equal(f.record[key], value);
    }
});

test("lock preserves verified purchase data", async () => {
    const f = fixture();

    const items = structuredClone(f.record.items);

    await acquire(f.input);

    assert.deepEqual(f.record.items, items);
    assert.equal(f.record.subtotal, 500);
    assert.equal(f.record.currency, "usd");
    assert.equal(f.record.mode, "payment");
});

test("second request cannot replace existing lock", async () => {
    const f = fixture();
    const first = await acquire(f.input);

    await reject(f);

    assert.equal(f.writes, 1);

    assert.equal(
        f.record.sessionLockToken,
        first.lockToken
    );
});

test("concurrent requests have one lock owner", async () => {
    const f = fixture();

    const results = await Promise.allSettled(
        Array.from(
            { length: 20 },
            () => acquire(f.input)
        )
    );

    const successful = results.filter(
        result => result.status === "fulfilled"
    );

    const rejected = results.filter(
        result => result.status === "rejected"
    );

    assert.equal(successful.length, 1);
    assert.equal(rejected.length, 19);
    assert.equal(f.writes, 1);

    for (const result of rejected) {
        assert.equal(result.reason.status, 409);
    }
});

test("separate lock acquisitions use unique tokens", async () => {
    const first = await acquire(fixture().input);
    const second = await acquire(fixture().input);

    assert.notEqual(
        first.lockToken,
        second.lockToken
    );
});

test("missing intent cannot acquire lock", async () => {
    const f = fixture();

    f.removeRecord();

    await reject(f);

    assert.equal(f.writes, 0);
});

for (const status of [
    "creating",
    "session_created",
    "completed",
    "expired",
    "failed",
    "unknown",
    null,
    undefined
]) {
    test(`rejects intent status ${status}`, async () => {
        const f = fixture();

        f.record.status = status;

        await reject(f);

        assert.equal(f.writes, 0);
    });
}

test("existing session cannot be overwritten", async () => {
    const f = fixture();

    f.record.stripeSessionId = "cs_test_existing";

    await reject(f);

    assert.equal(f.writes, 0);
});

test("existing token cannot be overwritten", async () => {
    const f = fixture();

    f.record.sessionLockToken = "existing-token";

    await reject(f);

    assert.equal(f.writes, 0);
});

test("existing lock timestamp prevents acquisition", async () => {
    const f = fixture();

    f.record.sessionLockAcquiredAt = new Date(0);

    await reject(f);

    assert.equal(f.writes, 0);
});

test("old creating lock cannot be automatically stolen", async () => {
    const f = fixture();

    f.record.status = "creating";
    f.record.sessionLockToken = "old-token";
    f.record.sessionLockAcquiredAt = new Date(0);

    await reject(f);

    assert.equal(f.record.sessionLockToken, "old-token");
    assert.equal(f.writes, 0);
});

for (const [field, value] of [
    ["version", 2],
    ["intentId", "c".repeat(64)],
    ["fingerprint", "c".repeat(64)],
    ["uid", "another_customer"],
    ["stripeCustomerId", "cus_Other123"],
    ["expectedLiveMode", true],
    ["idempotencyKey", "incorrect-key"]
]) {
    test(`rejects stored ${field} mismatch`, async () => {
        const f = fixture();

        f.record[field] = value;

        await reject(f);

        assert.equal(f.writes, 0);
    });
}

for (const [field, value] of [
    ["version", 2],
    ["intentId", "../invalid"],
    ["fingerprint", "invalid"],
    ["uid", ""],
    ["uid", "x".repeat(129)],
    ["stripeCustomerId", "invalid"],
    ["expectedLiveMode", "false"],
    ["idempotencyKey", "invalid"]
]) {
    test(`invalid ${field} rejected before database access`,
        async () => {
            const f = fixture();

            f.input.identity[field] = value;

            await reject(f);

            assert.equal(f.transactions, 0);
            assert.equal(f.writes, 0);
        }
    );
}

test("database failure returns controlled error", async () => {
    const f = fixture();

    f.failDatabase();

    await assert.rejects(
        () => acquire(f.input),
        error =>
            error.status === 503 &&
            !error.message.includes(
                "Private database failure"
            )
    );

    assert.equal(f.writes, 0);
});

test("recurring checkout mode remains unchanged", async () => {
    const f = fixture();

    f.record.mode = "subscription";
    f.record.items[0].billingType = "recurring";

    await acquire(f.input);

    assert.equal(f.record.mode, "subscription");

    assert.equal(
        f.record.items[0].billingType,
        "recurring"
    );
});

test("private fulfillment data is not returned", async () => {
    const f = fixture();

    f.record.downloadUrl =
        "https://example.com/private";

    const result = await acquire(f.input);

    assert.equal(
        JSON.stringify(result).includes(
            "https://example.com/private"
        ),
        false
    );
});

test("returned lock identity is immutable", async () => {
    const result = await acquire(fixture().input);

    assert.ok(Object.isFrozen(result));
});