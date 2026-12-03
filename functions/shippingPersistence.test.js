import assert from "node:assert/strict";

import {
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

const body = {
    userId: customer.uid,
    shippingAddresses: [address],
    primaryAddressIndex: 0
};

let databaseCalls = 0;
let passed = 0;

const db = {
    collection() {
        databaseCalls++;
        throw new Error("Unexpected database access");
    },

    runTransaction() {
        databaseCalls++;
        throw new Error("Unexpected transaction");
    }
};

async function test(name, fn) {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
}

function invoke(overrides = {}) {
    return persistShippingAddresses({
        db,
        customer,
        body,
        expectedRevision: 0,
        ...overrides
    });
}

await test("Valid shipping mutation blocked during maintenance", async () => {
    await assert.rejects(
        invoke(),
        error => error.status === 503
    );
});

await test("Unauthenticated shipping mutation denied", async () => {
    await assert.rejects(
        invoke({ customer: null }),
        error => error.status === 401
    );
});

await test("Cross-account shipping mutation denied", async () => {
    await assert.rejects(
        invoke({
            body: {
                ...body,
                userId: "other_customer"
            }
        }),
        error => error.status === 403
    );
});

await test("Protected profile mutation denied", async () => {
    await assert.rejects(
        invoke({
            body: {
                ...body,
                isAdmin: true
            }
        }),
        error => error.status === 400
    );
});

await test("Invalid shipping collection denied", async () => {
    await assert.rejects(
        invoke({
            body: {
                ...body,
                shippingAddresses: null
            }
        }),
        error => error.status === 400
    );
});

await test("Final address deletion blocked during maintenance", async () => {
    await assert.rejects(
        invoke({
            body: {
                userId: customer.uid,
                shippingAddresses: [],
                primaryAddressIndex: null
            }
        }),
        error => error.status === 503
    );
});

await test("Maintenance prevents all database access", async () => {
    assert.equal(databaseCalls, 0);
});

assert.equal(passed, 7);

console.log(
    `Shipping persistence maintenance tests passed: ${passed}/7`
);
