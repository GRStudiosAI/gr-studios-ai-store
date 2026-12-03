import { HttpError } from "./auth.js";

import {
    validatePaymentBody,
    validateCustomerIdentity
} from "./paymentSecurity.js";

export const MAX_SHIPPING_ADDRESSES = 20;

function validateObject(value, allowed) {
    validatePaymentBody(value);

    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) {
            throw new HttpError(
                400,
                "Unsupported shipping field"
            );
        }
    }

    return value;
}

function validateText(value, max, required = true) {
    if (!required && value === undefined) {
        return "";
    }

    if (typeof value !== "string") {
        throw new HttpError(
            400,
            "Invalid shipping address field"
        );
    }

    const normalized = value.trim();

    if (
        normalized.length > max ||
        (required && !normalized) ||
        /[\u0000-\u001F\u007F]/u.test(value)
    ) {
        throw new HttpError(
            400,
            "Invalid shipping address field"
        );
    }

    return normalized;
}

export function validateShippingAddress(value) {
    const input = validateObject(
        value,
        ["name", "address"]
    );

    const address = validateObject(
        input.address,
        [
            "line1",
            "line2",
            "city",
            "state",
            "postal_code",
            "country"
        ]
    );

    const country = validateText(
        address.country,
        2
    ).toUpperCase();

    if (!/^[A-Z]{2}$/.test(country)) {
        throw new HttpError(
            400,
            "Invalid shipping country"
        );
    }

    return Object.freeze({
        name: validateText(input.name, 150),
        address: Object.freeze({
            line1: validateText(address.line1, 200),
            line2: validateText(address.line2, 200, false),
            city: validateText(address.city, 100),
            state: validateText(address.state, 100, false),
            postal_code: validateText(
                address.postal_code,
                32,
                false
            ),
            country
        })
    });
}

export function validateShippingAddresses(value) {
    if (
        !Array.isArray(value) ||
        value.length > MAX_SHIPPING_ADDRESSES
    ) {
        throw new HttpError(
            400,
            "Invalid shipping address collection"
        );
    }

    return Object.freeze(
        value.map(validateShippingAddress)
    );
}

export function validateShippingRequest(customer, body) {
    const input = validateObject(
        body,
        [
            "userId",
            "shippingAddresses",
            "primaryAddressIndex"
        ]
    );

    const uid = validateCustomerIdentity(
        customer,
        input.userId
    );

    const shippingAddresses =
        validateShippingAddresses(
            input.shippingAddresses
        );

    const index = input.primaryAddressIndex;

    if (shippingAddresses.length === 0) {
        if (index !== null) {
            throw new HttpError(
                400,
                "Invalid primary shipping address"
            );
        }

        return Object.freeze({
            uid,
            shippingAddresses,
            primaryAddress: null
        });
    }

    if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= shippingAddresses.length
    ) {
        throw new HttpError(
            400,
            "Invalid primary shipping address"
        );
    }

    return Object.freeze({
        uid,
        shippingAddresses,
        primaryAddress: shippingAddresses[index]
    });
}