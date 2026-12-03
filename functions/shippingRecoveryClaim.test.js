import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
    prepareShippingSynchronization
} from "./shippingSync.js";

import {
    claimShippingRecovery,
    executeShippingRecoveryClaim
} from "./shippingRecoveryClaim.js";

let passed = 0;

async function test(name, callback) {
    await callback();
    passed++;
    console.log(`[PASS] ${name}`);
}

function fixture() {
    const customer = { uid: "customer_123" };
    const operationId = randomUUID();

    const profile = {
        uid: customer.uid,
        stripeCustomerId: "cus_Test123456",
        shippingRevision: 1,
        shippingSyncStatus: "pending",
        primaryShippingAddress: null
    };

    const prepared = prepareShippingSynchronization({
        customer,
        profile,
        expectedRevision: 1
    });

    profile.shippingSyncLock = {
        operationId,
        revision: 1,
        stripeCustomerId: profile.stripeCustomerId,
        idempotencyKey: prepared.idempotencyKey,
        createdAt: {
            toMillis: () => Date.now() - 300000
        }
    };

    const writes = [];
    let exists = true;
    let queue = Promise.resolve();

    const reference = {};

    const db = {
        collection(name) {
            assert.equal(name, "users");

            return {
                doc(uid) {
                    assert.equal(uid, customer.uid);
                    return reference;
                }
            };
        },

        runTransaction(callback) {
            const result = queue.then(async () => {
                const pending = [];

                const value = await callback({
                    async get(ref) {
                        assert.equal(ref, reference);

                        return {
                            exists,
                            data: () => profile
                        };
                    },

                    update(ref, fields) {
                        assert.equal(ref, reference);
                        pending.push(fields);
                    }
                });

                for (const fields of pending) {
                    writes.push(fields);

                    profile.shippingSyncLock.recoveryClaim =
                        fields["shippingSyncLock.recoveryClaim"];
                }

                return value;
            });

            queue = result.catch(() => {});
            return result;
        }
    };

    return {
        profile,
        writes,
        removeProfile() {
            exists = false;
        },
        input: {
            db,
            customer,
            expectedRevision: 1,
            operationId
        }
    };
}

const invoke = input =>
    executeShippingRecoveryClaim(input);

await test("Valid recovery claim accepted", async () => {
    const f = fixture();
    const result = await invoke(f.input);

    assert.equal(result.operationId, f.input.operationId);
    assert.equal(result.shippingRevision, 1);
    assert.match(result.recoveryId, /^[a-f0-9-]{36}$/i);
});

await test("Original idempotency key preserved", async () => {
    const f = fixture();
    const original = f.profile.shippingSyncLock.idempotencyKey;
    const result = await invoke(f.input);

    assert.equal(result.idempotencyKey, original);
});

await test("Original operation lock preserved", async () => {
    const f = fixture();
    const original = { ...f.profile.shippingSyncLock };

    await invoke(f.input);

    for (const [key, value] of Object.entries(original)) {
        assert.equal(f.profile.shippingSyncLock[key], value);
    }
});

await test("Only approved claim fields written", async () => {
    const f = fixture();
    await invoke(f.input);

    assert.equal(f.writes.length, 1);

    assert.deepEqual(
        Object.keys(f.writes[0]).sort(),
        [
            "shippingSyncLock.recoveryClaim",
            "updatedAt"
        ].sort()
    );
});

await test("Claim response immutable", async () => {
    const f = fixture();
    assert.equal(Object.isFrozen(await invoke(f.input)), true);
});

await test("Duplicate recovery denied", async () => {
    const f = fixture();
    await invoke(f.input);

    await assert.rejects(
        invoke(f.input),
        error => error.status === 409
    );

    assert.equal(f.writes.length, 1);
});

await test("Malformed existing claim denied", async () => {
    const f = fixture();
    f.profile.shippingSyncLock.recoveryClaim = null;

    await assert.rejects(
        invoke(f.input),
        error => error.status === 409
    );

    assert.equal(f.writes.length, 0);
});

await test("Competing claims permit one winner", async () => {
    const f = fixture();

    const results = await Promise.allSettled([
        invoke(f.input),
        invoke(f.input)
    ]);

    assert.equal(
        results.filter(r => r.status === "fulfilled").length,
        1
    );

    assert.equal(
        results.filter(r => r.status === "rejected").length,
        1
    );

    assert.equal(f.writes.length, 1);
});

await test("Unauthenticated recovery denied", async () => {
    const f = fixture();

    await assert.rejects(
        invoke({ ...f.input, customer: null })
    );

    assert.equal(f.writes.length, 0);
});

await test("Cross-account profile denied", async () => {
    const f = fixture();
    f.profile.uid = "different_customer";

    await assert.rejects(
        invoke(f.input),
        error => error.status === 403
    );

    assert.equal(f.writes.length, 0);
});

await test("Missing profile denied", async () => {
    const f = fixture();
    f.removeProfile();

    await assert.rejects(
        invoke(f.input),
        error => error.status === 404
    );
});

await test("Changed operation denied", async () => {
    const f = fixture();

    await assert.rejects(
        invoke({
            ...f.input,
            operationId: randomUUID()
        }),
        error => error.status === 409
    );
});

await test("Changed revision denied", async () => {
    const f = fixture();
    f.profile.shippingRevision = 2;

    await assert.rejects(
        invoke(f.input),
        error => error.status === 409
    );
});

await test("Changed billing profile denied", async () => {
    const f = fixture();
    f.profile.stripeCustomerId = "cus_Changed123";

    await assert.rejects(
        invoke(f.input),
        error => error.status === 409
    );
});

await test("Expired recovery denied", async () => {
    const f = fixture();

    f.profile.shippingSyncLock.createdAt = {
        toMillis: () => Date.now() - 13 * 60 * 60 * 1000
    };

    await assert.rejects(
        invoke(f.input),
        error => error.status === 409
    );
});

await test("Transaction failure cannot report success", async () => {
    const f = fixture();

    f.input.db.runTransaction = async () => {
        throw new Error("Simulated transaction failure");
    };

    await assert.rejects(invoke(f.input));
    assert.equal(f.writes.length, 0);
});

await test("Production recovery remains disabled", async () => {
    const f = fixture();

    await assert.rejects(
        claimShippingRecovery(f.input),
        error => error.status === 503
    );

    assert.equal(f.writes.length, 0);
});

console.log(`Shipping recovery claim tests passed: ${passed}/${passed}`);