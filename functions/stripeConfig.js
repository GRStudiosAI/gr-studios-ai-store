import Stripe from "stripe";
import { defineSecret } from "firebase-functions/params";

export const stripeSecretKey = defineSecret(
    "STRIPE_SECRET_KEY"
);

export const stripeWebhookSecret = defineSecret(
    "STRIPE_WEBHOOK_SECRET"
);

export function getStripeClient() {
    const key = stripeSecretKey.value();

    if (
        typeof key !== "string" ||
        !/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.test(key)
    ) {
        throw new Error("Stripe configuration unavailable");
    }

    return new Stripe(key, {
        maxNetworkRetries: 2,
        timeout: 20000
    });
}

export function getStripeWebhookSecret() {
    const secret = stripeWebhookSecret.value();

    if (
        typeof secret !== "string" ||
        !/^whsec_[A-Za-z0-9]+$/.test(secret)
    ) {
        throw new Error("Webhook configuration unavailable");
    }

    return secret;
}