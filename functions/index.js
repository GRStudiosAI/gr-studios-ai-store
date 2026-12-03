import {
    createShippingHandler
} from "./shippingHandler.js";

import {
    stripeSecretKey as billingPortalStripeSecret,
    getStripeClient as getBillingPortalStripe
} from "./stripeConfig.js";

import {
    createBillingPortalHandler
} from "./billingPortal.js";
import { createPurchaseHistoryHandler, createAdminPurchaseHistoryHandler } from "./purchases.js";

import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";

const PROJECT_ID = "ai-studio-applet-webapp-79ead";
const DATABASE_ID = "ai-studio-651a0f3d-4a43-4ea0-9e3b-cb50262d1ace";

setGlobalOptions({
    region: "us-east1",
    minInstances: 0,
    maxInstances: 10,
    timeoutSeconds: 60,
    memory: "256MiB"
});

const appName = "gr-studios-ai-store";

const app = getApps().find(
    (existing) => existing.name === appName
) ?? initializeApp(
    { projectId: PROJECT_ID },
    appName
);

if (app.options.projectId !== PROJECT_ID) {
    throw new Error("Incorrect Store Firebase project.");
}

const auth = getAuth(app);
const db = getFirestore(app, DATABASE_ID);

export const storeHealth = onRequest(
    { cors: false },
    (request, response) => {
        response.set("Cache-Control", "no-store");
        response.set("X-Content-Type-Options", "nosniff");

        if (request.method !== "GET") {
            response.set("Allow", "GET");
            response.status(405).json({
                error: "Method not allowed"
            });
            return;
        }

        response.status(200).json({
            service: "GR Studios AI Store",
            runtime: "serverless",
            status: "available"
        });
    }
);

export const storePurchaseHistory = onRequest(
    {
        cors: ["https://store.grstudios.shop"]
    },
    createPurchaseHistoryHandler(auth, db)
);

export const storeAdminPurchaseHistory = onRequest(
    {
        cors: ["https://store.grstudios.shop"]
    },
    createAdminPurchaseHistoryHandler(auth, db)
);

export const storeBillingPortal = onRequest(
    {
        cors: ["https://store.grstudios.shop"],
        secrets: [billingPortalStripeSecret],
        minInstances: 0,
        maxInstances: 10,
        timeoutSeconds: 60,
        memory: "256MiB"
    },
    createBillingPortalHandler({
        auth,
        db,
        getStripe: getBillingPortalStripe,
        expectedLiveMode: true
    })
);

export const storeUpdateCustomerShipping = onRequest(
    {
        cors: ["https://store.grstudios.shop"],
        secrets: [billingPortalStripeSecret],
        minInstances: 0,
        maxInstances: 10,
        timeoutSeconds: 60,
        memory: "256MiB"
    },
    createShippingHandler({
        auth,
        db,
        getStripe: getBillingPortalStripe,
        expectedLiveMode: true
    })
);
