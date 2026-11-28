export interface SharedApiOptions {
  baseUrl: string;
  getAccessToken?: () => Promise<string | undefined>;
}

export class SharedApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: SharedApiOptions["getAccessToken"];

  constructor(options: SharedApiOptions) {
    const parsed = new URL(options.baseUrl);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
      throw new Error("Shared API requires HTTPS outside localhost.");
    }
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.getAccessToken = options.getAccessToken;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!path.startsWith("/") || path.startsWith("//")) {
      throw new Error("API path must start with a single slash.");
    }

    const token = await this.getAccessToken?.();
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");

    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (token) headers.set("Authorization", `Bearer ${token}`);

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (!response.ok) {
      throw new Error(`Shared API request failed: HTTP ${response.status}`);
    }

    return response.json() as Promise<T>;
  }
}
