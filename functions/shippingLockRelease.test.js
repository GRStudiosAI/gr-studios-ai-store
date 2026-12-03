import assert from "node:assert/strict";

import {
    releaseShippingSynchronizationLock,
    executeShippingLockRelease
} from "./shippingLockRelease.js";

import {
    createShippingLock
} from "./shippingConcurrency.js";

const customer = {
    uid: "customer123"
};

const unlockedProfile = {
    uid: customer.uid,
    stripeCustomerId: "cus_123456789",
    shippingRevision: 1,
    shippingSyncStatus: "pending",
    shippingAddresses: [],
    primaryShippingAddress: null
};

const lock = createShippingLock({
    profile: unlockedProfile,
    expectedRevision: 1
});

const profile = {
    ...unlockedProfile,
    shippingSyncLock: lock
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
    return executeShippingLockRelease({
        db: f.db,
        customer,
        expectedRevision: 1,
        operationId: lock.operationId,
        stripeCustomerId: profile.stripeCustomerId,
        status: "synced",
        ...overrides
    });
}

async function denied(fn, status) {
    await assert.rejects(
        fn,
        error => error.status === status
    );
}

await test("Successful synchronization releases lock", async () => {
    const f = fixture();
    const result = await invoke(f);

    assert.equal(result.released, true);
    assert.equal(result.synchronization, "synced");
    assert.equal(f.current().shippingSyncLock, null);
});

await test("Failed synchronization releases lock", async () => {
    const f = fixture();

    const result = await invoke(f, {
        status: "failed"
    });

    assert.equal(result.synchronization, "failed");
    assert.equal(f.current().shippingSyncLock, null);
});

await test("Correct customer collection selected", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(f.calls.collections, ["users"]);
});

await test("Correct customer document selected", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(f.calls.documents, [customer.uid]);
});

await test("Status and lock updated atomically", async () => {
    const f = fixture();
    await invoke(f);

    assert.equal(f.calls.transactions, 1);
    assert.equal(f.calls.writes.length, 1);

    assert.equal(
        f.calls.writes[0].shippingSyncStatus,
        "synced"
    );

    assert.equal(
        f.calls.writes[0].shippingSyncLock,
        null
    );
});

await test("Only approved release fields written", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(
        Object.keys(f.calls.writes[0]).sort(),
        [
            "shippingSyncStatus",
            "shippingSyncLock",
            "updatedAt"
        ].sort()
    );
});

await test("Shipping revision preserved", async () => {
    const f = fixture();
    await invoke(f);

    assert.equal(f.current().shippingRevision, 1);
});

await test("Shipping addresses preserved", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(
        f.current().shippingAddresses,
        profile.shippingAddresses
    );

    assert.equal(
        f.current().primaryShippingAddress,
        profile.primaryShippingAddress
    );
});

await test("Billing identifier preserved", async () => {
    const f = fixture();
    await invoke(f);

    assert.equal(
        f.current().stripeCustomerId,
        profile.stripeCustomerId
    );
});

await test("Private operation fields excluded", async () => {
    const result = await invoke(fixture());

    assert.deepEqual(
        Object.keys(result).sort(),
        [
            "shippingRevision",
            "synchronization",
            "released"
        ].sort()
    );
});

await test("Release response immutable", async () => {
    const result = await invoke(fixture());

    assert.equal(Object.isFrozen(result), true);
});

await test("Unauthenticated release denied", async () => {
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

await test("Invalid operation identifier denied", async () => {
    const f = fixture();

    await denied(
        () => invoke(f, {
            operationId: "invalid"
        }),
        400
    );

    assert.equal(f.calls.transactions, 0);
});

await test("Different operation cannot release lock", async () => {
    const f = fixture();

    const otherLock = createShippingLock({
        profile: unlockedProfile,
        expectedRevision: 1
    });

    await denied(
        () => invoke(f, {
            operationId: otherLock.operationId
        }),
        409
    );

    assert.equal(f.calls.writes.length, 0);
});

await test("Changed revision prevents release", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingRevision: 2
        }
    });

    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 0);
});

await test("Invalid revision denied", async () => {
    const f = fixture();

    await denied(
        () => invoke(f, {
            expectedRevision: 0
        }),
        400
    );

    assert.equal(f.calls.transactions, 0);
});

await test("Missing synchronization lock denied", async () => {
    const f = fixture({
        stored: unlockedProfile
    });

    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 0);
});

await test("Malformed synchronization lock denied", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncLock: {}
        }
    });

    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 0);
});

await test("Changed billing identifier prevents release", async () => {
    const f = fixture({
        stored: {
            ...profile,
            stripeCustomerId: "cus_987654321"
        }
    });

    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 0);
});

await test("Invalid billing identifier denied", async () => {
    const f = fixture();

    await denied(
        () => invoke(f, {
            stripeCustomerId: "invalid"
        }),
        409
    );

    assert.equal(f.calls.transactions, 0);
});

await test("Unsupported synchronization status denied", async () => {
    const f = fixture();

    await denied(
        () => invoke(f, {
            status: "unknown"
        }),
        400
    );

    assert.equal(f.calls.transactions, 0);
});

await test("Unknown stored status prevents release", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncStatus: "unknown"
        }
    });

    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 0);
});

await test("Late failure cannot downgrade success", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncStatus: "synced"
        }
    });

    const result = await invoke(f, {
        status: "failed"
    });

    assert.equal(result.synchronization, "synced");
    assert.equal(f.current().shippingSyncLock, null);
});

await test("Failed synchronization can recover", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncStatus: "failed"
        }
    });

    const result = await invoke(f);

    assert.equal(result.synchronization, "synced");
    assert.equal(f.current().shippingSyncLock, null);
});

await test("Duplicate release denied", async () => {
    const f = fixture();

    await invoke(f);
    await denied(() => invoke(f), 409);

    assert.equal(f.calls.writes.length, 1);
});

await test("Competing releases permit one winner", async () => {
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

await test("Transaction failure preserves lock", async () => {
    const f = fixture({
        failCommit: true
    });

    await assert.rejects(
        () => invoke(f),
        /Mock commit failure/
    );

    assert.equal(f.calls.writes.length, 0);

    assert.deepEqual(
        f.current().shippingSyncLock,
        lock
    );
});

await test("Production release remains maintenance protected", async () => {
    const f = fixture();

    await denied(
        () => releaseShippingSynchronizationLock({
            db: f.db,
            customer,
            expectedRevision: 1,
            operationId: lock.operationId,
            stripeCustomerId: profile.stripeCustomerId,
            status: "synced"
        }),
        503
    );

    assert.equal(f.calls.transactions, 0);
    assert.equal(f.calls.writes.length, 0);
});

console.log(
    `Shipping lock release tests passed: ${passed}/30`
);
