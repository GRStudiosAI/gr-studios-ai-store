import assert from "node:assert/strict";

import {
    getOwnedBillingCustomer
} from "./billingCustomer.js";

const uid = "customer_123";
const stripeCustomerId = "cus_Example123";

let passed = 0;

function fixture() {
    const state = {
        exists: true,
        profile: {
            uid,
            stripeCustomerId
        },
        billingCustomer: {
            id: stripeCustomerId,
            livemode: false,
            metadata: { userId: uid }
        },
        firestoreReads: 0,
        stripeReads: 0,
        stripeFailure: false
    };

    const db = {
        collection(name) {
            assert.equal(name, "users");

            return {
                doc(id) {
                    assert.equal(id, uid);

                    return {
                        async get() {
                            state.firestoreReads++;

                            return {
                                exists: state.exists,
                                data: () => state.profile
                            };
                        }
                    };
                }
            };
        }
    };

    const stripe = {
        customers: {
            async retrieve(id) {
                state.stripeReads++;

                assert.equal(id, stripeCustomerId);

                if (state.stripeFailure) {
                    throw new Error(
                        "Private provider error"
                    );
                }

                return state.billingCustomer;
            }
        }
    };

    return {
        state,
        options: {
            db,
            stripe,
            customer: { uid },
            requestedUid: uid,
            expectedLiveMode: false
        }
    };
}

async function test(name, callback) {
    await callback();
    passed++;
    console.log(`[PASS] ${name}`);
}

async function denied(options, status) {
    await assert.rejects(
        () => getOwnedBillingCustomer(options),
        error => error.status === status
    );
}

await test("Owned billing customer accepted", async () => {
    const { state, options } = fixture();

    const result = await getOwnedBillingCustomer(options);

    assert.deepEqual(result, {
        uid,
        stripeCustomerId
    });

    assert.equal(state.firestoreReads, 1);
    assert.equal(state.stripeReads, 1);
});

await test("Unauthenticated customer denied", async () => {
    const { state, options } = fixture();

    options.customer = null;

    await denied(options, 401);

    assert.equal(state.firestoreReads, 0);
    assert.equal(state.stripeReads, 0);
});

await test("Cross-account billing lookup denied", async () => {
    const { state, options } = fixture();

    options.requestedUid = "other_customer";

    await denied(options, 403);

    assert.equal(state.firestoreReads, 0);
    assert.equal(state.stripeReads, 0);
});

await test("Missing payment environment denied", async () => {
    const { state, options } = fixture();

    delete options.expectedLiveMode;

    await denied(options, 503);

    assert.equal(state.firestoreReads, 0);
    assert.equal(state.stripeReads, 0);
});

await test("Missing Firebase profile denied", async () => {
    const { state, options } = fixture();

    state.exists = false;

    await denied(options, 404);

    assert.equal(state.stripeReads, 0);
});

await test("Mismatched Firebase profile denied", async () => {
    const { state, options } = fixture();

    state.profile.uid = "other_customer";

    await denied(options, 403);

    assert.equal(state.stripeReads, 0);
});

await test("Missing billing identifier denied", async () => {
    const { state, options } = fixture();

    delete state.profile.stripeCustomerId;

    await denied(options, 409);

    assert.equal(state.stripeReads, 0);
});

await test("Invalid billing identifier denied", async () => {
    const { state, options } = fixture();

    state.profile.stripeCustomerId = "../invalid";

    await denied(options, 409);

    assert.equal(state.stripeReads, 0);
});

await test("Deleted Stripe customer denied", async () => {
    const { state, options } = fixture();

    state.billingCustomer.deleted = true;

    await denied(options, 403);
});

await test("Cross-account Stripe customer denied", async () => {
    const { state, options } = fixture();

    state.billingCustomer.metadata.userId =
        "other_customer";

    await denied(options, 403);
});

await test("Missing Stripe ownership metadata denied", async () => {
    const { state, options } = fixture();

    state.billingCustomer.metadata = {};

    await denied(options, 403);
});

await test("Stripe environment mismatch denied", async () => {
    const { state, options } = fixture();

    state.billingCustomer.livemode = true;

    await denied(options, 403);
});

await test("Stripe identifier mismatch denied", async () => {
    const { state, options } = fixture();

    state.billingCustomer.id = "cus_Other123";

    await denied(options, 403);
});

await test("Stripe provider errors concealed", async () => {
    const { state, options } = fixture();

    state.stripeFailure = true;

    await assert.rejects(
        () => getOwnedBillingCustomer(options),
        error =>
            error.status === 503 &&
            !error.message.includes("Private provider error")
    );
});

await test("Private billing information excluded", async () => {
    const { state, options } = fixture();

    state.billingCustomer.email = "example@example.invalid";
    state.billingCustomer.address = {
        line1: "Private test address"
    };

    state.profile.privateField = "restricted";

    const result = await getOwnedBillingCustomer(options);

    assert.deepEqual(
        Object.keys(result).sort(),
        ["stripeCustomerId", "uid"]
    );
});

await test("Billing ownership result immutable", async () => {
    const { options } = fixture();

    const result = await getOwnedBillingCustomer(options);

    assert.equal(Object.isFrozen(result), true);

    assert.throws(() => {
        result.uid = "other_customer";
    }, TypeError);
});

assert.equal(passed, 16);

console.log(
    `Billing customer tests passed: ${passed}/16`
);
