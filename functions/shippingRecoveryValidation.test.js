import assert from "node:assert/strict";

import {
    validateShippingRecovery,
    MAX_RECOVERY_AGE_MS
} from "./shippingRecoveryValidation.js";

import {
    prepareShippingSynchronization
} from "./shippingSync.js";

let passed = 0;

function test(name, callback) {
    callback();
    passed++;
    console.log(`[PASS] ${name}`);
}

const now = 1800000000000;

const operationId =
    "12345678-1234-4234-8234-123456789abc";

function fixture() {
    const customer = { uid: "customer123" };

    const profile = {
        uid: customer.uid,
        stripeCustomerId: "cus_Example123",
        shippingRevision: 3,
        shippingSyncStatus: "pending",
        primaryShippingAddress: null
    };

    const prepared = prepareShippingSynchronization({
        customer,
        profile,
        expectedRevision: 3
    });

    profile.shippingSyncLock = {
        operationId,
        revision: 3,
        stripeCustomerId: profile.stripeCustomerId,
        idempotencyKey: prepared.idempotencyKey,
        createdAt: {
            toMillis: () => now - 60000
        }
    };

    return {
        customer,
        profile,
        expectedRevision: 3,
        operationId,
        now
    };
}

function deny(name, change) {
    test(name, () => {
        const input = fixture();
        change(input);

        assert.throws(
            () => validateShippingRecovery(input),
            error =>
                [400, 401, 403, 409].includes(
                    error.status
                )
        );
    });
}

test("Valid recovery metadata accepted", () => {
    const result = validateShippingRecovery(fixture());

    assert.equal(result.shippingRevision, 3);
    assert.equal(result.operationId, operationId);
});

test("Recovery result immutable", () => {
    assert.ok(
        Object.isFrozen(
            validateShippingRecovery(fixture())
        )
    );
});

test("Original idempotency key preserved", () => {
    const input = fixture();

    assert.equal(
        validateShippingRecovery(input).idempotencyKey,
        input.profile.shippingSyncLock.idempotencyKey
    );
});

deny("Unauthenticated recovery denied", input => {
    input.customer = null;
});

deny("Cross-account recovery denied", input => {
    input.profile.uid = "anotherCustomer";
});

deny("Missing profile denied", input => {
    input.profile = null;
});

deny("Missing lock denied", input => {
    input.profile.shippingSyncLock = null;
});

deny("Malformed operation identifier denied", input => {
    input.operationId = "invalid";
});

deny("Different operation denied", input => {
    input.operationId =
        "87654321-1234-4234-8234-123456789abc";
});

deny("Changed revision denied", input => {
    input.profile.shippingRevision = 4;
});

deny("Changed billing profile denied", input => {
    input.profile.stripeCustomerId = "cus_Changed123";
});

deny("Missing billing identifier denied", input => {
    delete input.profile.shippingSyncLock.stripeCustomerId;
});

deny("Missing idempotency key denied", input => {
    delete input.profile.shippingSyncLock.idempotencyKey;
});

deny("Malformed idempotency key denied", input => {
    input.profile.shippingSyncLock.idempotencyKey = "invalid";
});

deny("Changed idempotency key denied", input => {
    input.profile.shippingSyncLock.idempotencyKey =
        "store-shipping-" + "a".repeat(64);
});

deny("Missing timestamp denied", input => {
    delete input.profile.shippingSyncLock.createdAt;
});

deny("Invalid timestamp denied", input => {
    input.profile.shippingSyncLock.createdAt = {
        toMillis: () => NaN
    };
});

deny("Future timestamp denied", input => {
    input.profile.shippingSyncLock.createdAt = {
        toMillis: () => now + 1000
    };
});

deny("Expired recovery window denied", input => {
    input.profile.shippingSyncLock.createdAt = {
        toMillis: () => now - MAX_RECOVERY_AGE_MS
    };
});

deny("Completed synchronization denied", input => {
    input.profile.shippingSyncStatus = "synced";
});

deny("Unknown synchronization status denied", input => {
    input.profile.shippingSyncStatus = "unknown";
});

console.log(
    `Shipping recovery validation tests passed: ${passed}/${passed}`
);