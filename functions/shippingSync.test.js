import assert from "node:assert/strict";

import {
    prepareShippingSynchronization,
    prepareOwnedShippingSynchronization
} from "./shippingSync.js";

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

const profile = {
    uid: customer.uid,
    stripeCustomerId: "cus_example123",
    shippingRevision: 1,
    shippingSyncStatus: "pending",
    primaryShippingAddress: address
};

let passed = 0;

async function test(name, fn) {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
}

function invoke(overrides = {}) {
    return prepareShippingSynchronization({
        customer,
        profile,
        expectedRevision: 1,
        ...overrides
    });
}

await test("Pending shipping synchronization prepared", () => {
    const result = invoke();
    assert.equal(result.required, true);
    assert.equal(result.revision, 1);
});

await test("Primary address preserved", () => {
    const result = invoke();
    assert.equal(result.shipping.name, address.name);
    assert.equal(
        result.shipping.address.line1,
        address.address.line1
    );
});

await test("Unauthenticated customer denied", () => {
    assert.throws(
        () => invoke({ customer: null }),
        error => error.status === 401
    );
});

await test("Cross-account profile denied", () => {
    assert.throws(
        () => invoke({
            profile: {
                ...profile,
                uid: "other_customer"
            }
        }),
        error => error.status === 403
    );
});

await test("Missing profile denied", () => {
    assert.throws(
        () => invoke({ profile: null }),
        error => error.status === 403
    );
});

await test("Stale revision denied", () => {
    assert.throws(
        () => invoke({ expectedRevision: 2 }),
        error => error.status === 409
    );
});

await test("Negative revision denied", () => {
    assert.throws(
        () => invoke({ expectedRevision: -1 }),
        error => error.status === 400
    );
});

await test("Zero revision denied", () => {
    assert.throws(
        () => invoke({ expectedRevision: 0 }),
        error => error.status === 400
    );
});

await test("Fractional revision denied", () => {
    assert.throws(
        () => invoke({ expectedRevision: 1.5 }),
        error => error.status === 400
    );
});

await test("Missing revision denied", () => {
    assert.throws(
        () => invoke({ expectedRevision: undefined }),
        error => error.status === 400
    );
});

await test("Customer without billing profile supported", () => {
    const result = invoke({
        profile: {
            ...profile,
            stripeCustomerId: null
        }
    });

    assert.equal(result.required, false);
});

await test("Already synchronized revision skipped", () => {
    const result = invoke({
        profile: {
            ...profile,
            shippingSyncStatus: "synced"
        }
    });

    assert.equal(result.required, false);
});

await test("Failed synchronization can be prepared again", () => {
    const result = invoke({
        profile: {
            ...profile,
            shippingSyncStatus: "failed"
        }
    });

    assert.equal(result.required, true);
});

await test("Unknown synchronization status denied", () => {
    assert.throws(
        () => invoke({
            profile: {
                ...profile,
                shippingSyncStatus: "unknown"
            }
        }),
        error => error.status === 409
    );
});

await test("Final address removal prepared", () => {
    const result = invoke({
        profile: {
            ...profile,
            primaryShippingAddress: null
        }
    });

    assert.equal(result.shipping, "");
});

await test("Malformed primary address denied", () => {
    assert.throws(
        () => invoke({
            profile: {
                ...profile,
                primaryShippingAddress: {}
            }
        }),
        error => error.status === 400
    );
});

await test("Retry uses identical idempotency key", () => {
    assert.equal(
        invoke().idempotencyKey,
        invoke().idempotencyKey
    );
});

await test("New revision uses a different idempotency key", () => {
    const next = invoke({
        expectedRevision: 2,
        profile: {
            ...profile,
            shippingRevision: 2
        }
    });

    assert.notEqual(
        next.idempotencyKey,
        invoke().idempotencyKey
    );
});

await test("Changed address uses a different idempotency key", () => {
    const changed = invoke({
        profile: {
            ...profile,
            primaryShippingAddress: {
                ...address,
                address: {
                    ...address.address,
                    line1: "200 Example Street"
                }
            }
        }
    });

    assert.notEqual(
        changed.idempotencyKey,
        invoke().idempotencyKey
    );
});

await test("Billing identifier changes invalidate retry key", () => {
    const changed = invoke({
        profile: {
            ...profile,
            stripeCustomerId: "cus_different123"
        }
    });

    assert.notEqual(
        changed.idempotencyKey,
        invoke().idempotencyKey
    );
});

await test("Idempotency key excludes readable customer data", () => {
    const result = invoke();

    assert.match(
        result.idempotencyKey,
        /^store-shipping-[a-f0-9]{64}$/
    );

    assert.equal(
        result.idempotencyKey.includes(customer.uid),
        false
    );
});

await test("Prepared synchronization result immutable", () => {
    assert.equal(Object.isFrozen(invoke()), true);
});

await test("Maintenance blocks synchronization preparation", async () => {
    let calls = 0;

    const db = {
        collection() {
            calls++;
            throw new Error("Unexpected database access");
        }
    };

    await assert.rejects(
        prepareOwnedShippingSynchronization({
            db,
            stripe: null,
            customer,
            expectedRevision: 1,
            expectedLiveMode: true
        }),
        error => error.status === 503
    );

    assert.equal(calls, 0);
});

await test("Unauthenticated synchronization denied", async () => {
    await assert.rejects(
        prepareOwnedShippingSynchronization({
            db: null,
            stripe: null,
            customer: null,
            expectedRevision: 1,
            expectedLiveMode: true
        }),
        error => error.status === 401
    );
});

assert.equal(passed, 24);

console.log(
    `Shipping synchronization tests passed: ${passed}/24`
);
