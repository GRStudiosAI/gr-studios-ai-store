import assert from "node:assert/strict";
import fs from "node:fs";

import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds
} from "@firebase/rules-unit-testing";

import {
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    query,
    where
} from "firebase/firestore";

assert.equal(
    process.env.FIRESTORE_EMULATOR_HOST,
    "127.0.0.1:8089",
    "Refusing to run outside the local emulator"
);

const projectId = "demo-gr-store-security";

const authSource = fs.readFileSync(
    "functions/auth.js",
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

const environment = await initializeTestEnvironment({
    projectId,
    firestore: {
        host: "127.0.0.1",
        port: 8089,
        rules: fs.readFileSync(
            "firestore.rules",
            "utf8"
        )
    }
});

let passed = 0;

async function test(name, operation) {
    await operation();
    passed++;
    console.log("[PASS] " + name);
}

try {
    await environment.clearFirestore();

    const customer = environment.authenticatedContext(
        "customer-1",
        { email_verified: true }
    ).firestore();

    const other = environment.authenticatedContext(
        "customer-2",
        { email_verified: true }
    ).firestore();

    const administrator =
        environment.authenticatedContext(
            ownerUid,
            {
                email: ownerEmail,
                email_verified: true
            }
        ).firestore();

    const anonymous =
        environment.unauthenticatedContext().firestore();

    const claimedAdmin =
        environment.authenticatedContext(
            "fake-admin",
            {
                admin: true,
                email_verified: true
            }
        ).firestore();

    await environment.withSecurityRulesDisabled(
        async context => {
            await setDoc(
                doc(
                    context.firestore(),
                    "purchases",
                    "purchase-1"
                ),
                {
                    userId: "customer-1",
                    amount: 19.99,
                    currency: "usd",
                    status: "completed",
                    privateField: "protected"
                }
            );
        }
    );

    const purchase = db =>
        doc(db, "purchases", "purchase-1");

    await test("Customer direct purchase read denied", () =>
        assertFails(getDoc(purchase(customer)))
    );

    await test("Cross-account purchase read denied", () =>
        assertFails(getDoc(purchase(other)))
    );

    await test("Anonymous purchase read denied", () =>
        assertFails(getDoc(purchase(anonymous)))
    );

    await test("Administrator direct purchase read denied", () =>
        assertFails(getDoc(purchase(administrator)))
    );

    await test("Custom administrator claim read denied", () =>
        assertFails(getDoc(purchase(claimedAdmin)))
    );

    await test("Customer purchase collection read denied", () =>
        assertFails(
            getDocs(collection(customer, "purchases"))
        )
    );

    await test("Customer ownership query denied", () =>
        assertFails(
            getDocs(
                query(
                    collection(customer, "purchases"),
                    where("userId", "==", "customer-1")
                )
            )
        )
    );

    await test("Administrator ledger query denied", () =>
        assertFails(
            getDocs(collection(administrator, "purchases"))
        )
    );

    await test("Customer purchase creation denied", () =>
        assertFails(
            setDoc(
                doc(customer, "purchases", "forged"),
                {
                    userId: "customer-1",
                    status: "completed"
                }
            )
        )
    );

    await test("Customer purchase update denied", () =>
        assertFails(
            updateDoc(
                purchase(customer),
                { amount: 0 }
            )
        )
    );

    await test("Customer purchase deletion denied", () =>
        assertFails(deleteDoc(purchase(customer)))
    );

    await test("Administrator direct purchase creation denied", () =>
        assertFails(
            setDoc(
                doc(administrator, "purchases", "forged"),
                { status: "completed" }
            )
        )
    );

    await test("Administrator direct purchase update denied", () =>
        assertFails(
            updateDoc(
                purchase(administrator),
                { amount: 0 }
            )
        )
    );

    await test("Administrator direct purchase deletion denied", () =>
        assertFails(deleteDoc(purchase(administrator)))
    );

    await test("Privileged emulator access preserved", async () => {
        await environment.withSecurityRulesDisabled(
            async context => {
                const database = context.firestore();

                const result = await assertSucceeds(
                    getDoc(purchase(database))
                );

                assert.equal(result.exists(), true);
                assert.equal(result.data().amount, 19.99);
            }
        );
    });

    assert.equal(passed, 15);

    console.log(
        `Purchase access security tests passed: ${passed}/15`
    );
} finally {
    await environment.cleanup();
}