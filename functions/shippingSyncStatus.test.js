import assert from "node:assert/strict";

import {
    executeShippingSyncStatusTransaction,
    persistShippingSyncStatus
} from "./shippingSyncStatus.js";

const customer = { uid: "customer_123" };

const profile = {
    uid: customer.uid,
    stripeCustomerId: "cus_example123",
    shippingRevision: 1,
    shippingSyncStatus: "pending"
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
    transactionFailure = false
} = {}) {
    const writes = [];
    const collections = [];
    const documents = [];

    const reference = {};

    const db = {
        collection(name) {
            collections.push(name);

            return {
                doc(uid) {
                    documents.push(uid);
                    return reference;
                }
            };
        },

        async runTransaction(fn) {
            const result = await fn({
                async get(ref) {
                    assert.equal(ref, reference);

                    return {
                        exists,
                        data: () => stored
                    };
                },

                update(ref, data) {
                    assert.equal(ref, reference);
                    writes.push(data);
                }
            });

            if (transactionFailure) {
                writes.length = 0;
                throw new Error("Transaction failed");
            }

            return result;
        }
    };

    return {
        db,
        writes,
        collections,
        documents
    };
}

function invoke(f, overrides = {}) {
    return executeShippingSyncStatusTransaction({
        db: f.db,
        customer,
        expectedRevision: 1,
        stripeCustomerId: "cus_example123",
        status: "synced",
        ...overrides
    });
}

await test("Successful synchronization recorded", async () => {
    const f = fixture();
    const result = await invoke(f);

    assert.equal(result.synchronization, "synced");
    assert.equal(result.changed, true);
    assert.equal(f.writes[0].shippingSyncStatus, "synced");
});

await test("Failed synchronization recorded", async () => {
    const f = fixture();

    const result = await invoke(f, {
        status: "failed"
    });

    assert.equal(result.synchronization, "failed");
    assert.equal(f.writes[0].shippingSyncStatus, "failed");
});

await test("Correct customer collection selected", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(f.collections, ["users"]);
});

await test("Correct customer document selected", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(f.documents, [customer.uid]);
});

await test("Only approved status fields written", async () => {
    const f = fixture();
    await invoke(f);

    assert.deepEqual(
        Object.keys(f.writes[0]).sort(),
        ["shippingSyncStatus", "updatedAt"].sort()
    );
});

await test("Shipping revision preserved", async () => {
    const f = fixture();
    const result = await invoke(f);

    assert.equal(result.shippingRevision, 1);
    assert.equal(
        Object.hasOwn(f.writes[0], "shippingRevision"),
        false
    );
});

await test("Shipping addresses cannot be overwritten", async () => {
    const f = fixture();
    await invoke(f);

    assert.equal(
        Object.hasOwn(f.writes[0], "shippingAddresses"),
        false
    );

    assert.equal(
        Object.hasOwn(f.writes[0], "primaryShippingAddress"),
        false
    );
});

await test("Unauthenticated customer denied", async () => {
    const f = fixture();

    await assert.rejects(
        invoke(f, { customer: null }),
        error => error.status === 401
    );

    assert.equal(f.writes.length, 0);
});

await test("Missing customer profile denied", async () => {
    const f = fixture({ exists: false });

    await assert.rejects(
        invoke(f),
        error => error.status === 404
    );

    assert.equal(f.writes.length, 0);
});

await test("Cross-account profile denied", async () => {
    const f = fixture({
        stored: {
            ...profile,
            uid: "other_customer"
        }
    });

    await assert.rejects(
        invoke(f),
        error => error.status === 403
    );

    assert.equal(f.writes.length, 0);
});

await test("Newer shipping revision protected", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingRevision: 2
        }
    });

    await assert.rejects(
        invoke(f),
        error => error.status === 409
    );

    assert.equal(f.writes.length, 0);
});

await test("Changed billing identifier protected", async () => {
    const f = fixture({
        stored: {
            ...profile,
            stripeCustomerId: "cus_changed123"
        }
    });

    await assert.rejects(
        invoke(f),
        error => error.status === 409
    );

    assert.equal(f.writes.length, 0);
});

await test("Invalid billing identifier denied", async () => {
    const f = fixture();

    await assert.rejects(
        invoke(f, {
            stripeCustomerId: "invalid"
        }),
        error =>
            error.status === 409 &&
            error.message === "Invalid billing profile"
    );

    assert.equal(f.writes.length, 0);
    assert.equal(f.collections.length, 0);
});

await test("Negative revision denied", async () => {
    const f = fixture();

    await assert.rejects(
        invoke(f, { expectedRevision: -1 }),
        error => error.status === 400
    );
});

await test("Zero revision denied", async () => {
    const f = fixture();

    await assert.rejects(
        invoke(f, { expectedRevision: 0 }),
        error => error.status === 400
    );
});

await test("Fractional revision denied", async () => {
    const f = fixture();

    await assert.rejects(
        invoke(f, { expectedRevision: 1.5 }),
        error => error.status === 400
    );
});

await test("Unsupported status denied", async () => {
    const f = fixture();

    await assert.rejects(
        invoke(f, { status: "unknown" }),
        error => error.status === 400
    );

    assert.equal(f.writes.length, 0);
});

await test("Already synchronized revision preserved", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncStatus: "synced"
        }
    });

    const result = await invoke(f);

    assert.equal(result.changed, false);
    assert.equal(f.writes.length, 0);
});

await test("Late failure cannot downgrade synchronized status", async () => {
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
    assert.equal(result.changed, false);
    assert.equal(f.writes.length, 0);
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
    assert.equal(result.changed, true);
});

await test("Repeated failure does not rewrite status", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncStatus: "failed"
        }
    });

    const result = await invoke(f, {
        status: "failed"
    });

    assert.equal(result.changed, false);
    assert.equal(f.writes.length, 0);
});

await test("Unknown stored status denied", async () => {
    const f = fixture({
        stored: {
            ...profile,
            shippingSyncStatus: "unknown"
        }
    });

    await assert.rejects(
        invoke(f),
        error => error.status === 409
    );

    assert.equal(f.writes.length, 0);
});

await test("Private billing identifier excluded", async () => {
    const f = fixture();
    const result = await invoke(f);

    assert.equal(
        Object.hasOwn(result, "stripeCustomerId"),
        false
    );
});

await test("Transaction failure cannot report success", async () => {
    const f = fixture({
        transactionFailure: true
    });

    await assert.rejects(
        invoke(f),
        /Transaction failed/
    );

    assert.equal(f.writes.length, 0);
});

await test("Production entry point remains maintenance protected", async () => {
    const f = fixture();

    await assert.rejects(
        persistShippingSyncStatus({
            db: f.db,
            customer,
            expectedRevision: 1,
            stripeCustomerId: "cus_example123",
            status: "synced"
        }),
        error => error.status === 503
    );

    assert.equal(f.collections.length, 0);
    assert.equal(f.writes.length, 0);
});

await test("Synchronization response immutable", async () => {
    const f = fixture();
    const result = await invoke(f);

    assert.equal(Object.isFrozen(result), true);
});

assert.equal(passed, 26);

console.log(
    `Shipping synchronization status tests passed: ${passed}/26`
);
