import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

import {
    executeStripePaymentEventValidation,
    validateStripePaymentEvent,
    SUPPORTED_PAYMENT_EVENTS
} from "./stripePaymentEvents.js";

// Local cryptographic testing only.
// These are synthetic credentials.
const stripe = new Stripe("sk_test_LocalMock123");
const secret = "whsec_LocalMock123";

function fixture(type = "checkout.session.completed") {
    let objectType = "checkout.session";
    let objectId = "cs_test_Example123";

    if (type.startsWith("payment_intent.")) {
        objectType = "payment_intent";
        objectId = "pi_Example123";
    }

    if (type.startsWith("invoice.")) {
        objectType = "invoice";
        objectId = "in_Example123";
    }

    if (type.startsWith("customer.subscription.")) {
        objectType = "subscription";
        objectId = "sub_Example123";
    }

    const intentId = "a".repeat(64);

    const event = {
        id: "evt_Example123",
        object: "event",
        type,
        created: Math.floor(Date.now() / 1000),
        livemode: false,

        data: {
            object: {
                id: objectId,
                object: objectType,
                livemode: false,
                customer: "cus_Example123",
                mode: "payment",
                client_reference_id: intentId,

                metadata: {
                    system: "store",
                    uid: "customer_test",
                    checkoutIntentId: intentId
                }
            }
        }
    };

    const input = {
        stripe,
        webhookSecret: secret,
        expectedLiveMode: false
    };

    function sign(
        signingSecret = secret,
        timestamp = Math.floor(Date.now() / 1000)
    ) {
        const payload = JSON.stringify(event);

        input.rawBody = Buffer.from(
            payload,
            "utf8"
        );

        input.signature =
            stripe.webhooks.generateTestHeaderString({
                payload,
                secret: signingSecret,
                timestamp
            });
    }

    sign();

    return {
        event,
        input,
        sign,
        object: event.data.object
    };
}

const execute =
    executeStripePaymentEventValidation;

function reject(f, status = 400) {
    assert.throws(
        () => execute(f.input),
        error => error.status === status
    );
}

for (const type of SUPPORTED_PAYMENT_EVENTS) {
    test(`valid signed ${type}`, () => {
        const f = fixture(type);
        const result = execute(f.input);

        assert.equal(
            result.eventType,
            type
        );

        assert.equal(
            result.eventId,
            f.event.id
        );

        assert.equal(
            result.objectId,
            f.object.id
        );

        assert.equal(
            result.fulfillmentAuthorized,
            false
        );

        assert.equal(
            result.action,
            type.startsWith("checkout.session.")
                ? "verify_store_checkout_intent"
                : "verify_store_payment_ownership"
        );

        assert.ok(Object.isFrozen(result));
    });
}

test("valid recurring product checkout", () => {
    const f = fixture();

    f.object.mode = "subscription";
    f.sign();

    assert.equal(
        execute(f.input).action,
        "verify_store_checkout_intent"
    );
});

test("wrong signing secret rejected", () => {
    const f = fixture();

    f.sign("whsec_WrongMock123");

    reject(f);
});

test("modified raw payload rejected", () => {
    const f = fixture();

    f.input.rawBody = Buffer.concat([
        f.input.rawBody,
        Buffer.from(" ")
    ]);

    reject(f);
});

test("expired signature rejected", () => {
    const f = fixture();

    f.sign(
        secret,
        Math.floor(Date.now() / 1000) - 600
    );

    reject(f);
});

test("old event with fresh signature accepted", () => {
    const f = fixture();

    f.event.created -= 86400;
    f.sign();

    assert.equal(
        execute(f.input).eventId,
        f.event.id
    );
});

test("missing signature rejected", () => {
    const f = fixture();

    delete f.input.signature;

    reject(f);
});

test("signature header injection rejected", () => {
    const f = fixture();

    f.input.signature += "\r\ninvalid";

    reject(f);
});

test("oversized signature rejected", () => {
    const f = fixture();

    f.input.signature = "x".repeat(8193);

    reject(f);
});

test("parsed request body rejected", () => {
    const f = fixture();

    f.input.rawBody = f.event;

    reject(f);
});

test("empty raw body rejected", () => {
    const f = fixture();

    f.input.rawBody = Buffer.alloc(0);

    reject(f);
});

test("oversized raw body rejected", () => {
    const f = fixture();

    f.input.rawBody =
        Buffer.alloc(1024 * 1024 + 1);

    reject(f);
});

test("missing webhook secret fails safely", () => {
    const f = fixture();

    delete f.input.webhookSecret;

    reject(f, 503);
});

test("missing Stripe configuration fails safely", () => {
    const f = fixture();

    delete f.input.stripe;

    reject(f, 503);
});

test("missing environment fails safely", () => {
    const f = fixture();

    delete f.input.expectedLiveMode;

    reject(f, 503);
});

for (const [field, value] of [
    ["id", "../invalid"],
    ["object", "invoice"],
    ["type", null],
    ["type", "__proto__"],
    ["created", 0],
    ["created", "invalid"],
    ["livemode", true],
    ["data", null],
    ["account", "acct_Example123"],
    ["context", "acct_Example123"]
]) {
    test(`invalid event envelope ${field}`, () => {
        const f = fixture();

        f.event[field] = value;
        f.sign();

        reject(f);
    });
}

test("future event timestamp rejected", () => {
    const f = fixture();

    f.event.created += 3600;
    f.sign();

    reject(f);
});

for (const [field, value] of [
    ["id", "cs_live_Example123"],
    ["id", "../invalid"],
    ["object", "invoice"],
    ["livemode", true],
    ["customer", "cus_invalid/path"],
    ["mode", "setup"],
    ["client_reference_id", "incorrect"]
]) {
    test(`invalid checkout object ${field}`, () => {
        const f = fixture();

        f.object[field] = value;
        f.sign();

        reject(f);
    });
}

for (const [field, value] of [
    ["uid", ""],
    ["uid", "guest_user"],
    ["uid", "../invalid"],
    ["uid", "x".repeat(129)],
    ["checkoutIntentId", "incorrect"]
]) {
    test(`invalid Store metadata ${field}`, () => {
        const f = fixture();

        f.object.metadata[field] = value;
        f.sign();

        reject(f);
    });
}

test("AI checkout is excluded", () => {
    const f = fixture();

    f.object.metadata.system = "ai";
    f.sign();

    assert.equal(
        execute(f.input).action,
        "ignore_unrelated_checkout"
    );
});

test("unidentified checkout is excluded", () => {
    const f = fixture();

    delete f.object.metadata;
    f.sign();

    assert.equal(
        execute(f.input).action,
        "ignore_unrelated_checkout"
    );
});

for (const type of [
    "product.created",
    "product.updated",
    "product.deleted",
    "price.created",
    "price.updated",
    "price.deleted"
]) {
    test(`catalog event separated: ${type}`, () => {
        const f = fixture(type);

        f.object.object =
            type.startsWith("product.")
                ? "product"
                : "price";

        f.object.id =
            type.startsWith("product.")
                ? "prod_Example123"
                : "price_Example123";

        f.sign();

        assert.equal(
            execute(f.input).action,
            "catalog_pipeline_required"
        );
    });
}

test("unsupported signed event ignored", () => {
    const f = fixture("charge.updated");

    f.object.object = "charge";
    f.object.id = "ch_Example123";
    f.sign();

    assert.equal(
        execute(f.input).action,
        "ignore_unsupported_event"
    );
});

test("live environment remains isolated", () => {
    const f = fixture();

    f.input.expectedLiveMode = true;
    f.event.livemode = true;
    f.object.livemode = true;
    f.object.id = "cs_live_Example123";

    f.sign();

    assert.equal(
        execute(f.input).livemode,
        true
    );
});

test("private payment data is not returned", () => {
    const f = fixture();

    f.object.customer_email =
        "private@example.com";

    f.object.metadata.privateDownloadUrl =
        "https://example.com/private";

    f.sign();

    const result = execute(f.input);

    for (const field of [
        "rawBody",
        "signature",
        "webhookSecret",
        "metadata",
        "customer",
        "customer_email",
        "privateDownloadUrl",
        "data"
    ]) {
        assert.equal(
            result[field],
            undefined
        );
    }
});

test("event inventory is immutable", () => {
    assert.ok(
        Object.isFrozen(
            SUPPORTED_PAYMENT_EVENTS
        )
    );
});

test("duplicate event validation does not authorize fulfillment",
    () => {
        const f = fixture();

        const first = execute(f.input);
        const second = execute(f.input);

        assert.deepEqual(first, second);

        assert.equal(
            second.fulfillmentAuthorized,
            false
        );
    }
);

test("maintenance blocks payment event entry", () => {
    const f = fixture();

    assert.throws(
        () => validateStripePaymentEvent(f.input),
        error => error.status === 503
    );
});