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
    deleteDoc
} from "firebase/firestore";

assert.equal(
    process.env.FIRESTORE_EMULATOR_HOST,
    "127.0.0.1:8089",
    "Refusing to run outside the local emulator"
);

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
    projectId: "demo-gr-store-security",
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

    const anonymous =
        environment.unauthenticatedContext().firestore();

    const customer =
        environment.authenticatedContext(
            "catalog-test-customer",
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

    const unverified =
        environment.authenticatedContext(
            ownerUid,
            {
                email: ownerEmail,
                email_verified: false
            }
        ).firestore();

    const fakeAdmin =
        environment.authenticatedContext(
            "catalog-test-fake-admin",
            {
                admin: true,
                email_verified: true
            }
        ).firestore();

    const product = {
        name: "Catalog Test Product",
        description: "Local emulator fixture",
        price: 9.99,
        currency: "USD",
        category: "Digital",
        hasDownload: true
    };

    await environment.withSecurityRulesDisabled(
        async context => {
            const db = context.firestore();

            await setDoc(
                doc(db, "products", "product-1"),
                product
            );

            await setDoc(
                doc(
                    db,
                    "store_private_products",
                    "product-1"
                ),
                {
                    downloadObjectKey: "test/private.zip"
                }
            );

            await setDoc(
                doc(
                    db,
                    "subscriptionPlans",
                    "plan-1"
                ),
                {
                    name: "Local Test Plan",
                    price: 4.99
                }
            );
        }
    );

    const publicProduct = db =>
        doc(db, "products", "product-1");

    const privateProduct = db =>
        doc(
            db,
            "store_private_products",
            "product-1"
        );

    await test("Anonymous product read accepted", () =>
        assertSucceeds(
            getDoc(publicProduct(anonymous))
        )
    );

    await test("Anonymous catalog listing accepted", () =>
        assertSucceeds(
            getDocs(collection(anonymous, "products"))
        )
    );

    await test("Customer product read accepted", () =>
        assertSucceeds(
            getDoc(publicProduct(customer))
        )
    );

    await test("Public download indicator available", async () => {
        const result = await getDoc(
            publicProduct(anonymous)
        );

        assert.equal(
            result.data().hasDownload,
            true
        );

        assert.equal(
            "downloadObjectKey" in result.data(),
            false
        );

        assert.equal(
            "zipUrl" in result.data(),
            false
        );
    });

    await test("Administrator public product creation accepted", () =>
        assertSucceeds(
            setDoc(
                doc(
                    administrator,
                    "products",
                    "product-2"
                ),
                product
            )
        )
    );

    await test("Administrator public price update accepted", () =>
        assertSucceeds(
            updateDoc(
                publicProduct(administrator),
                { price: 12.99 }
            )
        )
    );

    await test("Customer price modification denied", () =>
        assertFails(
            updateDoc(
                publicProduct(customer),
                { price: 0 }
            )
        )
    );

    await test("Anonymous product creation denied", () =>
        assertFails(
            setDoc(
                doc(anonymous, "products", "forged"),
                product
            )
        )
    );

    await test("Unverified administrator denied", () =>
        assertFails(
            updateDoc(
                publicProduct(unverified),
                { price: 0 }
            )
        )
    );

    await test("Fake administrator claim denied", () =>
        assertFails(
            updateDoc(
                publicProduct(fakeAdmin),
                { price: 0 }
            )
        )
    );

    await test("Private download key rejected in public product", () =>
        assertFails(
            updateDoc(
                publicProduct(administrator),
                {
                    downloadObjectKey: "private.zip"
                }
            )
        )
    );

    await test("Private ZIP URL rejected in public product", () =>
        assertFails(
            updateDoc(
                publicProduct(administrator),
                {
                    zipUrl: "https://example.invalid/private.zip"
                }
            )
        )
    );

    await test("Unknown public product field rejected", () =>
        assertFails(
            updateDoc(
                publicProduct(administrator),
                { privateMetadata: "restricted" }
            )
        )
    );

    await test("Invalid download indicator rejected", () =>
        assertFails(
            updateDoc(
                publicProduct(administrator),
                { hasDownload: "true" }
            )
        )
    );

    await test("Private field rejected during product creation", () =>
        assertFails(
            setDoc(
                doc(
                    administrator,
                    "products",
                    "invalid-product"
                ),
                {
                    ...product,
                    downloadObjectKey: "private.zip"
                }
            )
        )
    );

    await test("Anonymous private product read denied", () =>
        assertFails(
            getDoc(privateProduct(anonymous))
        )
    );

    await test("Customer private product read denied", () =>
        assertFails(
            getDoc(privateProduct(customer))
        )
    );

    await test("Administrator private product read denied", () =>
        assertFails(
            getDoc(privateProduct(administrator))
        )
    );

    await test("Private collection listing denied", () =>
        assertFails(
            getDocs(
                collection(
                    administrator,
                    "store_private_products"
                )
            )
        )
    );

    await test("Customer private product creation denied", () =>
        assertFails(
            setDoc(
                doc(
                    customer,
                    "store_private_products",
                    "forged"
                ),
                { downloadObjectKey: "forged.zip" }
            )
        )
    );

    await test("Administrator private product update denied", () =>
        assertFails(
            updateDoc(
                privateProduct(administrator),
                { downloadObjectKey: "changed.zip" }
            )
        )
    );

    await test("Administrator private product deletion denied", () =>
        assertFails(
            deleteDoc(privateProduct(administrator))
        )
    );

    await test("Privileged emulator access preserved", async () => {
        await environment.withSecurityRulesDisabled(
            async context => {
                const result = await getDoc(
                    privateProduct(context.firestore())
                );

                assert.equal(result.exists(), true);

                assert.equal(
                    result.data().downloadObjectKey,
                    "test/private.zip"
                );
            }
        );
    });

    await test("Public subscription listing preserved", () =>
        assertSucceeds(
            getDocs(
                collection(
                    anonymous,
                    "subscriptionPlans"
                )
            )
        )
    );

    await test("Unauthorized subscription modification denied", () =>
        assertFails(
            updateDoc(
                doc(
                    customer,
                    "subscriptionPlans",
                    "plan-1"
                ),
                { price: 0 }
            )
        )
    );

    await test("Administrator public product deletion accepted", () =>
        assertSucceeds(
            deleteDoc(
                doc(
                    administrator,
                    "products",
                    "product-2"
                )
            )
        )
    );

    assert.equal(passed, 26);

    console.log(
        `Catalog security tests passed: ${passed}/26`
    );
} finally {
    await environment.cleanup();
}