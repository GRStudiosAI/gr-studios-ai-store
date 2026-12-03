import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
    claimShippingRecovery
} from "./shippingRecoveryClaim.js";

import {
    requireAutomaticShippingRecovery,
    getShippingRecoveryPolicy
} from "./shippingRecoveryPolicy.js";

let passed = 0;

async function test(name, callback) {
    await callback();
    passed++;
    console.log(`[PASS] ${name}`);
}

const source = readFileSync(
    new URL("./shippingRecoveryClaim.js", import.meta.url),
    "utf8"
);

const entry = source.match(
    /export async function claimShippingRecovery\(input\)\s*\{([^}]+)\}/
)?.[1];

await test("Production recovery entry point exists", () => {
    assert.ok(entry);
});

await test("Recovery policy imported", () => {
    assert.match(
        source,
        /from "\.\/shippingRecoveryPolicy\.js"/
    );
});

await test("Shipping maintenance preserved", () => {
    assert.match(
        entry,
        /requirePaymentAvailability\("shipping"\)/
    );
});

await test("Recovery policy enforced before execution", () => {
    assert.match(
        entry,
        /requirePaymentAvailability\("shipping"\);\s*requireAutomaticShippingRecovery\(\);\s*return executeShippingRecoveryClaim\(input\);/
    );
});

await test("Automatic recovery independently denied", () => {
    assert.throws(
        () => requireAutomaticShippingRecovery(),
        error => error.status === 503
    );
});

await test("Automatic replay remains disabled", () => {
    assert.equal(
        getShippingRecoveryPolicy().automaticReplay,
        false
    );
});

await test("Recovery cannot access database during maintenance", async () => {
    let accesses = 0;

    const db = new Proxy({}, {
        get() {
            accesses++;
            throw new Error("Unexpected database access");
        }
    });

    await assert.rejects(
        claimShippingRecovery({
            db,
            customer: { uid: "customer-test" },
            expectedRevision: 1
        }),
        error => error.status === 503
    );

    assert.equal(accesses, 0);
});

await test("Recovery cannot access Stripe during maintenance", async () => {
    let accesses = 0;

    const stripe = new Proxy({}, {
        get() {
            accesses++;
            throw new Error("Unexpected Stripe access");
        }
    });

    await assert.rejects(
        claimShippingRecovery({
            stripe,
            customer: { uid: "customer-test" },
            expectedRevision: 1
        }),
        error => error.status === 503
    );

    assert.equal(accesses, 0);
});

await test("Recovery remains unregistered publicly", () => {
    const index = readFileSync(
        new URL("./index.js", import.meta.url),
        "utf8"
    );

    assert.doesNotMatch(
        index,
        /shippingRecoveryClaim|claimShippingRecovery|shippingRecoveryPolicy/
    );
});

console.log(
    `Recovery integration tests passed: ${passed}/9`
);