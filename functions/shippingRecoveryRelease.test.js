import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
    executeShippingLockRelease,
    releaseShippingSynchronizationLock
} from "./shippingLockRelease.js";

let passed = 0;

async function test(name, callback) {
    await callback();
    passed++;
    console.log(`[PASS] ${name}`);
}

function fixture() {
    const customer = { uid: "customer_123" };
    const operationId = randomUUID();
    const recoveryId = randomUUID();

    const profile = {
        uid: customer.uid,
        stripeCustomerId: "cus_Test123456",
        shippingRevision: 1,
        shippingSyncStatus: "pending",
        shippingSyncLock: {
            operationId,
            revision: 1,
            stripeCustomerId: "cus_Test123456",
            recoveryClaim: {
                recoveryId
            }
        }
    };

    const writes = [];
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

        async runTransaction(callback) {
            const pending = [];

            const result = await callback({
                async get(ref) {
                    assert.equal(ref, reference);

                    return {
                        exists: true,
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
                Object.assign(profile, fields);
            }

            return result;
        }
    };

    return {
        profile,
        writes,
        recoveryId,
        input: {
            db,
            customer,
            expectedRevision: 1,
            operationId,
            stripeCustomerId: "cus_Test123456",
            status: "synced"
        }
    };
}

const invoke = input =>
    executeShippingLockRelease(input);

async function deny(f, changes = {}) {
    await assert.rejects(
        invoke({
            ...f.input,
            ...changes
        }),
        error => error.status === 409
    );

    assert.equal(f.writes.length, 0);
    assert.notEqual(f.profile.shippingSyncLock, null);
}

await test("Original operation cannot release claimed lock", async () => {
    const f = fixture();
    await deny(f);
});

await test("Original failure cannot release claimed lock", async () => {
    const f = fixture();
    await deny(f, { status: "failed" });
});

await test("Correct recovery owner can release lock", async () => {
    const f = fixture();

    const result = await invoke({
        ...f.input,
        recoveryId: f.recoveryId
    });

    assert.equal(result.released, true);
    assert.equal(result.synchronization, "synced");
    assert.equal(f.profile.shippingSyncLock, null);
    assert.equal(f.writes.length, 1);
});

await test("Different recovery owner denied", async () => {
    const f = fixture();

    await deny(f, {
        recoveryId: randomUUID()
    });
});

await test("Malformed recovery identifier denied", async () => {
    const f = fixture();

    await deny(f, {
        recoveryId: "invalid"
    });
});

await test("Null recovery identifier denied", async () => {
    const f = fixture();

    await deny(f, {
        recoveryId: null
    });
});

await test("Malformed stored recovery claim denied", async () => {
    const f = fixture();

    f.profile.shippingSyncLock.recoveryClaim = null;

    await deny(f, {
        recoveryId: f.recoveryId
    });
});

await test("Missing stored recovery identifier denied", async () => {
    const f = fixture();

    f.profile.shippingSyncLock.recoveryClaim = {};

    await deny(f, {
        recoveryId: f.recoveryId
    });
});

await test("Recovery cannot release unclaimed operation", async () => {
    const f = fixture();

    delete f.profile.shippingSyncLock.recoveryClaim;

    await deny(f, {
        recoveryId: f.recoveryId
    });
});

await test("Normal unclaimed release preserved", async () => {
    const f = fixture();

    delete f.profile.shippingSyncLock.recoveryClaim;

    const result = await invoke(f.input);

    assert.equal(result.released, true);
    assert.equal(f.profile.shippingSyncLock, null);
});

await test("Failed recovery preserves operation lock", async () => {
    const f = fixture();

    await deny(f, {
        recoveryId: f.recoveryId,
        status: "failed"
    });
});

await test("Changed recovery billing identifier denied", async () => {
    const f = fixture();

    f.profile.shippingSyncLock.stripeCustomerId =
        "cus_Different123";

    await deny(f, {
        recoveryId: f.recoveryId
    });
});

await test("Changed shipping revision denies recovery release", async () => {
    const f = fixture();
    f.profile.shippingRevision = 2;

    await deny(f, {
        recoveryId: f.recoveryId
    });
});

await test("Different operation denies recovery release", async () => {
    const f = fixture();

    await deny(f, {
        operationId: randomUUID(),
        recoveryId: f.recoveryId
    });
});

await test("Recovery identifier excluded from response", async () => {
    const f = fixture();

    const result = await invoke({
        ...f.input,
        recoveryId: f.recoveryId
    });

    assert.deepEqual(
        Object.keys(result).sort(),
        [
            "shippingRevision",
            "synchronization",
            "released"
        ].sort()
    );
});

await test("Production recovery release remains disabled", async () => {
    const f = fixture();

    await assert.rejects(
        releaseShippingSynchronizationLock({
            ...f.input,
            recoveryId: f.recoveryId
        }),
        error => error.status === 503
    );

    assert.equal(f.writes.length, 0);
});

console.log(
    `Shipping recovery release tests passed: ${passed}/${passed}`
);