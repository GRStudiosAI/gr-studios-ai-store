import assert from "node:assert/strict";

import {
    executeShippingTransaction,
    persistShippingAddresses
} from "./shippingPersistence.js";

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

const secondAddress = {
    name: "Second Address",
    address: {
        ...address.address,
        line1: "200 Example Street"
    }
};

const body = {
    userId: customer.uid,
    shippingAddresses: [address],
    primaryAddressIndex: 0
};

let passed = 0;

async function test(name, fn) {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
}

function createDatabase(profile, options = {}) {
    const state = {
        reads: 0,
        writes: 0,
        transactions: 0,
        documentId: null,
        collectionName: null,
        committed: null
    };

    const reference = {};

    const db = {
        collection(name) {
            state.collectionName = name;

            return {
                doc(id) {
                    state.documentId = id;
                    return reference;
                }
            };
        },

        async runTransaction(callback) {
            state.transactions++;

            let pending = null;

            const transaction = {
                async get(ref) {
                    assert.equal(ref, reference);
                    state.reads++;

                    return {
                        exists: profile !== null,
                        data: () => profile
                    };
                },

                update(ref, fields) {
                    assert.equal(ref, reference);
                    state.writes++;
                    pending = fields;
                }
            };

            const result = await callback(transaction);

            if (options.failCommit) {
                throw new Error("Simulated transaction failure");
            }

            state.committed = pending;

            return result;
        }
    };

    return { db, state };
}

function fixture(overrides = {}, options = {}) {
    return createDatabase({
        uid: customer.uid,
        shippingRevision: 0,
        ...overrides
    }, options);
}

function invoke(db, overrides = {}) {
    return executeShippingTransaction({
        db,
        customer,
        body,
        expectedRevision: 0,
        ...overrides
    });
}

await test("Shipping addresses persisted successfully", async () => {
    const { db, state } = fixture();
    const result = await invoke(db);

    assert.equal(result.shippingAddresses.length, 1);
    assert.equal(state.writes, 1);
    assert.ok(state.committed);
});

await test("Correct Firestore collection selected", async () => {
    const { db, state } = fixture();
    await invoke(db);

    assert.equal(state.collectionName, "users");
});

await test("Authenticated customer document selected", async () => {
    const { db, state } = fixture();
    await invoke(db);

    assert.equal(state.documentId, customer.uid);
});

await test("Shipping revision incremented", async () => {
    const { db, state } = fixture();
    const result = await invoke(db);

    assert.equal(result.shippingRevision, 1);
    assert.equal(state.committed.shippingRevision, 1);
});

await test("Existing revision incremented correctly", async () => {
    const { db } = fixture({ shippingRevision: 5 });

    const result = await invoke(db, {
        expectedRevision: 5
    });

    assert.equal(result.shippingRevision, 6);
});

await test("Legacy profile without revision supported", async () => {
    const { db } = createDatabase({
        uid: customer.uid
    });

    const result = await invoke(db);

    assert.equal(result.shippingRevision, 1);
});

await test("Customer without Stripe profile supported", async () => {
    const { db, state } = fixture();
    const result = await invoke(db);

    assert.equal(result.synchronization, "not_required");

    assert.equal(
        state.committed.shippingSyncStatus,
        "not_required"
    );
});

await test("Stripe synchronization marked pending", async () => {
    const { db, state } = fixture({
        stripeCustomerId: "cus_example123"
    });

    const result = await invoke(db);

    assert.equal(result.synchronization, "pending");

    assert.equal(
        state.committed.shippingSyncStatus,
        "pending"
    );
});

await test("Primary shipping address persisted", async () => {
    const { db, state } = fixture();
    const result = await invoke(db);

    assert.equal(result.primaryAddress.name, address.name);

    assert.equal(
        state.committed.primaryShippingAddress.name,
        address.name
    );
});

await test("Multiple shipping addresses preserved", async () => {
    const { db } = fixture();

    const result = await invoke(db, {
        body: {
            ...body,
            shippingAddresses: [address, secondAddress],
            primaryAddressIndex: 1
        }
    });

    assert.equal(result.shippingAddresses.length, 2);

    assert.equal(
        result.primaryAddress.name,
        secondAddress.name
    );
});

await test("Final shipping address deletion supported", async () => {
    const { db, state } = fixture();

    const result = await invoke(db, {
        body: {
            userId: customer.uid,
            shippingAddresses: [],
            primaryAddressIndex: null
        }
    });

    assert.deepEqual(result.shippingAddresses, []);
    assert.equal(result.primaryAddress, null);
    assert.equal(state.committed.primaryShippingAddress, null);
});

await test("Stale shipping revision rejected", async () => {
    const { db, state } = fixture({
        shippingRevision: 2
    });

    await assert.rejects(
        invoke(db),
        error => error.status === 409
    );

    assert.equal(state.writes, 0);
});

await test("Negative revision rejected", async () => {
    const { db, state } = fixture();

    await assert.rejects(
        invoke(db, { expectedRevision: -1 }),
        error => error.status === 400
    );

    assert.equal(state.transactions, 0);
});

await test("Fractional revision rejected", async () => {
    const { db, state } = fixture();

    await assert.rejects(
        invoke(db, { expectedRevision: 1.5 }),
        error => error.status === 400
    );

    assert.equal(state.transactions, 0);
});

await test("Missing revision rejected", async () => {
    const { db, state } = fixture();

    await assert.rejects(
        invoke(db, { expectedRevision: undefined }),
        error => error.status === 400
    );

    assert.equal(state.transactions, 0);
});

await test("Invalid stored revision rejected", async () => {
    const { db, state } = fixture({
        shippingRevision: "invalid"
    });

    await assert.rejects(
        invoke(db),
        error => error.status === 409
    );

    assert.equal(state.writes, 0);
});

await test("Revision overflow rejected", async () => {
    const { db, state } = fixture({
        shippingRevision: Number.MAX_SAFE_INTEGER
    });

    await assert.rejects(
        invoke(db, {
            expectedRevision: Number.MAX_SAFE_INTEGER
        }),
        error => error.status === 409
    );

    assert.equal(state.writes, 0);
});

await test("Missing customer profile rejected", async () => {
    const { db, state } = createDatabase(null);

    await assert.rejects(
        invoke(db),
        error => error.status === 404
    );

    assert.equal(state.writes, 0);
});

await test("Mismatched profile ownership rejected", async () => {
    const { db, state } = fixture({
        uid: "different_customer"
    });

    await assert.rejects(
        invoke(db),
        error => error.status === 403
    );

    assert.equal(state.writes, 0);
});

await test("Cross-account transaction rejected", async () => {
    const { db, state } = fixture();

    await assert.rejects(
        invoke(db, {
            body: {
                ...body,
                userId: "different_customer"
            }
        }),
        error => error.status === 403
    );

    assert.equal(state.transactions, 0);
});

await test("Unauthenticated transaction rejected", async () => {
    const { db, state } = fixture();

    await assert.rejects(
        invoke(db, { customer: null }),
        error => error.status === 401
    );

    assert.equal(state.transactions, 0);
});

await test("Only approved shipping fields written", async () => {
    const { db, state } = fixture({
        isAdmin: false,
        stripeCustomerId: "cus_example123"
    });

    await invoke(db);

    assert.deepEqual(
        Object.keys(state.committed).sort(),
        [
            "shippingAddresses",
            "primaryShippingAddress",
            "shippingRevision",
            "shippingSyncStatus",
            "updatedAt"
        ].sort()
    );
});

await test("Private billing identifier excluded from response", async () => {
    const { db } = fixture({
        stripeCustomerId: "cus_example123"
    });

    const result = await invoke(db);

    assert.equal(
        Object.hasOwn(result, "stripeCustomerId"),
        false
    );
});

await test("Transaction failure cannot report success", async () => {
    const { db, state } = fixture({}, {
        failCommit: true
    });

    await assert.rejects(
        invoke(db),
        /Simulated transaction failure/
    );

    assert.equal(state.committed, null);
});

await test("Production entry point remains maintenance protected", async () => {
    const { db, state } = fixture();

    await assert.rejects(
        persistShippingAddresses({
            db,
            customer,
            body,
            expectedRevision: 0
        }),
        error => error.status === 503
    );

    assert.equal(state.transactions, 0);
    assert.equal(state.writes, 0);
});

assert.equal(passed, 25);

console.log(
    `Shipping transaction tests passed: ${passed}/25`
);
