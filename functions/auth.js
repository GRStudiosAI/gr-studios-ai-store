const STORE_ADMIN_EMAIL = "batmanbeyond349@gmail.com";
const STORE_ADMIN_UID = "To3u7iFmjIQ0adPbSrOqHGLDcor1";
export class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

export async function requireCustomer(request, auth) {
    const authorization = request.headers.authorization;

    if (typeof authorization !== "string") {
        throw new HttpError(401, "Authentication required.");
    }

    const match = authorization.match(/^Bearer ([^\s]+)$/i);

    if (!match) {
        throw new HttpError(401, "Invalid authentication.");
    }

    let customer;

    try {
        customer = await auth.verifyIdToken(match[1], true);
    } catch {
        throw new HttpError(401, "Invalid or expired authentication.");
    }

    if (!customer.uid) {
        throw new HttpError(401, "Invalid customer identity.");
    }

    return customer;
}

export async function requireAdministrator(request, auth) {
    const customer = await requireCustomer(request, auth);

    if (
        customer.uid !== STORE_ADMIN_UID ||
        customer.email_verified !== true ||
        typeof customer.email !== "string" ||
        customer.email !== STORE_ADMIN_EMAIL
    ) {
        throw new HttpError(403, "Administrator access required.");
    }

    return customer;
}

export function requireOwnership(customer, requestedUid) {
    if (
        typeof requestedUid !== "string" ||
        customer.uid !== requestedUid
    ) {
        throw new HttpError(403, "Access denied.");
    }

    return customer.uid;
}

export function sendError(response, error) {
    const status = error instanceof HttpError
        ? error.status
        : 500;

    response.set("Cache-Control", "no-store");
    response.set("X-Content-Type-Options", "nosniff");

    response.status(status).json({
        error: error instanceof HttpError
            ? error.message
            : "Internal service error."
    });
}