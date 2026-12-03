import {
    requireCustomer,
    requireAdministrator,
    HttpError,
    sendError
} from "./auth.js";

function serializePurchase(document, userId, administrator) {
    const data = document.data();

    const purchase = {
        id: document.id,
        userId,
        transactionId: data.transactionId,
        amount: data.amount,
        currency: data.currency,
        type: data.type,
        planId: data.planId,
        customerEmail: data.customerEmail,
        status: data.status,
        createdAt: data.createdAt
    };

    if (!administrator) {
        purchase.productId = data.productId;
    }

    return purchase;
}

function createHandler(auth, db, administrator) {
    return async (request, response) => {
        response.set("Cache-Control", "no-store");
        response.set("X-Content-Type-Options", "nosniff");

        try {
            if (request.method !== "GET") {
                response.set("Allow", "GET");
                throw new HttpError(405, "Method not allowed.");
            }

            const customer = administrator
                ? await requireAdministrator(request, auth)
                : await requireCustomer(request, auth);

            if (
                request.query?.userId !== undefined &&
                (
                    administrator ||
                    request.query.userId !== customer.uid
                )
            ) {
                throw new HttpError(403, "Access denied.");
            }

            let purchaseQuery = db.collection("purchases");

            if (!administrator) {
                purchaseQuery = purchaseQuery.where(
                    "userId", "==", customer.uid
                );
            }

            const snapshot = await purchaseQuery
                .orderBy("createdAt", "desc")
                .get();

            const purchases = snapshot.docs.map(document =>
                serializePurchase(
                    document,
                    administrator
                        ? document.data().userId
                        : customer.uid,
                    administrator
                )
            );

            response.status(200).json(purchases);
        } catch (error) {
            sendError(response, error);
        }
    };
}

export function createPurchaseHistoryHandler(auth, db) {
    return createHandler(auth, db, false);
}

export function createAdminPurchaseHistoryHandler(auth, db) {
    return createHandler(auth, db, true);
}