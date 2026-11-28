export function apiUrl(input, origin = import.meta.env?.VITE_API_ORIGIN || globalThis.GR_STUDIOS_API_ORIGIN || '') {
  if (!origin) return input;
  const base = new URL(origin);
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password ||
      base.pathname !== '/' || base.search || base.hash) {
    throw new TypeError('API origin must contain only an existing HTTP(S) origin');
  }
  const current = new URL(globalThis.location?.href || 'http://localhost/');
  const url = new URL(String(input), current);
  if (url.origin !== current.origin || !/(^|\/)api(\/|$)/.test(url.pathname)) return input;
  return base.origin + url.pathname + url.search + url.hash;
}
export function apiFetch(input, init) {
  if (typeof Request !== 'undefined' && input instanceof Request) {
    const url = apiUrl(input.url);
    return globalThis.fetch(url === input.url ? input : new Request(url, input), init);
  }
  return globalThis.fetch(apiUrl(input), init);
}
