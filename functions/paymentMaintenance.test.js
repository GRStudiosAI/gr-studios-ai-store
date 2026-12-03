import assert from "node:assert/strict";

import {
    PAYMENT_MAINTENANCE,
    requirePaymentAvailability,
    getPaymentAvailability
} from "./paymentMaintenance.js";

let passed = 0;

function test(name, callback) {
    callback();
    passed++;
    console.log(`[PASS] ${name}`);
}

function unavailable(operation) {
    assert.throws(
        () => requirePaymentAvailability(operation),
        error => error.status === 503
    );
}

test("Checkout disabled during migration", () => {
    unavailable("checkout");
});

test("Shipping mutations disabled during migration", () => {
    unavailable("shipping");
});

test("Billing portal disabled during migration", () => {
    unavailable("billingPortal");
});

test("Webhook processing disabled during migration", () => {
    unavailable("webhookProcessing");
});

test("Unknown payment operation denied", () => {
    unavailable("unknown");
});

test("Missing payment operation denied", () => {
    unavailable(undefined);
});

test("Null payment operation denied", () => {
    unavailable(null);
});

test("Object payment operation denied", () => {
    unavailable({});
});

test("Prototype operation denied", () => {
    unavailable("__proto__");
});

test("Inherited operation denied", () => {
    unavailable("constructor");
});

test("Maintenance configuration immutable", () => {
    assert.equal(
        Object.isFrozen(PAYMENT_MAINTENANCE),
        true
    );

    assert.throws(() => {
        PAYMENT_MAINTENANCE.checkout = false;
    }, TypeError);

    unavailable("checkout");
});

test("Availability status correctly reports disabled operations", () => {
    assert.deepEqual(
        getPaymentAvailability(),
        {
            checkout: false,
            shipping: false,
            billingPortal: false,
            webhookProcessing: false
        }
    );
});

test("Availability response immutable", () => {
    const status = getPaymentAvailability();

    assert.equal(Object.isFrozen(status), true);

    assert.throws(() => {
        status.checkout = true;
    }, TypeError);
});

test("All payment operations default to maintenance", () => {
    for (const operation of Object.keys(
        PAYMENT_MAINTENANCE
    )) {
        assert.equal(
            PAYMENT_MAINTENANCE[operation],
            true
        );

        unavailable(operation);
    }
});

assert.equal(passed, 14);

console.log(
    `Payment maintenance tests passed: ${passed}/14`
);
