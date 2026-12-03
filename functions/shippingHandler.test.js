import assert from "node:assert/strict";

import {
    validateShippingHandlerRequest,
    createShippingHandler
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

const body = {
    userId: customer.uid,
    shippingAddresses: [{
        name: "Example Customer",
        address: {
            line1: "123 Example Street",
            city: "Example City",
            state: "MN",
            postal_code: "00000",
            country: "US"
        }
    }],
    primaryAddressIndex: 0,
    expectedRevision: 0
};

function denied(input, status) {
    assert.throws(
        () => validateShippingHandlerRequest(
            customer,
            input
        ),
        error => error.status === status
    );
}

await test("Valid shipping request accepted", () => {
    const result =
        validateShippingHandlerRequest(customer, body);

    assert.equal(result.expectedRevision, 0);
    assert.equal(result.body.userId, customer.uid);
});

await test("Revision separated from address payload", () => {
    const result =
        validateShippingHandlerRequest(customer, body);

    assert.equal(
        Object.hasOwn(result.body, "expectedRevision"),
        false
    );
});

await test("Missing revision denied", () => {
    const { expectedRevision, ...input } = body;
    denied(input, 400);
});

await test("Negative revision denied", () => {
    denied({ ...body, expectedRevision: -1 }, 400);
});

await test("Fractional revision denied", () => {
    denied({ ...body, expectedRevision: 1.5 }, 400);
});

await test("String revision denied", () => {
    denied({ ...body, expectedRevision: "1" }, 400);
});

await test("Unsafe revision denied", () => {
    denied({
        ...body,
        expectedRevision: Number.MAX_SAFE_INTEGER + 1
    }, 400);
});

await test("Cross-account request denied", () => {
    denied({ ...body, userId: "another_customer" }, 403);
});

await test("Client billing identifier denied", () => {
    denied({ ...body, stripeCustomerId: "cus_example" }, 400);
});

await test("Client synchronization lock denied", () => {
    denied({ ...body, shippingSyncLock: {} }, 400);
});

await test("Client synchronization status denied", () => {
    denied({ ...body, shippingSyncStatus: "synced" }, 400);
});

await test("Invalid primary address denied", () => {
    denied({ ...body, primaryAddressIndex: 5 }, 400);
});

await test("Final address removal accepted", () => {
    const result = validateShippingHandlerRequest(
        customer,
        {
            ...body,
            shippingAddresses: [],
            primaryAddressIndex: null
        }
    );

    assert.deepEqual(result.body.shippingAddresses, []);
});

let databaseCalls = 0;
let stripeCalls = 0;

const handler = createShippingHandler({
    auth: {
        async verifyIdToken(token) {
            if (token !== "valid-token") {
                throw new Error("Invalid token");
            }

            return customer;
        }
    },
    db: {
        collection() {
            databaseCalls++;
            throw new Error("Unexpected database access");
        },
        runTransaction() {
            databaseCalls++;
            throw new Error("Unexpected transaction");
        }
    },
    getStripe() {
        stripeCalls++;
        throw new Error("Unexpected Stripe access");
    },
    expectedLiveMode: true
});

async function invoke(
    method = "POST",
    token = "valid-token",
    input = body
) {
    const result = {
        headers: {},
        statusCode: 0,
        payload: null
    };

    const response = {
        set(name, value) {
            result.headers[name] = value;
            return this;
        },
        status(code) {
            result.statusCode = code;
            return this;
        },
        json(payload) {
            result.payload = payload;
            return this;
        }
    };

    await handler({
        method,
        headers: token
            ? { authorization: `Bearer ${token}` }
            : {},
        body: input
    }, response);

    return result;
}

await test("Shipping maintenance blocks mutation", async () => {
    const result = await invoke();
    assert.equal(result.statusCode, 503);
});

await test("Unsupported HTTP method denied", async () => {
    const result = await invoke("GET");
    assert.equal(result.statusCode, 405);
    assert.equal(result.headers.Allow, "POST");
});

await test("Anonymous request denied", async () => {
    const result = await invoke("POST", null);
    assert.equal(result.statusCode, 401);
});

await test("Invalid token denied", async () => {
    const result = await invoke("POST", "invalid-token");
    assert.equal(result.statusCode, 401);
});

await test("Cross-account HTTP request denied", async () => {
    const result = await invoke(
        "POST",
        "valid-token",
        { ...body, userId: "another_customer" }
    );

    assert.equal(result.statusCode, 403);
});

await test("Shipping responses cannot be cached", async () => {
    const result = await invoke();

    assert.equal(
        result.headers["Cache-Control"],
        "no-store"
    );
});

await test("Maintenance prevents database access", () => {
    assert.equal(databaseCalls, 0);
});

await test("Maintenance prevents Stripe access", () => {
    assert.equal(stripeCalls, 0);
});

console.log(
    `Shipping handler tests passed: ${passed}/${passed}`
);