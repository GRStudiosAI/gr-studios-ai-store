import assert from "node:assert/strict";

import {
    acquireShippingSynchronizationLock,
    executeShippingLockAcquisition
} from "./shippingLockAcquisition.js";

import {
    validateShippingLock
} from "./shippingConcurrency.js";

const customer = {
    uid: "customer123"
};

const profile = {
    uid: customer.uid,
    stripeCustomerId: "cus_123456789",
    shippingRevision: 1,
    shippingSyncStatus: "pending",
    primaryShippingAddress: null
};

let passed = 0;

async function test(name, fn) {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
}

function fixture({
    stored = profile,
    exists = true,
    failCommit = false
} = {}) {
    const calls = {
        collections: [],
        documents: [],
        reads: 0,
        writes: [],
        transactions: 0
    };

    let current = structuredClone(stored);
    let queue = Promise.resolve();

    const reference = {
        path: `users/${customer.uid}`
    };

    const db = {
        collection(name) {
            calls.collections.push(name);

            return {
                doc(uid) {
                    calls.documents.push(uid);
                    return reference;
                }
            };
        },

        runTransaction(fn) {
            const operation = queue.then(async () => {
                calls.transactions++;

                const pending = [];

                const transaction = {
                    async get(ref) {
                        assert.equal(ref, reference);
                        calls.reads++;

                        return {
                            exists,
                            data: () => structuredClone(current)
                        };
                    },

                    update(ref, fields) {
                        assert.equal(ref, reference);
                        pending.push(fields);
                    }
                };

                const result = await fn(transaction);

                if (failCommit) {
                    throw new Error("Mock commit failure");
                }

                for (const fields of pending) {
                    calls.writes.push(fields);

                    current = {
                        ...current,
                        ...fields
                    };
                }

                return result;
            });

            queue = operation.catch(() => {});

            return operation;
        }
    };

    return {
        db,
        calls,
        current: () => current
    };
}

function invoke(f, overrides = {}) {
    return executeShippingLockAcquisition({
        db: f.db,
        customer,
        expectedRevision: 1,
        ...overrides
    });
}

async function denied(fn, status) {
    await assert.rejects(
        fn,
        error => error.status === status
    );
}

await test("Pending synchronization lock acquired", async () => {
    const f = fixture();
    const result = await invoke(f);

    assert.equal(result.required, true);
    assert.equal(result.revision, 1);
    assert.equal(f.calls.writes.length, 1);
});

await test("Correct customer collection selected", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(f.calls.collections, ["users"]);
});

await test("Correct customer document selected", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(
        f.calls.documents,
        [customer.uid]
    );
});

await test("Lock acquired inside transaction", async () => {
    const f = fixture();
    await invoke(f);

    assert.equal(f.calls.transactions, 1);
    assert.equal(f.calls.reads, 1);
});

await test("Only approved lock fields written", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(
        Object.keys(f.calls.writes[0]).sort(),
        ["shippingSyncLock", "updatedAt"].sort()
    );
});

await test("Valid operation identifier persisted", async () => {
    const f = fixture();
    const result = await invoke(f);

    const lock = f.calls.writes[0].shippingSyncLock;

    validateShippingLock(lock);

    assert.equal(
        lock.operationId,
        result.operationId
    );
});

await test("Shipping revision preserved", async () => {
    const f = fixture();
    await invoke(f);

    assert.equal(f.current().shippingRevision, 1);
});

await test("Shipping status preserved", async () => {
    const f = fixture();
    await invoke(f);

    assert.equal(
        f.current().shippingSyncStatus,
        "pending"
    );
});

await test("Final address removal preserved", async () => {
    const f = fixture();
    const result = await invoke(f);

    assert.equal(result.shipping, "");
});

await test("Trusted billing identifier preserved", async () => {
    const f = fixture();
    const result = await invoke(f);

    assert.equal(
        result.stripeCustomerId,
        profile.stripeCustomerId
    );
});

await test("Synchronization idempotency preserved", async () => {
    const first = await invoke(fixture());
    const second = await invoke(fixture());

    assert.equal(
        first.idempotencyKey,
        second.idempotencyKey
    );

    assert.notEqual(
        first.operationId,
        second.operationId
    );
});

await test("Synchronization result immutable", async () => {
    const result = await invoke(fixture());

    assert.equal(Object.isFrozen(result), true);
});

await test("Unauthenticated customer denied", async () => {
    const f = fixture();

    await denied(
        () => invoke(f, { customer: null }),
        401
    );

    assert.equal(f.calls.transactions, 0);
});

await test("Missing customer profile denied", async () => {
    const f = fixture({ exists: false });

    await denied(() => invoke(f), 404);

    assert.equal(f.calls.writes.length, 0);
});

await test("Cross-account profile denied", async () => {
    const f = fixture({
        stored: {
            ...profile,
            uid: "anotherCustomer"
        }
    });

    await denied(() => invoke(f), 403);

    assert.equal(f.calls.writes.length, 0);
});

await test("Outdated shipping revision denied", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingRevision: 2
        }
    });

    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 0);
});

await test("Invalid shipping revision denied", async () => {
    const f = fixture();

    await denied(
        () => invoke(f, { expectedRevision: 0 }),
        400
    );

    assert.equal(f.calls.transactions, 0);
});

await test("Invalid billing identifier denied", async () => {
    const f = fixture({
        stored: {
            ...profile,
            stripeCustomerId: "invalid"
        }
    });

    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 0);
});

await test("Duplicate lock acquisition denied", async () => {
    const f = fixture();

    await invoke(f);
    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 1);
});

await test("Malformed existing lock denied", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncLock: {}
        }
    });

    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 0);
});

await test("Null lock permits acquisition", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncLock: null
        }
    });

    const result = await invoke(f);

    assert.equal(result.required, true);
});

await test("Failed synchronization permits retry", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncStatus: "failed"
        }
    });

    const result = await invoke(f);

    assert.equal(result.required, true);
});

await test("Completed synchronization skips acquisition", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncStatus: "synced"
        }
    });

    const result = await invoke(f);

    assert.equal(result.required, false);
    assert.equal(f.calls.writes.length, 0);
});

await test("Missing billing profile skips acquisition", async () => {
    const f = fixture({
        stored: {
            ...profile,
            stripeCustomerId: null,
            shippingSyncStatus: "not_required"
        }
    });

    const result = await invoke(f);

    assert.equal(result.required, false);
    assert.equal(f.calls.writes.length, 0);
});

await test("Unknown synchronization status denied", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncStatus: "unknown"
        }
    });

    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 0);
});

await test("Competing acquisitions permit one winner", async () => {
    const f = fixture();

    const results = await Promise.allSettled([
        invoke(f),
        invoke(f)
    ]);

    assert.equal(
        results.filter(
            result => result.status === "fulfilled"
        ).length,
        1
    );

    const rejected = results.filter(
        result => result.status === "rejected"
    );

    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.status, 409);
    assert.equal(f.calls.writes.length, 1);
});

await test("Transaction failure cannot report success", async () => {
    const f = fixture({
        failCommit: true
    });

    await assert.rejects(
        () => invoke(f),
        /Mock commit failure/
    );

    assert.equal(f.calls.writes.length, 0);
});

await test("Production acquisition blocked during maintenance", async () => {
    const f = fixture();

    await denied(
        () => acquireShippingSynchronizationLock({
            db: f.db,
            customer,
            expectedRevision: 1
        }),
        503
    );

    assert.equal(f.calls.transactions, 0);
    assert.equal(f.calls.writes.length, 0);
});

console.log(
    `Shipping lock acquisition tests passed: ${passed}/28`
);
