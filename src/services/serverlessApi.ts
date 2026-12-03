import { auth } from './firebase';

const allowedFunctions = [
    'storePurchaseHistory',
    'storeBillingPortal',
    'storeUpdateCustomerShipping'
] as const;

type StoreFunction = typeof allowedFunctions[number];

function resolveFunctionUrl(name: StoreFunction): string {
    if (!allowedFunctions.includes(name)) {
        throw new Error('Unsupported Store function');
    }

    const configuredBase =
        import.meta.env.VITE_STORE_FUNCTIONS_BASE_URL;

    if (
        typeof configuredBase !== 'string' ||
        !configuredBase.trim()
    ) {
        throw new Error(
            'Store serverless functions are not configured'
        );
    }

    const base = new URL(configuredBase);

    if (
        base.protocol !== 'https:' ||
        base.username ||
        base.password ||
        base.search ||
        base.hash ||
        base.port ||
        base.hostname !==
            'us-east1-ai-studio-applet-webapp-79ead.cloudfunctions.net' ||
        base.pathname !== '/'
    ) {
        throw new Error(
            'Invalid Store serverless configuration'
        );
    }

    return new URL(name, base).toString();
}

export async function serverlessStoreApi<T>(
    name: StoreFunction,
    options: RequestInit = {}
): Promise<T> {
    const url = resolveFunctionUrl(name);

    const user = auth.currentUser;

    if (!user) {
        throw new Error('Authentication required');
    }

    const token = await user.getIdToken();

    if (auth.currentUser?.uid !== user.uid) {
        throw new Error('Authentication session changed');
    }

    const headers = new Headers(options.headers);

    headers.set('Authorization', `Bearer ${token}`);
    headers.set('Accept', 'application/json');

    if (options.body) {
        headers.set('Content-Type', 'application/json');
    }

    const controller = new AbortController();

    const timer = setTimeout(
        () => controller.abort(),
        30000
    );

    try {
        const response = await fetch(url, {
            ...options,
            headers,
            signal: controller.signal,
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'error'
        });

        if (auth.currentUser?.uid !== user.uid) {
            throw new Error(
                'Authentication session changed'
            );
        }

        if (!response.ok) {
            throw new Error(
                `Store function request failed: ${response.status}`
            );
        }

        const result = await response.json() as T;

        if (auth.currentUser?.uid !== user.uid) {
            throw new Error(
                'Authentication session changed'
            );
        }

        return result;
    } finally {
        clearTimeout(timer);
    }
}