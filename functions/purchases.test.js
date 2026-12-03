import assert from "node:assert/strict";
import fs from "node:fs";

import {
    createPurchaseHistoryHandler,
    createAdminPurchaseHistoryHandler
} from "./purchases.js";

const authSource = fs.readFileSync(
    new URL("./auth.js", import.meta.url),
    "utf8"
);

const ownerUid = authSource.match(
    /const STORE_ADMIN_UID = "([^"]+)";/
)?.[1];

const ownerEmail = authSource.match(
    /const STORE_ADMIN_EMAIL = "([^"]+)";/
)?.[1];

assert.ok(ownerUid);
assert.ok(ownerEmail);

const owner = {
    uid: ownerUid,
    email: ownerEmail,
    email_verified: true
};

const auth = {
    async verifyIdToken(token, revoked) {
        assert.equal(revoked, true);

        if (token === "customer-token") {
            return { uid: "customer-1" };
        }

        if (token === "owner-token") {
            return owner;
        }

        if (token === "unverified-owner") {
            return {
                ...owner,
                email_verified: false
            };
        }

        if (token === "custom-admin") {
            return {
                uid: "other-user",
                admin: true,
                email_verified: true
            };
        }

        throw new Error("Invalid token");
    }
};

const records = [
    {
        id: "purchase-1",
        userId: "customer-1",
        transactionId: "transaction-1",
        productId: "product-1",
        planId: "plan-1",
        amount: 19.99,
        currency: "usd",
        type: "product",
        customerEmail: "customer@example.invalid",
        status: "completed",
        createdAt: { seconds: 200, nanoseconds: 0 },
        privateField: "protected"
    },
    {
        id: "purchase-2",
        userId: "customer-2",
        transactionId: "transaction-2",
        amount: 29.99,
        currency: "usd",
        type: "product",
        status: "completed",
        createdAt: { seconds: 300, nanoseconds: 0 },
        privateField: "protected"
    },
    {
        id: "purchase-3",
        userId: "customer-1",
        transactionId: "transaction-3",
        amount: 9.99,
        currency: "usd",
        type: "subscription",
        planId: "plan-2",
        status: "completed",
        createdAt: { seconds: 100, nanoseconds: 0 }
    }
];

let reads = 0;
let passed = 0;

function makeQuery(items) {
    return {
        where(field, operator, uid) {
            assert.equal(field, "userId");
            assert.equal(operator, "==");

            return makeQuery(
                items.filter(item => item.userId === uid)
            );
        },

        orderBy(field, direction) {
            assert.equal(field, "createdAt");
            assert.equal(direction, "desc");

            return makeQuery(
                [...items].sort(
                    (a, b) =>
                        b.createdAt.seconds -
                        a.createdAt.seconds
                )
            );
        },

        async get() {
            reads++;

            return {
                docs: items.map(item => ({
                    id: item.id,
                    data: () => ({ ...item })
                }))
            };
        }
    };
}

const db = {
    collection(name) {
        assert.equal(name, "purchases");
        return makeQuery(records);
    }
};

const customerHandler =
    createPurchaseHistoryHandler(auth, db);

const adminHandler =
    createAdminPurchaseHistoryHandler(auth, db);

async function invoke(
    handler,
    method,
    token,
    query = {}
) {
    const result = { headers: {} };

    const response = {
        set(name, value) {
            result.headers[name] = value;
            return this;
        },
        status(code) {
            result.status = code;
            return this;
        },
        json(body) {
            result.body = JSON.parse(JSON.stringify(body));
            return this;
        }
    };

    await handler({
        method,
        headers: token
            ? { authorization: `Bearer ${token}` }
            : {},
        query
    }, response);

    return result;
}

async function test(name, operation) {
    await operation();
    passed++;
    console.log("[PASS] " + name);
}

const customer = await invoke(
    customerHandler, "GET", "customer-token"
);

await test("Customer purchase history accepted", async () => {
    assert.equal(customer.status, 200);
    assert.equal(customer.body.length, 2);
});

await test("Existing array response preserved", async () => {
    assert.ok(Array.isArray(customer.body));
});

await test("Customer ownership enforced", async () => {
    assert.ok(customer.body.every(
        purchase => purchase.userId === "customer-1"
    ));
});

await test("Newest purchases returned first", async () => {
    assert.deepEqual(
        customer.body.map(purchase => purchase.id),
        ["purchase-1", "purchase-3"]
    );
});

await test("Transaction fields preserved", async () => {
    const purchase = customer.body[0];

    assert.equal(purchase.transactionId, "transaction-1");
    assert.equal(purchase.productId, "product-1");
    assert.equal(purchase.planId, "plan-1");
    assert.equal(purchase.type, "product");
    assert.equal(purchase.amount, 19.99);
    assert.equal(purchase.currency, "usd");
    assert.equal(purchase.status, "completed");
    assert.equal(
        purchase.customerEmail,
        "customer@example.invalid"
    );
});

await test("Private fields excluded", async () => {
    assert.equal(customer.body[0].privateField, undefined);
});

await test("Timestamp preserved", async () => {
    assert.equal(customer.body[0].createdAt.seconds, 200);
});

await test("Customer response cannot be cached", async () => {
    assert.equal(customer.headers["Cache-Control"], "no-store");
});

const admin = await invoke(
    adminHandler, "GET", "owner-token"
);

await test("Existing administrator ledger accepted", async () => {
    assert.equal(admin.status, 200);
    assert.equal(admin.body.length, 3);
});

await test("Administrator ledger ordering preserved", async () => {
    assert.deepEqual(
        admin.body.map(purchase => purchase.id),
        ["purchase-2", "purchase-1", "purchase-3"]
    );
});

await test("Administrator ledger fields preserved", async () => {
    const purchase = admin.body[1];

    assert.equal(purchase.userId, "customer-1");
    assert.equal(purchase.transactionId, "transaction-1");
    assert.equal(purchase.amount, 19.99);
    assert.equal(purchase.planId, "plan-1");
    assert.equal(
        purchase.customerEmail,
        "customer@example.invalid"
    );
    assert.equal(purchase.privateField, undefined);
    assert.equal(purchase.productId, undefined);
});

await test("Administrator response cannot be cached", async () => {
    assert.equal(admin.headers["Cache-Control"], "no-store");
});

const readsBeforeDenials = reads;

const denials = [
    ["Anonymous customer denied",
        customerHandler, "GET", undefined, {}, 401],

    ["Invalid customer token denied",
        customerHandler, "GET", "invalid", {}, 401],

    ["Cross-account history denied",
        customerHandler, "GET", "customer-token",
        { userId: "customer-2" }, 403],

    ["Customer write method denied",
        customerHandler, "POST", "customer-token", {}, 405],

    ["Anonymous administrator denied",
        adminHandler, "GET", undefined, {}, 401],

    ["Ordinary customer denied administrator ledger",
        adminHandler, "GET", "customer-token", {}, 403],

    ["Unverified administrator denied",
        adminHandler, "GET", "unverified-owner", {}, 403],

    ["Custom administrator claim alone denied",
        adminHandler, "GET", "custom-admin", {}, 403],

    ["Administrator write method denied",
        adminHandler, "DELETE", "owner-token", {}, 405],

    ["Unsupported administrator user filter denied",
        adminHandler, "GET", "owner-token",
        { userId: "customer-1" }, 403]
];

for (const [
    name, handler, method, token, query, status
] of denials) {
    await test(name, async () => {
        const result = await invoke(
            handler, method, token, query
        );

        assert.equal(result.status, status);
    });
}

await test("Unauthorized requests never access Firestore", async () => {
    assert.equal(reads, readsBeforeDenials);
});

await test("Empty purchase history returns an empty array", async () => {
    const handler = createPurchaseHistoryHandler(
        auth,
        {
            collection() {
                return makeQuery([]);
            }
        }
    );

    const result = await invoke(
        handler, "GET", "customer-token"
    );

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, []);
});

await test("Complete history is preserved beyond 100 records", async () => {
    const handler = createPurchaseHistoryHandler(
        auth,
        {
            collection() {
                return makeQuery(
                    Array.from({ length: 150 }, (_, index) => ({
                        ...records[0],
                        id: `purchase-${index}`
                    }))
                );
            }
        }
    );

    const result = await invoke(
        handler, "GET", "customer-token"
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.length, 150);
});

console.log(`Purchase history tests passed: ${passed}/25`);