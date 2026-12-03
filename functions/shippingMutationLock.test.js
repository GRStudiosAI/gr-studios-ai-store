import assert from "node:assert/strict";

import {
    executeShippingTransaction,
    persistShippingAddresses
} from "./shippingPersistence.js";

import {
    createShippingLock
} from "./shippingConcurrency.js";

const customer = { uid: "customer_123" };

const address = {
    name: "Test Customer",
    address: {
        line1: "100 Example Street",
        line2: "",
        city: "Example City",
        state: "MN",
        postal_code: "00000",
        country: "US"
    }
};

const body = {
    userId: customer.uid,
    shippingAddresses: [address],
    primaryAddressIndex: 0
};

const profile = {
    uid: customer.uid,
    stripeCustomerId: "cus_example123",
    shippingRevision: 1,
    shippingSyncStatus: "pending"
};

const lock = createShippingLock({
    profile,
    expectedRevision: 1
});

let passed = 0;

async function test(name, fn) {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
}

function fixture(stored) {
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

        async runTransaction(fn) {
            return fn({
                async get(ref) {
                    assert.equal(ref, reference);

                    return {
                        exists: true,
                        data: () => stored
                    };
                },

                update(ref, data) {
                    assert.equal(ref, reference);
                    writes.push(data);
                }
            });
        }
    };

    return { db, writes };
}

function invoke(db, overrides = {}) {
    return executeShippingTransaction({
        db,
        customer,
        body,
        expectedRevision: 1,
        ...overrides
    });
}

async function blocked(stored, overrides = {}) {
    const { db, writes } = fixture(stored);

    await assert.rejects(
        invoke(db, overrides),
        error => error.status === 409
    );

    assert.equal(writes.length, 0);
}

await test("Unlocked shipping mutation accepted", async () => {
    const { db, writes } = fixture(profile);

    const result = await invoke(db);

    assert.equal(result.shippingRevision, 2);
    assert.equal(writes.length, 1);
});

await test("Null lock permits shipping mutation", async () => {
    const { db, writes } = fixture({
        ...profile,
        shippingSyncLock: null
    });

    await invoke(db);

    assert.equal(writes.length, 1);
});

await test("Active synchronization blocks mutation", async () => {
    await blocked({
        ...profile,
        shippingSyncLock: lock
    });
});

await test("Malformed lock blocks mutation", async () => {
    await blocked({
        ...profile,
        shippingSyncLock: false
    });
});

await test("Empty lock blocks mutation", async () => {
    await blocked({
        ...profile,
        shippingSyncLock: {}
    });
});

await test("Older synchronization lock blocks mutation", async () => {
    await blocked({
        ...profile,
        shippingRevision: 2,
        shippingSyncLock: lock
    }, {
        expectedRevision: 2
    });
});

await test("Final address deletion blocked while locked", async () => {
    await blocked({
        ...profile,
        shippingSyncLock: lock
    }, {
        body: {
            userId: customer.uid,
            shippingAddresses: [],
            primaryAddressIndex: null
        }
    });
});

await test("Unlocked stale revision remains denied", async () => {
    await blocked({
        ...profile,
        shippingRevision: 2
    });
});

await test("Shipping mutation cannot modify lock fields", async () => {
    const { db, writes } = fixture(profile);

    await invoke(db);

    assert.equal(
        Object.hasOwn(writes[0], "shippingSyncLock"),
        false
    );
});

await test("Customer cannot supply synchronization lock", async () => {
    const { db, writes } = fixture(profile);

    await assert.rejects(
        invoke(db, {
            body: {
                ...body,
                shippingSyncLock: null
            }
        }),
        error => error.status === 400
    );

    assert.equal(writes.length, 0);
});

await test("Production shipping maintenance preserved", async () => {
    const { db, writes } = fixture(profile);

    await assert.rejects(
        persistShippingAddresses({
            db,
            customer,
            body,
            expectedRevision: 1
        }),
        error => error.status === 503
    );

    assert.equal(writes.length, 0);
});

console.log(
    `Shipping mutation lock tests passed: ${passed}/11`
);