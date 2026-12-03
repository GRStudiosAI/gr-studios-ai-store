import assert from "node:assert/strict";

import {
    validateShippingAddress,
    validateShippingAddresses,
    validateShippingRequest
} from "./shippingValidation.js";

const customer = { uid: "customer_123" };

const sample = {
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

const copy = () => structuredClone(sample);

const request = (overrides = {}) => ({
    userId: customer.uid,
    shippingAddresses: [copy()],
    primaryAddressIndex: 0,
    ...overrides
});

let passed = 0;

function test(name, fn) {
    fn();
    passed++;
    console.log(`[PASS] ${name}`);
}

function denied(fn, status = 400) {
    assert.throws(
        fn,
        error => error.status === status
    );
}

test("Valid shipping address accepted", () => {
    assert.deepEqual(
        validateShippingAddress(copy()),
        sample
    );
});

test("Whitespace normalized", () => {
    const value = copy();
    value.name = "  Test Customer  ";

    assert.equal(
        validateShippingAddress(value).name,
        sample.name
    );
});

test("Country normalized", () => {
    const value = copy();
    value.address.country = "us";

    assert.equal(
        validateShippingAddress(value).address.country,
        "US"
    );
});

test("Optional apartment field supported", () => {
    const value = copy();
    delete value.address.line2;

    assert.equal(
        validateShippingAddress(value).address.line2,
        ""
    );
});

test("International address supported", () => {
    const value = copy();
    value.address.country = "GB";
    value.address.state = "";

    assert.equal(
        validateShippingAddress(value).address.country,
        "GB"
    );
});

test("Missing customer name rejected", () => {
    const value = copy();
    delete value.name;
    denied(() => validateShippingAddress(value));
});

test("Empty street address rejected", () => {
    const value = copy();
    value.address.line1 = "";
    denied(() => validateShippingAddress(value));
});

test("Empty city rejected", () => {
    const value = copy();
    value.address.city = "";
    denied(() => validateShippingAddress(value));
});

test("Invalid country rejected", () => {
    const value = copy();
    value.address.country = "USA";
    denied(() => validateShippingAddress(value));
});

test("Numeric postal code rejected", () => {
    const value = copy();
    value.address.postal_code = 12345;
    denied(() => validateShippingAddress(value));
});

test("Oversized name rejected", () => {
    const value = copy();
    value.name = "A".repeat(151);
    denied(() => validateShippingAddress(value));
});

test("Oversized street rejected", () => {
    const value = copy();
    value.address.line1 = "A".repeat(201);
    denied(() => validateShippingAddress(value));
});

test("Control characters rejected", () => {
    const value = copy();
    value.name = "Customer\nInjected";
    denied(() => validateShippingAddress(value));
});

test("Unexpected address property rejected", () => {
    const value = copy();
    value.address.isAdmin = true;
    denied(() => validateShippingAddress(value));
});

test("Unexpected shipping property rejected", () => {
    const value = copy();
    value.stripeCustomerId = "cus_invalid";
    denied(() => validateShippingAddress(value));
});

test("Missing address object rejected", () => {
    denied(() => validateShippingAddress({
        name: "Test Customer"
    }));
});

test("Array address rejected", () => {
    denied(() => validateShippingAddress([]));
});

test("Null address rejected", () => {
    denied(() => validateShippingAddress(null));
});

test("Multiple addresses accepted", () => {
    assert.equal(
        validateShippingAddresses([
            copy(),
            copy()
        ]).length,
        2
    );
});

test("Maximum address collection accepted", () => {
    assert.equal(
        validateShippingAddresses(
            Array.from({ length: 20 }, copy)
        ).length,
        20
    );
});

test("Oversized address collection rejected", () => {
    denied(() => validateShippingAddresses(
        Array.from({ length: 21 }, copy)
    ));
});

test("Invalid address collection rejected", () => {
    denied(() => validateShippingAddresses({}));
});

test("Authenticated shipping request accepted", () => {
    const result = validateShippingRequest(
        customer,
        request()
    );

    assert.equal(result.uid, customer.uid);
    assert.deepEqual(result.primaryAddress, sample);
});

test("Unauthenticated request rejected", () => {
    denied(
        () => validateShippingRequest(null, request()),
        401
    );
});

test("Cross-account shipping request rejected", () => {
    denied(
        () => validateShippingRequest(
            customer,
            request({ userId: "other_customer" })
        ),
        403
    );
});

test("Invalid primary address index rejected", () => {
    denied(() => validateShippingRequest(
        customer,
        request({ primaryAddressIndex: 1 })
    ));
});

test("Negative primary address index rejected", () => {
    denied(() => validateShippingRequest(
        customer,
        request({ primaryAddressIndex: -1 })
    ));
});

test("Fractional primary address index rejected", () => {
    denied(() => validateShippingRequest(
        customer,
        request({ primaryAddressIndex: 0.5 })
    ));
});

test("Deleting final address supported", () => {
    const result = validateShippingRequest(
        customer,
        request({
            shippingAddresses: [],
            primaryAddressIndex: null
        })
    );

    assert.equal(result.shippingAddresses.length, 0);
    assert.equal(result.primaryAddress, null);
});

test("Invalid empty collection index rejected", () => {
    denied(() => validateShippingRequest(
        customer,
        request({ shippingAddresses: [] })
    ));
});

test("Protected profile fields rejected", () => {
    denied(() => validateShippingRequest(
        customer,
        request({ isAdmin: true })
    ));
});

test("Client supplied billing identifier rejected", () => {
    denied(() => validateShippingRequest(
        customer,
        request({ stripeCustomerId: "cus_invalid" })
    ));
});

test("Shipping validation result immutable", () => {
    const result = validateShippingRequest(
        customer,
        request()
    );

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.shippingAddresses));
    assert.ok(Object.isFrozen(result.primaryAddress));
    assert.ok(Object.isFrozen(result.primaryAddress.address));
});

console.log(
    `Shipping validation tests passed: ${passed}/${passed}`
);