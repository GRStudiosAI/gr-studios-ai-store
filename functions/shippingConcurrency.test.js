import assert from "node:assert/strict";

import {
    validateShippingRevision,
    validateShippingLock,
    requireShippingUnlocked,
    createShippingLock,
    requireShippingLockOwnership
} from "./shippingConcurrency.js";

let passed = 0;

function test(name, fn) {
    fn();
    passed++;
    console.log(`[PASS] ${name}`);
}

function denied(fn, status = 409) {
    assert.throws(
        fn,
        error => error.status === status
    );
}

const profile = {
    shippingRevision: 1,
    shippingSyncStatus: "pending"
};

const lock = createShippingLock({
    profile,
    expectedRevision: 1
});

const lockedProfile = {
    ...profile,
    shippingSyncLock: lock
};

test("Valid shipping revision accepted", () => {
    assert.equal(validateShippingRevision(1), 1);
});

test("Zero revision denied", () => {
    denied(() => validateShippingRevision(0), 400);
});

test("Negative revision denied", () => {
    denied(() => validateShippingRevision(-1), 400);
});

test("Fractional revision denied", () => {
    denied(() => validateShippingRevision(1.5), 400);
});

test("String revision denied", () => {
    denied(() => validateShippingRevision("1"), 400);
});

test("Missing lock permits shipping mutation", () => {
    requireShippingUnlocked(profile);
});

test("Null lock permits shipping mutation", () => {
    requireShippingUnlocked({
        ...profile,
        shippingSyncLock: null
    });
});

test("Active lock blocks shipping mutation", () => {
    denied(() => requireShippingUnlocked(lockedProfile));
});

test("Malformed lock blocks shipping mutation", () => {
    denied(() => requireShippingUnlocked({
        ...profile,
        shippingSyncLock: false
    }));
});

test("Missing profile denied", () => {
    denied(() => requireShippingUnlocked(null));
});

test("Valid synchronization lock created", () => {
    assert.equal(lock.revision, 1);
    assert.equal(typeof lock.operationId, "string");
    assert.equal(validateShippingLock(lock), lock);
});

test("Synchronization lock immutable", () => {
    assert.equal(Object.isFrozen(lock), true);
});

test("Operation identifiers are unique", () => {
    const second = createShippingLock({
        profile,
        expectedRevision: 1
    });

    assert.notEqual(
        second.operationId,
        lock.operationId
    );
});

test("Duplicate synchronization denied", () => {
    denied(() => createShippingLock({
        profile: lockedProfile,
        expectedRevision: 1
    }));
});

test("Outdated revision denied", () => {
    denied(() => createShippingLock({
        profile: {
            ...profile,
            shippingRevision: 2
        },
        expectedRevision: 1
    }));
});

test("Completed synchronization denied", () => {
    denied(() => createShippingLock({
        profile: {
            ...profile,
            shippingSyncStatus: "synced"
        },
        expectedRevision: 1
    }));
});

test("Failed synchronization permits retry", () => {
    const retry = createShippingLock({
        profile: {
            ...profile,
            shippingSyncStatus: "failed"
        },
        expectedRevision: 1
    });

    assert.equal(retry.revision, 1);
});

test("Correct lock ownership accepted", () => {
    assert.equal(
        requireShippingLockOwnership({
            profile: lockedProfile,
            operationId: lock.operationId,
            expectedRevision: 1
        }),
        true
    );
});

test("Incorrect operation ownership denied", () => {
    denied(() => requireShippingLockOwnership({
        profile: lockedProfile,
        operationId: "different-operation",
        expectedRevision: 1
    }));
});

test("Changed shipping revision denied", () => {
    denied(() => requireShippingLockOwnership({
        profile: {
            ...lockedProfile,
            shippingRevision: 2
        },
        operationId: lock.operationId,
        expectedRevision: 1
    }));
});

test("Missing synchronization lock denied", () => {
    denied(() => requireShippingLockOwnership({
        profile,
        operationId: lock.operationId,
        expectedRevision: 1
    }));
});

test("Invalid lock identifier denied", () => {
    denied(() => validateShippingLock({
        operationId: "invalid",
        revision: 1
    }));
});

test("Invalid lock revision denied", () => {
    denied(() => validateShippingLock({
        ...lock,
        revision: 0
    }));
});

test("Incorrect lock revision denied", () => {
    denied(() => requireShippingLockOwnership({
        profile: {
            ...lockedProfile,
            shippingSyncLock: {
                ...lock,
                revision: 2
            }
        },
        operationId: lock.operationId,
        expectedRevision: 1
    }));
});

console.log(
    `Shipping concurrency tests passed: ${passed}/24`
);