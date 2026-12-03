import assert from "node:assert/strict";

import {
    executeShippingHandler,
    validateShippingHandlerRequest
} from "./shippingHandler.js";

let passed = 0;

async function test(name, execute) {
    await execute();
    passed++;
    console.log(`[PASS] ${name}`);
}

const customer = {
    uid: "customer_123"
};

const address = {
    name: "Example Customer",
    address: {
        line1: "123 Example Street",
        city: "Example City",
        state: "MN",
        postal_code: "00000",
        country: "US"
    }
};

function fixture({
    status = "pending",
    addresses = [address],
    revision = 0,
    persistenceFailure = false,
    synchronizationFailure = false,
    stripeFailure = false,
    invalidSyncResponse = false
} = {}) {
    const calls = [];
    const db = {};
    const stripe = {};

    const input = validateShippingHandlerRequest(
        customer,
        {
            userId: customer.uid,
            shippingAddresses: addresses,
            primaryAddressIndex:
                addresses.length ? 0 : null,
            expectedRevision: revision
        }
    );

    const parameters = {
        db,
        customer,
        input,
        expectedLiveMode: true,
        getStripe() {
            calls.push("stripe");

            if (stripeFailure) {
                throw new Error("Provider unavailable");
            }

            return stripe;
        }
    };

    const dependencies = {
        async persist(request) {
            calls.push("persist");

            assert.equal(request.db, db);
            assert.equal(request.customer.uid, customer.uid);
            assert.equal(request.expectedRevision, revision);

            assert.equal(
                Object.hasOwn(
                    request.body,
                    "expectedRevision"
                ),
                false
            );

            if (persistenceFailure) {
                throw new Error("Persistence failed");
            }

            return {
                shippingAddresses: addresses,
                primaryAddress: addresses[0] ?? null,
                shippingRevision: revision + 1,
                synchronization: status,
                stripeCustomerId: "private_billing_id",
                operationId: "private_operation_id"
            };
        },

        async synchronize(request) {
            calls.push("synchronize");

            assert.equal(request.db, db);
            assert.equal(request.stripe, stripe);
            assert.equal(request.customer.uid, customer.uid);
            assert.equal(request.expectedRevision, revision + 1);
            assert.equal(request.expectedLiveMode, true);

            if (synchronizationFailure) {
                throw new Error("Synchronization failed");
            }

            return {
                shippingRevision: invalidSyncResponse
                    ? revision + 2
                    : revision + 1,
                synchronization: "synced"
            };
        }
    };

    return {
        calls,
        parameters,
        dependencies,
        run() {
            return executeShippingHandler(
                parameters,
                dependencies
            );
        }
    };
}

await test("Complete shipping execution succeeds", async () => {
    const f = fixture();
    const result = await f.run();

    assert.equal(result.synchronization, "synced");
    assert.equal(result.shippingRevision, 1);
});

await test("Correct shipping execution order", async () => {
    const f = fixture();
    await f.run();

    assert.deepEqual(f.calls, [
        "persist",
        "stripe",
        "synchronize"
    ]);
});

await test("Saved shipping addresses preserved", async () => {
    const result = await fixture().run();

    assert.deepEqual(result.shippingAddresses, [address]);
    assert.deepEqual(result.primaryAddress, address);
});

await test("Existing shipping revision incremented", async () => {
    const result = await fixture({
        revision: 12
    }).run();

    assert.equal(result.shippingRevision, 13);
});

await test("Customer without billing profile supported", async () => {
    const f = fixture({
        status: "not_required"
    });

    const result = await f.run();

    assert.equal(result.synchronization, "not_required");
    assert.deepEqual(f.calls, ["persist"]);
});

await test("Final shipping address deletion supported", async () => {
    const result = await fixture({
        addresses: []
    }).run();

    assert.deepEqual(result.shippingAddresses, []);
    assert.equal(result.primaryAddress, null);
});

await test("Persistence failure prevents Stripe access", async () => {
    const f = fixture({
        persistenceFailure: true
    });

    await assert.rejects(() => f.run());

    assert.deepEqual(f.calls, ["persist"]);
});

await test("Synchronization failure preserves saved addresses", async () => {
    const result = await fixture({
        synchronizationFailure: true
    }).run();

    assert.equal(result.synchronization, "unconfirmed");
    assert.equal(result.shippingRevision, 1);
    assert.deepEqual(result.shippingAddresses, [address]);
});

await test("Stripe initialization failure preserves saved addresses", async () => {
    const f = fixture({
        stripeFailure: true
    });

    const result = await f.run();

    assert.equal(result.synchronization, "unconfirmed");
    assert.deepEqual(f.calls, ["persist", "stripe"]);
});

await test("Incorrect synchronization revision cannot report success", async () => {
    const result = await fixture({
        invalidSyncResponse: true
    }).run();

    assert.equal(result.synchronization, "unconfirmed");
});

await test("Private billing fields excluded", async () => {
    const result = await fixture().run();

    assert.equal(
        Object.hasOwn(result, "stripeCustomerId"),
        false
    );

    assert.equal(
        Object.hasOwn(result, "operationId"),
        false
    );
});

await test("Response contains only approved fields", async () => {
    const result = await fixture().run();

    assert.deepEqual(
        Object.keys(result).sort(),
        [
            "primaryAddress",
            "shippingAddresses",
            "shippingRevision",
            "synchronization"
        ].sort()
    );
});

await test("Missing payment environment denied", async () => {
    const f = fixture();

    f.parameters.expectedLiveMode = undefined;

    await assert.rejects(
        () => f.run(),
        error => error.status === 503
    );

    assert.deepEqual(f.calls, []);
});

await test("Cross-account execution denied", async () => {
    const f = fixture();

    f.parameters.input = {
        ...f.parameters.input,
        body: {
            ...f.parameters.input.body,
            userId: "another_customer"
        }
    };

    await assert.rejects(
        () => f.run(),
        error => error.status === 403
    );

    assert.deepEqual(f.calls, []);
});

await test("Shipping response immutable", async () => {
    const result = await fixture().run();

    assert.equal(Object.isFrozen(result), true);
});

assert.equal(passed, 15);

console.log(
    `Shipping handler integration tests passed: ${passed}/15`
);