import assert from "node:assert/strict";

import {
    SHIPPING_RECOVERY_POLICY,
    requireAutomaticShippingRecovery,
    getShippingRecoveryPolicy
} from "./shippingRecoveryPolicy.js";

let passed = 0;

function test(name, callback) {
    callback();
    passed++;
    console.log(`[PASS] ${name}`);
}

test("Automatic Stripe replay disabled", () => {
    assert.equal(
        SHIPPING_RECOVERY_POLICY.automaticReplay,
        false
    );
});

test("Automatic lock expiration disabled", () => {
    assert.equal(
        SHIPPING_RECOVERY_POLICY.automaticLockExpiration,
        false
    );
});

test("Automatic lock release disabled", () => {
    assert.equal(
        SHIPPING_RECOVERY_POLICY.automaticLockRelease,
        false
    );
});

test("Manual reconciliation required", () => {
    assert.equal(
        SHIPPING_RECOVERY_POLICY.manualReconciliationRequired,
        true
    );
});

test("Automatic recovery execution denied", () => {
    assert.throws(
        () => requireAutomaticShippingRecovery(),
        error => error.status === 503
    );
});

test("Elapsed time cannot authorize recovery", () => {
    assert.throws(
        () => requireAutomaticShippingRecovery({
            elapsedMilliseconds: 86400000
        }),
        error => error.status === 503
    );
});

test("Provider timeout cannot authorize recovery", () => {
    assert.throws(
        () => requireAutomaticShippingRecovery({
            providerTimedOut: true
        }),
        error => error.status === 503
    );
});

test("Recovery claim cannot authorize replay", () => {
    assert.throws(
        () => requireAutomaticShippingRecovery({
            recoveryClaim: true
        }),
        error => error.status === 503
    );
});

test("Recovery policy immutable", () => {
    assert.equal(
        Object.isFrozen(getShippingRecoveryPolicy()),
        true
    );

    assert.throws(() => {
        getShippingRecoveryPolicy().automaticReplay = true;
    }, TypeError);
});

console.log(
    `Shipping recovery policy tests passed: ${passed}/9`
);