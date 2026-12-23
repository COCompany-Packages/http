import { isHttpError } from "../errors/index.js";
import type { HttpInterceptor } from "../types/index.js";

export type OAuth2ClientAuthMethod = "body" | "basic";

export interface OAuth2ClientCredentialsOptions {
    /** Token endpoint URL (e.g. `https://auth.example.org/oauth/token`). */
    readonly tokenUrl: string;
    readonly clientId: string;
    readonly clientSecret: string;
    /** Space-separated scope string or array of scopes. */
    readonly scope?: string | readonly string[] | undefined;
    /** Optional target audience parameter. */
    readonly audience?: string | undefined;
    /** Send credentials in request body (default: `"body"`) or HTTP Basic header (`"basic"`). */
    readonly authMethod?: OAuth2ClientAuthMethod | undefined;
    /** Content encoding for token requests (default: `"json"`). */
    readonly contentType?: "json" | "form" | undefined;
    /** Seconds before `expires_in` to proactively refresh cached tokens (default: 30). */
    readonly expirySkewSeconds?: number | undefined;
    /** Request timeout in milliseconds (default: 8000). */
    readonly timeoutMs?: number | undefined;
    /** Additional fields merged into the token request payload. */
    readonly extraParams?: Readonly<Record<string, string>> | undefined;
    /** Custom Fetch API implementation (defaults to `globalThis.fetch`). */
    readonly fetchImpl?: typeof fetch | undefined;
}

export interface OAuth2TokenState {
    readonly accessToken: string;
    readonly tokenType: string;
    readonly scope?: string | undefined;
    readonly expiresAt: Temporal.Instant;
}

function encodeBasicAuth(clientId: string, clientSecret: string): string {
    const raw = `${clientId}:${clientSecret}`;
    if (typeof Buffer !== "undefined") {
        return Buffer.from(raw, "utf8").toString("base64");
    }
    return btoa(raw);
}

/**
 * OAuth2 `client_credentials` token manager with:
 * - TC39 `Temporal.Now.instant()` expiration caching (zero legacy `Date`)
 * - Single-flight deduplication so concurrent callers share one token exchange
 * - Proactive expiry skew refresh and manual invalidation
 */
export class OAuth2ClientCredentialsProvider {
    private readonly fetchFn: typeof fetch;
    private readonly expirySkewSeconds: number;
    private readonly timeoutMs: number;
    private cached: OAuth2TokenState | null = null;
    private inFlight: Promise<OAuth2TokenState> | null = null;

    constructor(private readonly options: OAuth2ClientCredentialsOptions) {
        this.fetchFn = options.fetchImpl ?? globalThis.fetch;
        this.expirySkewSeconds = Math.max(0, options.expirySkewSeconds ?? 30);
        this.timeoutMs = Math.max(500, options.timeoutMs ?? 8000);
    }

    getTokenState(): OAuth2TokenState | null {
        return this.cached;
    }

    invalidate(): void {
        this.cached = null;
    }

    private isTokenUsable(state: OAuth2TokenState): boolean {
        const nowMs = Temporal.Now.instant().epochMilliseconds;
        return state.expiresAt.epochMilliseconds - this.expirySkewSeconds * 1000 > nowMs;
    }

    async getAccessToken(forceRefresh = false): Promise<string> {
        const state = await this.getToken(forceRefresh);
        return state.accessToken;
    }

    async getToken(forceRefresh = false): Promise<OAuth2TokenState> {
        if (!forceRefresh && this.cached && this.isTokenUsable(this.cached)) {
            return this.cached;
        }
        if (this.inFlight) {
            return this.inFlight;
        }

        const exchange = this.fetchFreshToken().finally(() => {
            this.inFlight = null;
        });
        this.inFlight = exchange;
        return exchange;
    }

    private async fetchFreshToken(): Promise<OAuth2TokenState> {
        const authMethod = this.options.authMethod ?? "body";
        const contentType = this.options.contentType ?? "json";
        const scope: string | undefined =
            typeof this.options.scope === "string"
                ? this.options.scope
                : this.options.scope
                  ? this.options.scope.join(" ")
                  : undefined;

        const payload: Record<string, string> = {
            grant_type: "client_credentials",
            ...(scope ? { scope } : {}),
            ...(this.options.audience ? { audience: this.options.audience } : {}),
            ...(this.options.extraParams ?? {}),
        };

        const headers: Record<string, string> = {
            Accept: "application/json",
        };
        if (authMethod === "basic") {
            headers.Authorization = `Basic ${encodeBasicAuth(this.options.clientId, this.options.clientSecret)}`;
        } else {
            payload.client_id = this.options.clientId;
            payload.client_secret = this.options.clientSecret;
        }

        let body: string;
        if (contentType === "form") {
            headers["Content-Type"] = "application/x-www-form-urlencoded";
            body = new URLSearchParams(payload).toString();
        } else {
            headers["Content-Type"] = "application/json";
            body = JSON.stringify(payload);
        }

        const requestedAtMs = Temporal.Now.instant().epochMilliseconds;
        const response = await this.fetchFn(this.options.tokenUrl, {
            method: "POST",
            headers,
            body,
            signal: AbortSignal.timeout(this.timeoutMs),
        });

        const text = await response.text();
        if (!response.ok) {
            throw new Error(
                `OAuth2 token request failed with HTTP ${response.status}: ${text.slice(0, 300)}`,
            );
        }

        let parsed: Record<string, unknown>;
        try {
            parsed = JSON.parse(text) as Record<string, unknown>;
        } catch {
            throw new Error("OAuth2 token endpoint returned non-JSON payload");
        }

        const accessToken = parsed.access_token;
        if (typeof accessToken !== "string" || accessToken.trim() === "") {
            throw new Error("OAuth2 token response missing valid access_token");
        }
        const expiresIn =
            typeof parsed.expires_in === "number" && Number.isFinite(parsed.expires_in)
                ? parsed.expires_in
                : 900;
        const tokenType =
            typeof parsed.token_type === "string" && parsed.token_type.trim() !== ""
                ? parsed.token_type
                : "Bearer";

        const state: OAuth2TokenState = {
            accessToken,
            tokenType,
            scope: typeof parsed.scope === "string" ? parsed.scope : scope,
            expiresAt: Temporal.Instant.fromEpochMilliseconds(
                requestedAtMs + Math.max(1, expiresIn) * 1000,
            ),
        };
        this.cached = state;
        return state;
    }
}

export interface OAuth2InterceptorOptions {
    /** Automatically invalidate cache and retry once when a request receives `401 Unauthorized` (default: true). */
    readonly retryOn401?: boolean | undefined;
}

/**
 * Attaches OAuth2 `client_credentials` Bearer tokens to outgoing requests and
 * optionally refreshes the cached token once on `401 Unauthorized`.
 */
export function createOAuth2ClientCredentialsInterceptor(
    provider: OAuth2ClientCredentialsProvider,
    options: OAuth2InterceptorOptions = {},
): HttpInterceptor {
    const retryOn401 = options.retryOn401 ?? true;
    const retriedFlag = "__coHttpOAuth2Retried";

    return {
        name: "oauth2-client-credentials",
        async onRequest(ctx): Promise<void> {
            const state = await provider.getToken(Boolean(ctx.meta[retriedFlag]));
            ctx.headers.Authorization = `${state.tokenType} ${state.accessToken}`;
        },
        onError(error, ctx) {
            if (retryOn401 && isHttpError(error) && error.status === 401 && !ctx.meta[retriedFlag]) {
                ctx.meta[retriedFlag] = true;
                provider.invalidate();
                return { retry: true };
            }
            return undefined;
        },
    };
}
