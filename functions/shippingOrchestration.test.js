import assert from "node:assert/strict";

import {
    synchronizeCustomerShipping,
    executeShippingOrchestration
} from "./shippingOrchestration.js";

let passed = 0;

async function test(name, callback) {
    await callback();
    passed++;
    console.log(`[PASS] ${name}`);
}

function fixture() {
    const calls = [];

    const customer = {
        uid: "customer123"
    };

    const shipping = {
        name: "Test Customer",
        address: {
            line1: "100 Test Street",
            line2: "",
            city: "Test City",
            state: "MN",
            postal_code: "00000",
            country: "US"
        }
    };

    const operation = {
        required: true,
        revision: 3,
        operationId:
            "12345678-1234-1234-1234-123456789abc",
        stripeCustomerId: "cus_Test123",
        shipping,
        idempotencyKey: "store-shipping-test-key"
    };

    const input = {
        db: {},
        customer,
        expectedRevision: 3,
        expectedLiveMode: false,
        stripe: {
            customers: {
                async update(id, body, options) {
                    calls.push({
                        type: "update",
                        id,
                        body,
                        options
                    });

                    return {
                        id,
                        livemode: false,
                        metadata: {
                            userId: customer.uid
                        }
                    };
                }
            }
        }
    };

    const dependencies = {
        async acquire(value) {
            calls.push({
                type: "acquire",
                value
            });

            return operation;
        },

        async verifyBilling(value) {
            calls.push({
                type: "verify",
                value
            });

            return {
                uid: customer.uid,
                stripeCustomerId:
                    operation.stripeCustomerId
            };
        },

        async release(value) {
            calls.push({
                type: "release",
                value
            });

            return {
                released: true,
                shippingRevision: 3,
                synchronization: value.status
            };
        }
    };

    return {
        calls,
        input,
        operation,
        dependencies,
        run() {
            return executeShippingOrchestration(
                input,
                dependencies
            );
        }
    };
}

await test("Complete synchronization succeeds", async () => {
    const f = fixture();

    assert.deepEqual(await f.run(), {
        shippingRevision: 3,
        synchronization: "synced"
    });
});

await test("Correct execution order", async () => {
    const f = fixture();

    await f.run();

    assert.deepEqual(
        f.calls.map(call => call.type),
        ["acquire", "verify", "update", "release"]
    );
});

await test("Trusted billing identifier used", async () => {
    const f = fixture();

    await f.run();

    assert.equal(
        f.calls[2].id,
        f.operation.stripeCustomerId
    );
});

await test("Trusted shipping address used", async () => {
    const f = fixture();

    await f.run();

    assert.deepEqual(
        f.calls[2].body,
        { shipping: f.operation.shipping }
    );
});

await test("Existing idempotency key preserved", async () => {
    const f = fixture();

    await f.run();

    assert.equal(
        f.calls[2].options.idempotencyKey,
        f.operation.idempotencyKey
    );
});

await test("Final shipping address removal preserved", async () => {
    const f = fixture();

    f.operation.shipping = "";

    await f.run();

    assert.equal(
        f.calls[2].body.shipping,
        ""
    );
});

await test("Correct operation lock released", async () => {
    const f = fixture();

    await f.run();

    assert.equal(
        f.calls[3].value.operationId,
        f.operation.operationId
    );

    assert.equal(
        f.calls[3].value.expectedRevision,
        3
    );

    assert.equal(
        f.calls[3].value.status,
        "synced"
    );
});

await test("Private operation fields excluded", async () => {
    const f = fixture();
    const result = await f.run();

    assert.deepEqual(
        Object.keys(result).sort(),
        ["shippingRevision", "synchronization"]
    );
});

await test("Synchronization response immutable", async () => {
    const f = fixture();

    assert.equal(
        Object.isFrozen(await f.run()),
        true
    );
});

await test("Unnecessary synchronization skipped", async () => {
    const f = fixture();

    f.operation.required = false;

    assert.deepEqual(await f.run(), {
        shippingRevision: 3,
        synchronization: "not_needed"
    });

    assert.equal(f.calls.length, 1);
});

await test("Unauthenticated operation denied", async () => {
    const f = fixture();

    f.input.customer = null;

    await assert.rejects(
        f.run(),
        error => error.status === 401
    );

    assert.equal(f.calls.length, 0);
});

await test("Invalid shipping revision denied", async () => {
    const f = fixture();

    f.input.expectedRevision = 0;

    await assert.rejects(
        f.run(),
        error => error.status === 400
    );

    assert.equal(f.calls.length, 0);
});

await test("Missing payment environment denied", async () => {
    const f = fixture();

    delete f.input.expectedLiveMode;

    await assert.rejects(
        f.run(),
        error => error.status === 503
    );

    assert.equal(f.calls.length, 0);
});

await test("Failed acquisition prevents provider update", async () => {
    const f = fixture();

    f.dependencies.acquire = async () => {
        throw new Error("Acquisition failed");
    };

    await assert.rejects(f.run());

    assert.equal(f.calls.length, 0);
});

await test("Billing ownership failure prevents update", async () => {
    const f = fixture();

    f.dependencies.verifyBilling = async () => {
        throw new Error("Private provider information");
    };

    await assert.rejects(
        f.run(),
        error =>
            error.status === 503 &&
            error.message === "Billing verification unavailable"
    );

    assert.deepEqual(
        f.calls.map(call => call.type),
        ["acquire", "release"]
    );

    assert.equal(
        f.calls[1].value.status,
        "failed"
    );
});

await test("Changed billing identifier prevents update", async () => {
    const f = fixture();

    f.dependencies.verifyBilling = async () => ({
        uid: "customer123",
        stripeCustomerId: "cus_Different"
    });

    await assert.rejects(
        f.run(),
        error => error.status === 409
    );

    assert.equal(
        f.calls.some(call => call.type === "update"),
        false
    );
});

await test("Cross-account billing result denied", async () => {
    const f = fixture();

    f.dependencies.verifyBilling = async () => ({
        uid: "differentCustomer",
        stripeCustomerId: "cus_Test123"
    });

    await assert.rejects(
        f.run(),
        error => error.status === 409
    );

    assert.equal(
        f.calls.some(call => call.type === "update"),
        false
    );
});

await test("Uncertain provider failure preserves lock", async () => {
    const f = fixture();

    f.input.stripe.customers.update = async () => {
        throw new Error("Private provider error");
    };

    await assert.rejects(
        f.run(),
        error =>
            error.status === 503 &&
            error.message ===
                "Shipping synchronization requires recovery"
    );

    assert.equal(
        f.calls.some(call => call.type === "release"),
        false
    );
});

await test("Invalid provider response preserves lock", async () => {
    const f = fixture();

    f.input.stripe.customers.update = async () => null;

    await assert.rejects(
        f.run(),
        error => error.status === 503
    );

    assert.equal(
        f.calls.some(call => call.type === "release"),
        false
    );
});

await test("Provider environment mismatch preserves lock", async () => {
    const f = fixture();

    f.input.stripe.customers.update = async () => ({
        id: "cus_Test123",
        livemode: true,
        metadata: {
            userId: "customer123"
        }
    });

    await assert.rejects(
        f.run(),
        error => error.status === 503
    );

    assert.equal(
        f.calls.some(call => call.type === "release"),
        false
    );
});

await test("Provider ownership mismatch preserves lock", async () => {
    const f = fixture();

    f.input.stripe.customers.update = async () => ({
        id: "cus_Test123",
        livemode: false,
        metadata: {
            userId: "anotherCustomer"
        }
    });

    await assert.rejects(
        f.run(),
        error => error.status === 503
    );

    assert.equal(
        f.calls.some(call => call.type === "release"),
        false
    );
});

await test("Failed lock release cannot report success", async () => {
    const f = fixture();

    f.dependencies.release = async () => {
        throw new Error("Transaction failed");
    };

    await assert.rejects(
        f.run(),
        error => error.status === 503
    );
});

await test("Invalid release response cannot report success", async () => {
    const f = fixture();

    f.dependencies.release = async () => ({
        released: false
    });

    await assert.rejects(
        f.run(),
        error => error.status === 503
    );
});

await test("Failed cleanup requires recovery", async () => {
    const f = fixture();

    f.dependencies.verifyBilling = async () => {
        throw new Error("Verification failed");
    };

    f.dependencies.release = async () => {
        throw new Error("Release failed");
    };

    await assert.rejects(
        f.run(),
        error =>
            error.status === 503 &&
            error.message ===
                "Shipping synchronization requires recovery"
    );
});

await test("Production synchronization remains disabled", async () => {
    await assert.rejects(
        synchronizeCustomerShipping({}),
        error => error.status === 503
    );
});

console.log(
    `Shipping orchestration tests passed: ${passed}/25`
);

assert.equal(passed, 25);
