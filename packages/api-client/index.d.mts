export function apiUrl<T extends string | URL>(input: T, origin?: string): T | string;
export function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
