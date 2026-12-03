import assert from "node:assert/strict";

import {
    createOwnedPortalSession,
    createBillingPortalHandler
} from "./billingPortal.js";

const uid = "customer_123";
const stripeId = "cus_Example123";
const portalUrl =
    "https://billing.stripe.com/p/session/example";

let passed = 0;

function fixture() {
    const state = {
        firestoreReads: 0,
        stripeReads: 0,
        portalRequests: 0,
        stripeInitializations: 0,
        portalFailure: false,
        portalUrl,
        profile: {
            uid,
            stripeCustomerId: stripeId
        },
        billing: {
            id: stripeId,
            livemode: false,
            metadata: { userId: uid }
        }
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
                                exists: true,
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
                assert.equal(id, stripeId);
                state.stripeReads++;
                return state.billing;
            }
        },

        billingPortal: {
            sessions: {
                async create(input) {
                    state.portalRequests++;
                    state.portalInput = input;

                    if (state.portalFailure) {
                        throw new Error(
                            "Private Stripe provider error"
                        );
                    }

                    return {
                        id: "bps_example",
                        url: state.portalUrl,
                        privateField: "restricted"
                    };
                }
            }
        }
    };

    return {
        state,
        options: {
            db,
            stripe,
            customer: { uid },
            body: {
                userId: uid,
                returnUrl:
                    "https://store.grstudios.shop/"
            },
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
        () => createOwnedPortalSession(options),
        error => error.status === status
    );
}

function mockResponse() {
    return {
        headers: {},
        statusCode: 200,
        body: null,

        set(name, value) {
            this.headers[name] = value;
            return this;
        },

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(body) {
            this.body = body;
            return this;
        }
    };
}

await test("Owned billing portal session accepted", async () => {
    const { state, options } = fixture();

    const result = await createOwnedPortalSession(options);

    assert.deepEqual(result, {
        url: portalUrl
    });

    assert.equal(state.firestoreReads, 1);
    assert.equal(state.stripeReads, 1);
    assert.equal(state.portalRequests, 1);
});

await test("Trusted Stripe customer identifier used", async () => {
    const { state, options } = fixture();

    options.body.customer = "cus_Other123";
    options.body.stripeCustomerId = "cus_Other123";

    await createOwnedPortalSession(options);

    assert.equal(
        state.portalInput.customer,
        stripeId
    );
});

await test("Approved return URL preserved", async () => {
    const { state, options } = fixture();

    options.body.returnUrl =
        "https://store.grstudios.shop/?account=billing";

    await createOwnedPortalSession(options);

    assert.equal(
        state.portalInput.return_url,
        options.body.returnUrl
    );
});

await test("Default return URL accepted", async () => {
    const { state, options } = fixture();

    delete options.body.returnUrl;

    await createOwnedPortalSession(options);

    assert.equal(
        state.portalInput.return_url,
        "https://store.grstudios.shop/"
    );
});

await test("Unauthenticated customer denied", async () => {
    const { state, options } = fixture();

    options.customer = null;

    await denied(options, 401);

    assert.equal(state.firestoreReads, 0);
    assert.equal(state.portalRequests, 0);
});

await test("Cross-account portal request denied", async () => {
    const { state, options } = fixture();

    options.body.userId = "other_customer";

    await denied(options, 403);

    assert.equal(state.firestoreReads, 0);
    assert.equal(state.portalRequests, 0);
});

await test("External return URL denied", async () => {
    const { state, options } = fixture();

    options.body.returnUrl =
        "https://example.invalid/";

    await denied(options, 400);

    assert.equal(state.firestoreReads, 0);
    assert.equal(state.portalRequests, 0);
});

await test("Invalid request body denied", async () => {
    const { state, options } = fixture();

    options.body = [];

    await denied(options, 400);

    assert.equal(state.firestoreReads, 0);
    assert.equal(state.portalRequests, 0);
});

await test("Missing billing profile denied", async () => {
    const { state, options } = fixture();

    delete state.profile.stripeCustomerId;

    await denied(options, 409);

    assert.equal(state.portalRequests, 0);
});

await test("Stripe ownership mismatch denied", async () => {
    const { state, options } = fixture();

    state.billing.metadata.userId = "other_customer";

    await denied(options, 403);

    assert.equal(state.portalRequests, 0);
});

await test("Stripe environment mismatch denied", async () => {
    const { state, options } = fixture();

    state.billing.livemode = true;

    await denied(options, 403);

    assert.equal(state.portalRequests, 0);
});

await test("Provider error details concealed", async () => {
    const { state, options } = fixture();

    state.portalFailure = true;

    await assert.rejects(
        () => createOwnedPortalSession(options),
        error =>
            error.status === 503 &&
            !error.message.includes(
                "Private Stripe provider error"
            )
    );
});

await test("External portal destination denied", async () => {
    const { state, options } = fixture();

    state.portalUrl = "https://example.invalid/";

    await denied(options, 502);
});

await test("Insecure portal destination denied", async () => {
    const { state, options } = fixture();

    state.portalUrl =
        "http://billing.stripe.com/session/example";

    await denied(options, 502);
});

await test("Deceptive portal hostname denied", async () => {
    const { state, options } = fixture();

    state.portalUrl =
        "https://billing.stripe.com.example.invalid/";

    await denied(options, 502);
});

await test("Missing portal URL denied", async () => {
    const { state, options } = fixture();

    state.portalUrl = undefined;

    await denied(options, 502);
});

await test("Private session fields excluded", async () => {
    const { options } = fixture();

    const result = await createOwnedPortalSession(options);

    assert.deepEqual(
        Object.keys(result),
        ["url"]
    );
});

function handlerFixture() {
    const { state, options } = fixture();

    const auth = {
        async verifyIdToken(token, checkRevoked) {
            assert.equal(checkRevoked, true);

            if (token !== "valid-token") {
                throw new Error("Invalid token");
            }

            return { uid };
        }
    };

    const handler = createBillingPortalHandler({
        auth,
        db: options.db,

        getStripe() {
            state.stripeInitializations++;
            return options.stripe;
        },

        expectedLiveMode: false
    });

    const request = {
        method: "POST",
        headers: {
            authorization: "Bearer valid-token"
        },
        body: options.body
    };

    return {
        handler,
        request,
        response: mockResponse(),
        state
    };
}

await test("Maintenance blocks authenticated portal request", async () => {
    const f = handlerFixture();

    await f.handler(f.request, f.response);

    assert.equal(f.response.statusCode, 503);
    assert.equal(f.state.stripeInitializations, 0);
    assert.equal(f.state.firestoreReads, 0);
    assert.equal(f.state.portalRequests, 0);
});

await test("Unsupported HTTP method denied", async () => {
    const f = handlerFixture();

    f.request.method = "GET";

    await f.handler(f.request, f.response);

    assert.equal(f.response.statusCode, 405);
    assert.equal(f.response.headers.Allow, "POST");
    assert.equal(f.state.stripeInitializations, 0);
});

await test("Anonymous portal request denied", async () => {
    const f = handlerFixture();

    delete f.request.headers.authorization;

    await f.handler(f.request, f.response);

    assert.equal(f.response.statusCode, 401);
    assert.equal(f.state.stripeInitializations, 0);
});

await test("Invalid Firebase token denied", async () => {
    const f = handlerFixture();

    f.request.headers.authorization =
        "Bearer invalid-token";

    await f.handler(f.request, f.response);

    assert.equal(f.response.statusCode, 401);
    assert.equal(f.state.stripeInitializations, 0);
});

await test("Cross-account HTTP request denied", async () => {
    const f = handlerFixture();

    f.request.body.userId = "other_customer";

    await f.handler(f.request, f.response);

    assert.equal(f.response.statusCode, 403);
    assert.equal(f.state.stripeInitializations, 0);
});

await test("Billing portal responses cannot be cached", async () => {
    const f = handlerFixture();

    await f.handler(f.request, f.response);

    assert.equal(
        f.response.headers["Cache-Control"],
        "no-store"
    );

    assert.equal(
        f.response.headers["X-Content-Type-Options"],
        "nosniff"
    );
});

assert.equal(passed, 23);

console.log(
    `Billing portal tests passed: ${passed}/23`
);
