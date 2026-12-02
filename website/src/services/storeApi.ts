import { GR_API_BASE } from '../config/api';
import { auth } from './firebase';

export async function storeApi<T>(
    endpoint: string,
    options: RequestInit = {}
): Promise<T> {
    const user = auth.currentUser;

    if (!user) {
        throw new Error('Authentication required');
    }

    const token = await user.getIdToken();
    const headers = new Headers(options.headers);

    headers.set('Authorization', `Bearer ${token}`);
    headers.set('Accept', 'application/json');

    if (options.body) {
        headers.set('Content-Type', 'application/json');
    }

    const response = await fetch(
        `${GR_API_BASE}/store/api${endpoint}`,
        {
            ...options,
            headers,
            cache: 'no-store',
            credentials: 'omit'
        }
    );

    if (!response.ok) {
        throw new Error(
            `Store API request failed: ${response.status}`
        );
    }

    return response.json() as Promise<T>;
}

export async function publicStoreApi<T>(
    endpoint: string
): Promise<T> {
    const response = await fetch(
        `${GR_API_BASE}/store/api${endpoint}`,
        {
            method: 'GET',
            headers: {
                Accept: 'application/json'
            },
            cache: 'no-store',
            credentials: 'omit'
        }
    );

    if (!response.ok) {
        throw new Error(
            `Store API request failed: ${response.status}`
        );
    }

    return response.json() as Promise<T>;
}