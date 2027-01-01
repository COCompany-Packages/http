> **Language:** **English** | [Español](./oauth2.es.md) · [Package README](../../README.md)

# OAuth2 Client Credentials (`@co-company/http/oauth2`)

```ts
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
    type OAuth2ClientAuthMethod,
    type OAuth2ClientCredentialsOptions,
    type OAuth2TokenState,
    type OAuth2InterceptorOptions,
} from "@co-company/http/oauth2";
```

## Overview & When to Use

The `@co-company/http/oauth2` subpath implements a production-ready OAuth2 `client_credentials` token manager and matching `HttpClient` interceptor. Key characteristics:

- **TC39 `Temporal`-native expiration tracking**: stores `expiresAt` as `Temporal.Instant` and checks freshness using `Temporal.Now.instant()` (zero legacy `Date` usage).
- **Single-flight deduplication**: concurrent callers share one in-flight token exchange rather than hammering the authorization server.
- **Proactive skew refresh & short-TTL safety**: refreshes tokens `expirySkewSeconds` (default `30`s) before expiration, automatically capped at `Math.floor(safeExpiresIn / 2)` for short-lived tokens so valid tokens are never treated as immediately expired.
- **Generation-safe invalidation**: calling `invalidate()` or `getToken(true)` bumps an internal generation counter so a stale in-flight exchange cannot overwrite freshly invalidated state.
- **Automatic `401 Unauthorized` retry**: `createOAuth2ClientCredentialsInterceptor` invalidates the cache and triggers a single forced refresh retry on `401`.

Use this subpath for service-to-service (M2M) API communication against OAuth2/OIDC token endpoints.

## API Reference

### Type Aliases

#### `OAuth2ClientAuthMethod`

```ts
export type OAuth2ClientAuthMethod = "body" | "basic";
```

Controls how `clientId` and `clientSecret` are transmitted to `tokenUrl`:
- `"body"`: sent as `client_id` and `client_secret` fields in the request payload.
- `"basic"`: sent in an `Authorization: Basic <base64>` header, following RFC 6749 §2.3.1 (`application/x-www-form-urlencoded` encoding of each credential before joining with `:` and Base64-encoding via `TextEncoder` + `btoa`).

### Interfaces

#### `OAuth2ClientCredentialsOptions`

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `tokenUrl` | `string` | Required | OAuth2 token endpoint URL (e.g. `https://auth.example.org/oauth/token`). |
| `clientId` | `string` | Required | OAuth2 client identifier. |
| `clientSecret` | `string` | Required | OAuth2 client secret. |
| `scope` | `string \| readonly string[] \| undefined` | `undefined` | Space-separated scope string or array of scopes (joined with `" "`). |
| `audience` | `string \| undefined` | `undefined` | Optional target audience parameter added to the token request payload. |
| `authMethod` | `OAuth2ClientAuthMethod \| undefined` | `"body"` | Send credentials in payload (`"body"`) or HTTP Basic header (`"basic"`). |
| `contentType` | `"json" \| "form" \| undefined` | `"json"` | Request payload encoding: `application/json` (`"json"`) or `application/x-www-form-urlencoded` (`"form"`). |
| `expirySkewSeconds` | `number \| undefined` | `30` | Seconds before `expires_in` to proactively refresh cached tokens (normalized to finite non-negative `>= 0`). |
| `timeoutMs` | `number \| undefined` | `8000` | Token request timeout in milliseconds (normalized to finite positive `>= 500`). |
| `extraParams` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Additional fields merged into the token request payload after `grant_type`, `scope`, and `audience`. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Custom Fetch API implementation (useful for tests or custom runtimes). |

> **Token response parsing defaults:**
> - When `expires_in` is missing or non-finite, defaults to `900` seconds. Values below `1` are clamped via `Math.max(1, expiresIn)`.
> - When `token_type` is missing or blank, defaults to `"Bearer"`.
> - When `scope` is missing or not a string in the response, falls back to the normalized requested `scope`.
> - Effective skew is capped per token at `Math.min(expirySkewSeconds, Math.floor(safeExpiresIn / 2))`.

#### `OAuth2TokenState`

| Property | Type | Description |
| --- | --- | --- |
| `accessToken` | `string` | The issued access token value. |
| `tokenType` | `string` | Token scheme returned by the server (defaults to `"Bearer"`). |
| `scope` | `string \| undefined` | Space-separated granted scope (or requested scope fallback). |
| `expiresAt` | `Temporal.Instant` | Calculated expiration timestamp (`requestedAtMs + safeExpiresIn * 1000`). |

#### `OAuth2InterceptorOptions`

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `retryOn401` | `boolean \| undefined` | `true` | Automatically invalidate cache and retry once when a request fails with `HttpError` status `401`. |

### Class: `OAuth2ClientCredentialsProvider`

Manages token acquisition, caching, deduplication, and invalidation for the `client_credentials` grant.

#### Constructor

```ts
new OAuth2ClientCredentialsProvider(options: OAuth2ClientCredentialsOptions)
```

Normalizes `expirySkewSeconds` (default `30`, min `0`) and `timeoutMs` (default `8000`, min `500`), and binds `fetchImpl ?? globalThis.fetch`.

#### Public Methods

| Method | Signature | Returns | Description |
| --- | --- | --- | --- |
| `getTokenState` | `()` | `OAuth2TokenState \| null` | Returns the currently cached token state without triggering a network call, or `null` if empty/invalidated. |
| `invalidate` | `()` | `void` | Increments the internal generation counter, clears `cached`, and resets the effective skew window so any older in-flight exchange cannot repopulate stale state. |
| `getAccessToken` | `(forceRefresh = false)` | `Promise<string>` | Calls `getToken(forceRefresh)` and returns `state.accessToken`. |
| `getToken` | `(forceRefresh = false)` | `Promise<OAuth2TokenState>` | Returns the cached token if usable and `!forceRefresh`; joins the active in-flight exchange if its generation matches; otherwise starts a new `POST` exchange (incrementing `generation` first when `forceRefresh` is `true`). |

#### Thrown Errors

| Condition | Error Type | Exact Message / Details |
| --- | --- | --- |
| Non-2xx response from `tokenUrl` | `HttpError` | Constructed with `method: "POST"`, `url: options.tokenUrl`, `correlationId: response.headers.get("x-correlation-id") ?? ""`, `attempt: 0`, `status`, `statusText`, `headers`, and `responseBody: text.slice(0, 1000)`. |
| Token response body is not valid JSON | `Error` | `"OAuth2 token endpoint returned non-JSON payload"` |
| `access_token` is missing, not a string, or blank | `Error` | `"OAuth2 token response missing valid access_token"` |
| Network failure or timeout (`AbortSignal.timeout(timeoutMs)`) | Underlying `fetch` rejection | Propagated directly from `fetchImpl`. |

### Function: `createOAuth2ClientCredentialsInterceptor(provider, options?)`

Creates an `HttpInterceptor` (with `name: "oauth2-client-credentials"`) that attaches `${state.tokenType} ${state.accessToken}` to the `Authorization` header (case-insensitively replaced via `setHeader`) and optionally refreshes once on `401 Unauthorized`.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `provider` | `OAuth2ClientCredentialsProvider` | Required | Token provider instance managing caching and exchanges. |
| `options` | `OAuth2InterceptorOptions` | `{}` | Optional settings (`retryOn401`, default `true`). |

**Internal `ctx.meta` keys used by the interceptor:**

- `__coHttpOAuth2ForceRefresh`: read and deleted in `onRequest` to pass `forceRefresh` to `provider.getToken(...)`.
- `__coHttpOAuth2Retried`: set to `true` in `onError` on the first `401` so the interceptor triggers at most one refresh retry per request.

> **Interaction with `HttpClient`:** `HttpClient` enforces a cap of 1 interceptor-triggered retry per request and skips retries for non-replayable `ReadableStream` bodies.

**Returns:** `HttpInterceptor`.

## Examples

### Quick Start: Service-to-Service Client

```ts
import { createHttpClient } from "@co-company/http";
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
} from "@co-company/http/oauth2";

const tokenProvider = new OAuth2ClientCredentialsProvider({
    tokenUrl: "https://auth.example.org/oauth/token",
    clientId: process.env.OAUTH_CLIENT_ID!,
    clientSecret: process.env.OAUTH_CLIENT_SECRET!,
    scope: ["orders:read", "orders:write"],
    audience: "https://orders-api.example.org",
});

const ordersClient = createHttpClient({
    baseUrl: "https://orders-api.example.org",
    interceptors: [createOAuth2ClientCredentialsInterceptor(tokenProvider)],
});

const orders = await ordersClient.get<readonly { id: string }[]>("/v1/orders");
console.log(orders);
```

### Variant 1: RFC 6749 Basic Auth + Form-Encoded Token Endpoint

```ts
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
} from "@co-company/http/oauth2";
import { createHttpClient } from "@co-company/http";

const identityProvider = new OAuth2ClientCredentialsProvider({
    tokenUrl: "https://idp.example.org/oauth2/v2.0/token",
    clientId: "svc:billing+eu",
    clientSecret: process.env.IDP_CLIENT_SECRET!,
    authMethod: "basic", // URL-encodes clientId/clientSecret before Base64 (RFC 6749 §2.3.1)
    contentType: "form", // application/x-www-form-urlencoded
    scope: "api://billing/.default",
    expirySkewSeconds: 60,
    timeoutMs: 5000,
    extraParams: { resource: "https://billing.example.org" },
});

const billingClient = createHttpClient({
    baseUrl: "https://billing.example.org",
    interceptors: [
        createOAuth2ClientCredentialsInterceptor(identityProvider, {
            retryOn401: true,
        }),
    ],
});
```

### Variant 2: Handling Token Errors, Inspection with `Temporal`, and Manual Invalidation

```ts
import { isHttpError } from "@co-company/http/errors";
import { OAuth2ClientCredentialsProvider } from "@co-company/http/oauth2";

const provider = new OAuth2ClientCredentialsProvider({
    tokenUrl: "https://auth.example.org/oauth/token",
    clientId: "reports-worker",
    clientSecret: process.env.REPORTS_SECRET!,
});

try {
    const state = await provider.getToken();
    const remainingSeconds = Temporal.Now.instant()
        .until(state.expiresAt)
        .total("seconds");
    console.log(`Token type=${state.tokenType}, expires in ${Math.round(remainingSeconds)}s`);
} catch (error) {
    if (isHttpError(error)) {
        // Non-2xx response from tokenUrl (responseBody truncated to 1000 chars)
        console.error(`Token endpoint failed (${error.status}):`, error.responseBody);
    } else if (error instanceof Error) {
        // Non-JSON payload, missing access_token, or network/timeout error
        console.error("OAuth2 exchange error:", error.message);
    }
    throw error;
}

// After a credential rotation event, invalidate so older in-flight calls cannot overwrite cache
provider.invalidate();
console.log("Cached state after invalidate:", provider.getTokenState()); // null
```

### Variant 3: Scoped Interceptor Sharing One Provider Across Multiple Clients

```ts
import { createHttpClient } from "@co-company/http";
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
} from "@co-company/http/oauth2";

const sharedProvider = new OAuth2ClientCredentialsProvider({
    tokenUrl: "https://auth.example.org/oauth/token",
    clientId: "gateway-svc",
    clientSecret: process.env.GATEWAY_SECRET!,
    scope: ["catalog:read", "inventory:read"],
});

const authInterceptor = createOAuth2ClientCredentialsInterceptor(sharedProvider, {
    retryOn401: true,
});

// Concurrent calls from both clients share one single-flight token exchange
export const catalogClient = createHttpClient({
    baseUrl: "https://catalog.example.org",
    interceptors: [authInterceptor],
});

export const inventoryClient = createHttpClient({
    baseUrl: "https://inventory.example.org",
    interceptors: [authInterceptor],
});

const [products, stock] = await Promise.all([
    catalogClient.get("/v1/products"),
    inventoryClient.get("/v1/stock"),
]);
```
