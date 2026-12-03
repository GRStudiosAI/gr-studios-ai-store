import { FieldValue } from "firebase-admin/firestore";
import { HttpError } from "./auth.js";

function conflict() {
    throw new HttpError(
        409,
        "Checkout session completion conflict"
    );
}

function validateLock(lock) {
    if (
        !lock ||
        lock.version !== 1 ||
        lock.status !== "creating" ||
        typeof lock.intentId !== "string" ||
        !/^[a-f0-9]{64}$/.test(lock.intentId) ||
        typeof lock.fingerprint !== "string" ||
        !/^[a-f0-9]{64}$/.test(lock.fingerprint) ||
        typeof lock.uid !== "string" ||
        !lock.uid.trim() ||
        lock.uid.length > 128 ||
        /[\u0000-\u001f\u007f]/.test(lock.uid) ||
        typeof lock.stripeCustomerId !== "string" ||
        !/^cus_[A-Za-z0-9]+$/.test(
            lock.stripeCustomerId
        ) ||
        typeof lock.expectedLiveMode !== "boolean" ||
        lock.idempotencyKey !==
            `store-checkout-v1-${lock.intentId}` ||
        typeof lock.lockToken !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
            lock.lockToken
        )
    ) {
        conflict();
    }
}

function validateSession(session, lock) {
    const prefix = lock.expectedLiveMode
        ? "cs_live_"
        : "cs_test_";

    if (
        !session ||
        session.object !== "checkout.session" ||
        typeof session.id !== "string" ||
        session.id.length > 255 ||
        !session.id.startsWith(prefix) ||
        !/^cs_(live|test)_[A-Za-z0-9]+$/.test(
            session.id
        ) ||
        session.livemode !== lock.expectedLiveMode ||
        session.status !== "open" ||
        session.client_reference_id !== lock.intentId ||
        session.metadata?.system !== "store" ||
        session.metadata?.uid !== lock.uid ||
        session.metadata?.checkoutIntentId !==
            lock.intentId ||
        session.customer !== lock.stripeCustomerId ||
        !["payment", "subscription"].includes(
            session.mode
        ) ||
        session.currency !== "usd" ||
        !Number.isSafeInteger(session.amount_subtotal) ||
        session.amount_subtotal <= 0 ||
        !Number.isSafeInteger(session.expires_at) ||
        session.expires_at <= Math.floor(Date.now() / 1000)
    ) {
        conflict();
    }

    if (
        typeof session.url !== "string" ||
        session.url.length > 4096
    ) {
        conflict();
    }

    let url;

    try {
        url = new URL(session.url);
    } catch {
        conflict();
    }

    if (
        url.origin !== "https://checkout.stripe.com" ||
        url.username ||
        url.password ||
        !url.pathname.startsWith("/c/pay/")
    ) {
        conflict();
    }

    return Object.freeze({
        id: session.id,
        url: session.url,
        mode: session.mode,
        currency: session.currency,
        subtotal: session.amount_subtotal,
        expiresAt: session.expires_at
    });
}

export async function completeCheckoutSessionLock({
    db,
    lock,
    session
} = {}) {
    validateLock(lock);

    const verifiedSession = validateSession(
        session,
        lock
    );

    const identity = Object.freeze({
        version: lock.version,
        intentId: lock.intentId,
        fingerprint: lock.fingerprint,
        uid: lock.uid,
        stripeCustomerId: lock.stripeCustomerId,
        expectedLiveMode: lock.expectedLiveMode,
        idempotencyKey: lock.idempotencyKey
    });

    const lockToken = lock.lockToken;

    try {
        const reference = db
            .collection("store_checkout_intents")
            .doc(identity.intentId);

        return await db.runTransaction(
            async transaction => {
                const snapshot = await transaction.get(
                    reference
                );

                if (!snapshot.exists) {
                    conflict();
                }

                const record = snapshot.data();

                if (!record) {
                    conflict();
                }

                for (const [key, value] of Object.entries(
                    identity
                )) {
                    if (record[key] !== value) {
                        conflict();
                    }
                }

                if (
                    record.mode !== verifiedSession.mode ||
                    record.currency !== verifiedSession.currency ||
                    record.subtotal !== verifiedSession.subtotal
                ) {
                    conflict();
                }

                if (record.status === "session_created") {
                    if (
                        record.stripeSessionId !==
                            verifiedSession.id ||
                        record.stripeSessionExpiresAt !==
                            verifiedSession.expiresAt ||
                        record.sessionCompletionToken !==
                            lockToken ||
                        record.sessionLockToken != null
                    ) {
                        conflict();
                    }

                    return Object.freeze({
                        intentId: identity.intentId,
                        stripeSessionId: verifiedSession.id,
                        status: "session_created",
                        completed: false
                    });
                }

                if (
                    record.status !== "creating" ||
                    record.sessionLockToken !== lockToken ||
                    record.sessionLockAcquiredAt == null ||
                    record.stripeSessionId !== null ||
                    record.sessionCompletionToken != null
                ) {
                    conflict();
                }

                transaction.update(reference, {
                    status: "session_created",
                    stripeSessionId: verifiedSession.id,
                    stripeSessionExpiresAt:
                        verifiedSession.expiresAt,
                    sessionCompletionToken: lockToken,
                    sessionLockToken: null,
                    sessionLockAcquiredAt: null,
                    sessionCreatedAt:
                        FieldValue.serverTimestamp(),
                    updatedAt:
                        FieldValue.serverTimestamp()
                });

                return Object.freeze({
                    intentId: identity.intentId,
                    stripeSessionId: verifiedSession.id,
                    status: "session_created",
                    completed: true
                });
            }
        );
    } catch (error) {
        if (error instanceof HttpError) {
            throw error;
        }

        throw new HttpError(
            503,
            "Checkout session completion temporarily unavailable"
        );
    }
}