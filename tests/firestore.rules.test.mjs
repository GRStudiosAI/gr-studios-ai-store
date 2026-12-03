import fs from 'node:fs';

import {
    initializeTestEnvironment,
    assertSucceeds,
    assertFails
} from '@firebase/rules-unit-testing';

import {
    doc,
    collection,
    query,
    where,
    orderBy,
    limit,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    serverTimestamp
} from 'firebase/firestore';

const projectId = 'demo-gr-store-security';

if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8089') {
    throw new Error('Expected local emulator is not configured.');
}

const environment = await initializeTestEnvironment({
    projectId,
    firestore: {
        host: '127.0.0.1',
        port: 8089,
        rules: fs.readFileSync('firestore.rules', 'utf8')
    }
});

let passed = 0;
let failed = 0;

async function test(name, operation) {
    try {
        await operation();
        passed++;
        console.log('[PASS] ' + name);
    } catch (error) {
        failed++;
        console.error('[FAIL] ' + name);
        console.error(error.message);
    }
}

try {
    await environment.clearFirestore();

    const alice = environment.authenticatedContext(
        'customer-alice',
        {
            email: 'alice@example.invalid',
            email_verified: true
        }
    ).firestore();

    const bob = environment.authenticatedContext(
        'customer-bob',
        {
            email: 'bob@example.invalid',
            email_verified: true
        }
    ).firestore();

    const anonymous =
        environment.unauthenticatedContext().firestore();

    await environment.withSecurityRulesDisabled(async context => {
        const db = context.firestore();

        await setDoc(doc(db, 'users', 'customer-bob'), {
            uid: 'customer-bob',
            displayName: 'Bob',
            email: 'bob@example.invalid',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        await setDoc(doc(db, 'notifications', 'notice-alice'), {
            userId: 'customer-alice',
            title: 'Test notification',
            message: 'Emulator only',
            type: 'system',
            read: false,
            createdAt: serverTimestamp()
        });

        await setDoc(doc(db, 'notifications', 'notice-bob'), {
            userId: 'customer-bob',
            title: 'Private notification',
            message: 'Emulator only',
            type: 'system',
            read: false,
            createdAt: serverTimestamp()
        });

        await setDoc(doc(db, 'products', 'test-product'), {
            name: 'Test product',
            price: 10
        });
    });

    const profile = {
        uid: 'customer-alice',
        displayName: 'Alice',
        email: 'alice@example.invalid',
        photoURL: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    };

    console.log('\n=== CUSTOMER PROFILE PERMISSIONS ===');

    await test('Customer creates own profile', () =>
        assertSucceeds(setDoc(
            doc(alice, 'users', 'customer-alice'), profile
        ))
    );

    await test('Customer reads own profile', () =>
        assertSucceeds(getDoc(
            doc(alice, 'users', 'customer-alice')
        ))
    );

    await test('Cross-account profile read denied', () =>
        assertFails(getDoc(
            doc(alice, 'users', 'customer-bob')
        ))
    );

    await test('Anonymous profile read denied', () =>
        assertFails(getDoc(
            doc(anonymous, 'users', 'customer-alice')
        ))
    );

    await test('Customer profile update accepted', () =>
        assertSucceeds(updateDoc(
            doc(alice, 'users', 'customer-alice'),
            {
                displayName: 'Updated Alice',
                updatedAt: serverTimestamp()
            }
        ))
    );

    await test('Cross-account profile update denied', () =>
        assertFails(updateDoc(
            doc(alice, 'users', 'customer-bob'),
            {
                displayName: 'Unauthorized',
                updatedAt: serverTimestamp()
            }
        ))
    );

    for (const field of [
        'isAdmin', 'isStaff', 'isVIP', 'isVerified'
    ]) {
        await test('Protected privilege denied: ' + field, () =>
            assertFails(updateDoc(
                doc(alice, 'users', 'customer-alice'),
                {
                    [field]: true,
                    updatedAt: serverTimestamp()
                }
            ))
        );
    }

    await test('Stripe customer identity modification denied', () =>
        assertFails(updateDoc(
            doc(alice, 'users', 'customer-alice'),
            {
                stripeCustomerId: 'unauthorized',
                updatedAt: serverTimestamp()
            }
        ))
    );

    await test('Customer email modification denied', () =>
        assertFails(updateDoc(
            doc(alice, 'users', 'customer-alice'),
            {
                email: 'other@example.invalid',
                updatedAt: serverTimestamp()
            }
        ))
    );

    await test('Invalid profile image protocol denied', () =>
        assertFails(updateDoc(
            doc(alice, 'users', 'customer-alice'),
            {
                photoURL: 'http://example.invalid/image.png',
                updatedAt: serverTimestamp()
            }
        ))
    );

    await test('Oversized biography denied', () =>
        assertFails(updateDoc(
            doc(alice, 'users', 'customer-alice'),
            {
                bio: 'x'.repeat(2001),
                updatedAt: serverTimestamp()
            }
        ))
    );

    await test('Valid wishlist accepted', () =>
        assertSucceeds(updateDoc(
            doc(alice, 'users', 'customer-alice'),
            {
                wishlist: ['test-product'],
                updatedAt: serverTimestamp()
            }
        ))
    );

    await test('Oversized wishlist denied', () =>
        assertFails(updateDoc(
            doc(alice, 'users', 'customer-alice'),
            {
                wishlist: Array(501).fill('test-product'),
                updatedAt: serverTimestamp()
            }
        ))
    );

    await test('Customer profile deletion denied', () =>
        assertFails(deleteDoc(
            doc(alice, 'users', 'customer-alice')
        ))
    );

    console.log('\n=== CUSTOMER NOTIFICATION PERMISSIONS ===');

    await test('Customer reads own notification', () =>
        assertSucceeds(getDoc(
            doc(alice, 'notifications', 'notice-alice')
        ))
    );

    await test('Cross-account notification read denied', () =>
        assertFails(getDoc(
            doc(alice, 'notifications', 'notice-bob')
        ))
    );

    await test('Customer notification query accepted', () =>
        assertSucceeds(getDocs(query(
            collection(alice, 'notifications'),
            where('userId', '==', 'customer-alice'),
            orderBy('createdAt', 'desc'),
            limit(100)
        )))
    );

    await test('Unrestricted notification query denied', () =>
        assertFails(getDocs(
            collection(alice, 'notifications')
        ))
    );

    await test('Customer marks own notification as read', () =>
        assertSucceeds(updateDoc(
            doc(alice, 'notifications', 'notice-alice'),
            { read: true }
        ))
    );

    await test('Cross-account notification update denied', () =>
        assertFails(updateDoc(
            doc(alice, 'notifications', 'notice-bob'),
            { read: true }
        ))
    );

    await test('Notification content modification denied', () =>
        assertFails(updateDoc(
            doc(alice, 'notifications', 'notice-alice'),
            { message: 'Unauthorized modification' }
        ))
    );

    await test('Cross-account notification deletion denied', () =>
        assertFails(deleteDoc(
            doc(alice, 'notifications', 'notice-bob')
        ))
    );

    await test('Customer deletes own notification', () =>
        assertSucceeds(deleteDoc(
            doc(alice, 'notifications', 'notice-alice')
        ))
    );

    console.log('\n=== BUG REPORT PERMISSIONS ===');

    const report = {
        reporterId: 'customer-alice',
        title: 'Test report',
        description: 'Emulator security validation',
        createdAt: serverTimestamp()
    };

    await test('Authenticated bug report accepted', () =>
        assertSucceeds(setDoc(
            doc(alice, 'bugReports', 'report-alice'), report
        ))
    );

    await test('Anonymous bug report denied', () =>
        assertFails(setDoc(
            doc(anonymous, 'bugReports', 'anonymous-report'),
            report
        ))
    );

    await test('Forged reporter identity denied', () =>
        assertFails(setDoc(
            doc(bob, 'bugReports', 'forged-report'), report
        ))
    );

    await test('Oversized report denied', () =>
        assertFails(setDoc(
            doc(alice, 'bugReports', 'oversized-report'),
            {
                ...report,
                description: 'x'.repeat(5001)
            }
        ))
    );

    await test('Customer reads own bug report', () =>
        assertSucceeds(getDoc(
            doc(alice, 'bugReports', 'report-alice')
        ))
    );

    await test('Cross-account bug report read denied', () =>
        assertFails(getDoc(
            doc(bob, 'bugReports', 'report-alice')
        ))
    );

    console.log('\n=== PRODUCT AND PAYMENT PERMISSIONS ===');

    await test('Public product read accepted', () =>
        assertSucceeds(getDoc(
            doc(anonymous, 'products', 'test-product')
        ))
    );

    await test('Unauthorized product price modification denied', () =>
        assertFails(updateDoc(
            doc(alice, 'products', 'test-product'),
            { price: 0 }
        ))
    );

    await test('Unauthorized purchase creation denied', () =>
        assertFails(setDoc(
            doc(alice, 'purchases', 'fake-purchase'),
            {
                userId: 'customer-alice',
                status: 'paid'
            }
        ))
    );

    for (const name of [
        'store_payment_events',
        'store_checkout_intents',
        'store_entitlements',
        'store_webauthn_credentials',
        'store_webauthn_rate_limits'
    ]) {
        await test('Private collection read denied: ' + name, () =>
            assertFails(getDoc(
                doc(alice, name, 'test-record')
            ))
        );

        await test('Private collection write denied: ' + name, () =>
            assertFails(setDoc(
                doc(alice, name, 'test-record'),
                { userId: 'customer-alice' }
            ))
        );
    }

    console.log('\n=== FIRESTORE SECURITY TEST RESULTS ===');
    console.log('Passed: ' + passed);
    console.log('Failed: ' + failed);
    console.log('Total: ' + (passed + failed));

    if (failed > 0) {
        process.exitCode = 1;
    }
} finally {
    await environment.cleanup();
}