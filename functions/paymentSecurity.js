import { HttpError } from "./auth.js";

const STORE_ORIGIN = "https://store.grstudios.shop";

export function validatePaymentBody(body) {
    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body)
    ) {
        throw new HttpError(400, "Invalid request body");
    }

    return body;
}

export function validateCatalogId(value) {
    if (
        typeof value !== "string" ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(value)
    ) {
        throw new HttpError(400, "Invalid catalog identifier");
    }

    return value;
}

export function validateCustomerIdentity(customer, requestedUid) {
    const uid = customer?.uid;

    if (
        typeof uid !== "string" ||
        !uid ||
        uid.length > 128 ||
        uid.includes("/") ||
        uid === "." ||
        uid === ".." ||
        uid === "guest_user"
    ) {
        throw new HttpError(401, "Invalid customer identity");
    }

    if (
        requestedUid !== undefined &&
        requestedUid !== uid
    ) {
        throw new HttpError(403, "Account ownership verification failed");
    }

    return uid;
}

export function validateCatalogAmount(price, currency = "USD") {
    if (
        typeof price !== "number" ||
        !Number.isFinite(price) ||
        price <= 0
    ) {
        throw new HttpError(409, "Invalid catalog pricing");
    }

    if (
        typeof currency !== "string" ||
        currency.toLowerCase() !== "usd"
    ) {
        throw new HttpError(409, "Unsupported catalog currency");
    }

    const scaled = price * 100;
    const cents = Math.round(scaled);

    if (
        !Number.isSafeInteger(cents) ||
        cents <= 0 ||
        Math.abs(scaled - cents) > 0.000001
    ) {
        throw new HttpError(409, "Invalid catalog amount");
    }

    return {
        amount: cents,
        currency: "usd"
    };
}

export function validateStoreReturnUrl(
    value,
    fallback = "/account"
) {
    const candidate =
        value === undefined ||
        value === null ||
        value === ""
            ? STORE_ORIGIN + fallback
            : value;

    if (typeof candidate !== "string") {
        throw new HttpError(400, "Invalid return URL");
    }

    let target;

    try {
        target = new URL(candidate);
    } catch {
        throw new HttpError(400, "Invalid return URL");
    }

    if (
        target.origin !== STORE_ORIGIN ||
        target.protocol !== "https:" ||
        target.username ||
        target.password
    ) {
        throw new HttpError(400, "Invalid return URL");
    }

    return target.href;
}

export function validateStripeCustomerId(value) {
    if (
        typeof value !== "string" ||
        !/^cus_[A-Za-z0-9]+$/.test(value)
    ) {
        throw new HttpError(409, "Invalid billing profile");
    }

    return value;
}

export function verifyStripeCustomerOwnership(
    customer,
    expectedId,
    uid,
    expectedLiveMode
) {
    validateStripeCustomerId(expectedId);

    if (typeof expectedLiveMode !== "boolean") {
        throw new HttpError(503, "Payment environment unavailable");
    }

    if (
        !customer ||
        customer.deleted === true ||
        customer.id !== expectedId ||
        customer.metadata?.userId !== uid ||
        customer.livemode !== expectedLiveMode
    ) {
        throw new HttpError(
            403,
            "Billing profile ownership verification failed"
        );
    }

    return customer;
}

export function validateStripePriceId(value) {
    if (
        typeof value !== "string" ||
        !/^price_[A-Za-z0-9]+$/.test(value)
    ) {
        throw new HttpError(409, "Invalid Stripe price");
    }

    return value;
}

export function validatePrivateDownloadKey(value) {
    if (
        typeof value !== "string" ||
        !/^products\/[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}\/downloads\/package\.zip$/.test(value)
    ) {
        throw new HttpError(409, "Invalid private download configuration");
    }

    return value;
}
