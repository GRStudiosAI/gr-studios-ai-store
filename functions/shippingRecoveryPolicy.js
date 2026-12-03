import { HttpError } from "./auth.js";

export const SHIPPING_RECOVERY_POLICY = Object.freeze({
    automaticReplay: false,
    automaticLockExpiration: false,
    automaticLockRelease: false,
    manualReconciliationRequired: true
});

export function requireAutomaticShippingRecovery() {
    throw new HttpError(
        503,
        "Shipping recovery requires manual reconciliation"
    );
}

export function getShippingRecoveryPolicy() {
    return SHIPPING_RECOVERY_POLICY;
}