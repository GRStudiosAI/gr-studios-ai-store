import assert from "node:assert/strict";

import {
    requireCustomer,
    requireAdministrator,
    requireOwnership,
    sendError
} from "./auth.js";

const request = {
    headers: {
        authorization: "Bearer valid-token"
    }
};

const mockAuth = (claims) => ({
    async verifyIdToken(token, checkRevoked) {
        assert.equal(token, "valid-token");
        assert.equal(checkRevoked, true);
        return claims;
    }
});

let passed = 0;

async function test(name, action) {
    await action();
    passed++;
    console.log(`[PASS] ${name}`);
}

await test("Authenticated customer accepted", async () => {
    const result = await requireCustomer(
        request,
        mockAuth({ uid: "customer-1" })
    );

    assert.equal(result.uid, "customer-1");
});

await test("Missing token rejected", async () => {
    await assert.rejects(
        requireCustomer({ headers: {} }, mockAuth({})),
        { status: 401 }
    );
});

await test("Malformed token rejected", async () => {
    await assert.rejects(
        requireCustomer({
            headers: { authorization: "invalid" }
        }, mockAuth({})),
        { status: 401 }
    );
});

await test("Invalid or revoked token rejected", async () => {
    await assert.rejects(
        requireCustomer(request, {
            async verifyIdToken() {
                throw new Error("Invalid token");
            }
        }),
        { status: 401 }
    );
});

await test("Missing customer identity rejected", async () => {
    await assert.rejects(
        requireCustomer(request, mockAuth({})),
        { status: 401 }
    );
});

const ownerIdentity = {
    uid: "To3u7iFmjIQ0adPbSrOqHGLDcor1",
    email: "batmanbeyond349@gmail.com",
    email_verified: true
};

await test("Existing verified administrator accepted without custom claim", async () => {
    const result = await requireAdministrator(
        request,
        mockAuth(ownerIdentity)
    );

    assert.equal(result.uid, ownerIdentity.uid);
});

const deniedAdministrators = [
    ["Ordinary customer denied", {
        uid: "customer-1"
    }],
    ["Unverified administrator denied", {
        ...ownerIdentity,
        email_verified: false
    }],
    ["Matching email with incorrect UID denied", {
        ...ownerIdentity,
        uid: "different-user"
    }],
    ["Matching UID with incorrect email denied", {
        ...ownerIdentity,
        email: "different@example.invalid"
    }],
    ["Custom administrator claim alone denied", {
        uid: "different-user",
        email: "different@example.invalid",
        email_verified: true,
        admin: true
    }],
    ["Missing administrator email denied", {
        uid: ownerIdentity.uid,
        email_verified: true
    }],
    ["Missing email verification denied", {
        uid: ownerIdentity.uid,
        email: ownerIdentity.email
    }],
    ["Non-string administrator email denied", {
        ...ownerIdentity,
        email: 123
    }],
    ["Customer profile privilege flags denied", {
        uid: "different-user",
        email_verified: true,
        isAdmin: true,
        isStaff: true,
        isVIP: true
    }]
];

for (const [name, claims] of deniedAdministrators) {
    await test(name, async () => {
        await assert.rejects(
            requireAdministrator(request, mockAuth(claims)),
            { status: 403 }
        );
    });
}


await test("Own account access accepted", async () => {
    assert.equal(
        requireOwnership(
            { uid: "customer-1" },
            "customer-1"
        ),
        "customer-1"
    );
});

await test("Cross-account access rejected", async () => {
    assert.throws(
        () => requireOwnership(
            { uid: "customer-1" },
            "customer-2"
        ),
        { status: 403 }
    );
});

await test("Internal error details concealed", async () => {
    const response = {
        set() { return this; },
        status(code) {
            assert.equal(code, 500);
            return this;
        },
        json(body) {
            assert.equal(
                body.error,
                "Internal service error."
            );
        }
    };

    sendError(response, new Error("Private internal details"));
});

console.log(`Authentication tests passed: ${passed}/18`);