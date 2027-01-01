> **Language:** **English** | [Español](./client.es.md) · [Package README](../../README.md)

# HTTP Client (`@co-company/http/client`)

```ts
import {
    HttpClient,
    createHttpClient,
    configureHttpClient,
    getHttpClient,
    isHttpClientConfigured,
    resetHttpClient,
    http,
    type GlobalHttpClient,
} from "@co-company/http/client";
```

Everything exported from `@co-company/http/client` is also re-exported from the root package barrel `@co-company/http` alongside types, errors, retry helpers, circuit breaker, interceptors, and OAuth2 utilities.

## Overview & When to Use It

`HttpClient` is a zero-dependency, TC39 `Temporal`-native HTTP client built directly on the Fetch standard (`globalThis.fetch`). It provides:

- **Idempotency-aware retries** with exponential backoff, equal jitter (50%–100%), and `Retry-After` header support.
- **Built-in Circuit Breaker composition** (per-host, per-route, or shared `CircuitBreaker` instance) checked before timeout timers are allocated.
- **Composable interceptors** (`onRequest`, `onResponse`, `onError`) with dynamic registration (`use`, `useRequest`, `useResponse`, `useError`), ejection disposers, and route/method/host matching.
- **Automatic correlation ID propagation** (`X-Correlation-Id` by default) and `Idempotency-Key` header support.
- **Runtime response parsing/validation hook** (`parse`) compatible with Zod or custom validators, executed outside transport error handling.
- **Typed error hierarchy** (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`).
- **Process-wide singleton facade (`http`)** for application bootstrap in `main.ts`/`root.ts` and clean reuse across modules and framework adapters.

Use `createHttpClient(...)` / `new HttpClient(...)` for isolated service clients (e.g., separate microservices or third-party APIs), `client.extend(...)` to derive scoped clients that inherit configuration, interceptors, and the circuit breaker, and `configureHttpClient(...)` + `http` when you want a single lazily-resolved global client.

---

## Execution Pipeline & Behavior Notes

For each attempt inside `requestWithMeta<T>(req)`:

1. **URL construction**: Absolute `http://` or `https://` paths bypass `baseUrl`. Otherwise trailing slashes on `baseUrl` are stripped and relative paths are joined with a single `/`. Query entries with `null` or `undefined` are skipped; array values are appended with `URLSearchParams.append`.
2. **Header precedence** (case-insensitive merging):
   1. `Accept: application/json` (only when `responseType` is `"json"`).
   2. `options.defaultHeaders` (entries whose value is not `undefined`).
   3. `correlationIdHeader` (default `"X-Correlation-Id"`) — applied *after* `defaultHeaders` so it always overrides defaults.
   4. `Idempotency-Key` (when `req.idempotencyKey` is provided).
   5. `req.headers` (an `undefined` value removes the header case-insensitively).
   6. Mutations made by `onRequest` interceptors on `ctx.headers`.
   7. `Content-Type: application/json` when a plain object body is serialized on non-`GET`/`HEAD` requests and no `content-type` header is already set.
3. **Body serialization & replayability**: On non-`GET`/`HEAD` requests, plain objects are serialized via `JSON.stringify`. `ArrayBuffer`, typed array views (`ArrayBuffer.isView`), `URLSearchParams`, `FormData`, `Blob`, and `ReadableStream` are passed through untouched. `ReadableStream` bodies are marked non-replayable, disabling automatic and interceptor-initiated retries.
4. **Circuit breaker gate**: If configured, `circuitBreaker.beforeRequest(ctx.url, ctx.method)` runs before allocating timeout signals. A rejected request throws `CircuitBreakerOpenError` (or passes it through `onError` interceptors, which may supply a `fallbackResponse` or `replaceError`, with retries disallowed).
5. **Combined timeout & abort signal**: `AbortSignal.timeout(timeoutMs)` is created per attempt and combined with `req.signal` via `AbortSignal.any([userSignal, timeoutSignal])` when provided.
6. **Transport & HTTP error handling**:
   - User-aborted requests throw `HttpAbortError` and call `releaseProbe(...)` (never retried).
   - Timeout errors throw `HttpTimeoutError` and record a circuit failure.
   - Other fetch rejections throw `HttpNetworkError` and record a circuit failure.
   - Non-2xx responses record a circuit failure; if retryable, the response body is canceled (`rawResponse.body?.cancel().catch(() => {})`), the client sleeps for `Retry-After` (capped at `maxDelayMs`) or exponential backoff, and retries.
   - `onError` interceptors may return `{ fallbackResponse }`, `{ replaceError }`, or `{ retry: true }`. Error-interceptor retries are capped at **1 retry per request** and skipped for non-replayable bodies.
7. **Response parsing**:
   - `responseType: "raw"` returns the raw `Response` object immediately (including for `HEAD`, `204`, `205`, `304`).
   - `HEAD`, `204`, `205`, and `304` return `undefined` for all other response types.
   - `"arrayBuffer"` returns `response.arrayBuffer()`; `"blob"` returns `response.blob()`; `"text"` returns `response.text()`.
   - `"json"` (default) reads text; empty text returns `undefined`; valid JSON is parsed, otherwise the raw text string is returned.
8. **Post-transport hooks**: `req.parse(parsedBody)` and `onResponse` interceptors run *outside* transport error handling so validation/transformation errors are never misclassified as `HttpNetworkError`, double-recorded in the circuit breaker, or retried.
9. **Timing**: `durationMs` is calculated with `Temporal.Now.instant().epochMilliseconds - overallStart.epochMilliseconds`, and `attempts` is the 1-based attempt count.

---

## API Reference

### Exported Symbols (`@co-company/http/client`)

| Symbol | Kind | Signature / Type | Description |
| --- | --- | --- | --- |
| `HttpClient` | Class | `new HttpClient(options?: HttpClientOptions)` | Core Fetch-based HTTP client with retries, circuit breaker, interceptors, and correlation IDs. |
| `createHttpClient` | Function | `(options?: HttpClientOptions) => HttpClient` | Factory helper returning `new HttpClient(options)`. |
| `configureHttpClient` | Function | `(config: HttpClientOptions \| HttpClient) => HttpClient` | Configures or replaces the process-wide global `HttpClient` instance. Returns the active instance. |
| `getHttpClient` | Function | `() => HttpClient` | Returns the global `HttpClient` instance (lazily initializes a default instance if unconfigured). |
| `isHttpClientConfigured` | Function | `() => boolean` | Returns `true` after `configureHttpClient(...)` has been called and before `resetHttpClient()`. |
| `resetHttpClient` | Function | `() => void` | Clears the global `HttpClient` instance and resets the configured flag (useful for unit tests). |
| `http` | Const | `GlobalHttpClient` | Stable global singleton facade whose methods dynamically delegate to `getHttpClient()`. |
| `GlobalHttpClient` | Interface | See [GlobalHttpClient Interface](#globalhttpclient-interface) | Public method contract mirrored by `http` and `HttpClient`. |

### `HttpClient` Constructor Defaults

| Option (`HttpClientOptions`) | Type | Default | Notes |
| --- | --- | --- | --- |
| `baseUrl` | `string \| undefined` | `undefined` | Prepended to relative paths; trailing slashes are stripped. |
| `timeoutMs` | `number \| undefined` | `10_000` | Normalized to a finite number `>= 1`; non-finite values fall back to `10_000`. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Merged case-insensitively into every request. Overridden by `correlationIdHeader` and `req.headers`. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Default policy (`maxRetries: 2`, `baseDelayMs: 200`, `maxDelayMs: 5000`, `jitter: true`) | Pass `false` to disable retries. See `@co-company/http/retry`. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `null` | Instances are reused; options objects instantiate a new `CircuitBreaker` inheriting `options.logger` unless overridden. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Header name used to propagate the request correlation ID. |
| `generateCorrelationId` | `(() => string) \| undefined` | Built-in generator | Uses `crypto.randomUUID()`, falling back to `crypto.getRandomValues()` UUID v4, then a `Temporal.Now.instant().epochNanoseconds` string. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `[]` | Copied into an internal mutable array executed in registration order. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Automatically appends `createLoggingInterceptor(options.logger)` as an internal auto-logging interceptor. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Custom Fetch implementation (e.g., for testing or custom runtimes). |

### `HttpClient` Methods

| Method | Signature | Returns | Description & Thrown Errors |
| --- | --- | --- | --- |
| `getCircuitBreaker` | `()` | `CircuitBreaker \| null` | Returns the active `CircuitBreaker` instance if configured on this client, otherwise `null`. |
| `use` | `(interceptor: HttpInterceptor)` | `HttpInterceptorDisposer` | Appends an interceptor and returns an `eject()` disposer function that removes it. |
| `useRequest` | `(onRequest: (context: HttpRequestContext) => void \| Promise<void>, options?: CustomInterceptorOptions)` | `HttpInterceptorDisposer` | Shorthand for registering a request-only interceptor via `createRequestInterceptor`. `options` accepts `{ name?: string; match?: HttpInterceptorMatcher }`. |
| `useResponse` | `(onResponse: <T>(response: HttpResponse<T>, context: HttpRequestContext) => void \| HttpResponse<T> \| Promise<void \| HttpResponse<T>>, options?: CustomInterceptorOptions)` | `HttpInterceptorDisposer` | Shorthand for registering a response-only interceptor via `createResponseInterceptor`. |
| `useError` | `(onError: (error: unknown, context: HttpRequestContext) => void \| HttpErrorInterceptorResult \| Promise<void \| HttpErrorInterceptorResult>, options?: CustomInterceptorOptions)` | `HttpInterceptorDisposer` | Shorthand for registering an error-only interceptor via `createErrorInterceptor`. |
| `removeInterceptor` | `(target: HttpInterceptor \| string)` | `boolean` | Removes the first matching interceptor by reference or by `name`. Returns `true` if removed. |
| `getInterceptors` | `()` | `readonly HttpInterceptor[]` | Returns a shallow read-only snapshot array of active interceptors. |
| `extend` | `(overrides: HttpClientOptions)` | `HttpClient` | Creates a derived client inheriting options, circuit breaker (unless `overrides.circuitBreaker !== undefined`), case-insensitively merged `defaultHeaders`, and active interceptors. Strips the parent's auto-logging interceptor so changing or clearing `logger` does not duplicate logs. |
| `requestWithMeta` | `<T = unknown>(req: HttpRequestOptions<T>)` | `Promise<HttpResponse<T>>` | Executes a request and returns the full response envelope (`status`, `statusText`, `ok`, `url`, `headers`, `data`, `correlationId`, `durationMs`, `attempts`). May throw `HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`, errors from `req.parse`, or errors from interceptors (`replaceError`). |
| `request` | `<T = unknown>(req: HttpRequestOptions<T>)` | `Promise<T>` | Calls `requestWithMeta<T>(req)` and resolves directly to `res.data`. Throws the same errors as `requestWithMeta`. |
| `get` | `<T = unknown>(path: string, options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">)` | `Promise<T>` | Sends a `GET` request and returns parsed `data`. |
| `post` | `<T = unknown>(path: string, body?: unknown, options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">)` | `Promise<T>` | Sends a `POST` request with optional `body` and returns parsed `data`. |
| `put` | `<T = unknown>(path: string, body?: unknown, options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">)` | `Promise<T>` | Sends a `PUT` request with optional `body` and returns parsed `data`. |
| `patch` | `<T = unknown>(path: string, body?: unknown, options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">)` | `Promise<T>` | Sends a `PATCH` request with optional `body` and returns parsed `data`. |
| `delete` | `<T = unknown>(path: string, options?: Omit<HttpRequestOptions<T>, "method" \| "path">)` | `Promise<T>` | Sends a `DELETE` request (may include `body` in `options`) and returns parsed `data`. |
| `head` | `(path: string, options?: Omit<HttpRequestOptions<void>, "method" \| "path" \| "body" \| "responseType">)` | `Promise<HttpResponse<void>>` | Sends a `HEAD` request with `responseType: "text"` and returns the full `HttpResponse<void>` metadata envelope (`data` is `undefined`). |

### `GlobalHttpClient` Interface

`GlobalHttpClient` mirrors every public method of `HttpClient`: `getCircuitBreaker`, `use`, `useRequest`, `useResponse`, `useError`, `removeInterceptor`, `getInterceptors`, `extend`, `requestWithMeta`, `request`, `get`, `post`, `put`, `patch`, `delete`, and `head`.

Because `http` delegates each call to `getHttpClient()`, importing `http` at module top level is safe even before `configureHttpClient(...)` runs during application startup.

> **Important:** Independent clients created with `createHttpClient(...)` or `new HttpClient(...)` do **not** inherit the global configuration unless derived with `http.extend(...)`.

### Internal / Adapter Helpers (`src/client/default.ts`, `src/client/headers.ts`)

The following helpers exist in the source files listed for this module and are used internally by `HttpClient` and framework adapters. They are **not** re-exported from `@co-company/http/client`:

| Source File | Helper | Signature | Purpose |
| --- | --- | --- | --- |
| `src/client/default.ts` | `extractHttpClientOptions` | `(options: HttpClientOptions) => { readonly overrides: HttpClientOptions; readonly hasOverrides: boolean }` | Extracts defined `HttpClientOptions` keys from an adapter options object. |
| `src/client/default.ts` | `resolveAdapterHttpClient` | `(options?: HttpClientOptions & { readonly client?: HttpClient \| undefined }) => HttpClient` | Returns `options.client` if given; otherwise extends/reuses the configured global client or creates a fresh one. |
| `src/client/headers.ts` | `findHeaderKey` | `(headers: Readonly<Record<string, string>>, name: string) => string \| undefined` | Finds the existing key matching `name` case-insensitively. |
| `src/client/headers.ts` | `hasHeader` | `(headers: Readonly<Record<string, string>>, name: string) => boolean` | Checks whether a header exists case-insensitively. |
| `src/client/headers.ts` | `getHeader` | `(headers: Readonly<Record<string, string>>, name: string) => string \| undefined` | Reads a header value case-insensitively. |
| `src/client/headers.ts` | `deleteHeader` | `(headers: Record<string, string>, name: string) => boolean` | Deletes all keys matching `name` case-insensitively; returns `true` if any were removed. |
| `src/client/headers.ts` | `setHeader` | `(headers: Record<string, string>, name: string, value: string) => void` | Removes any differently-cased duplicates and sets `headers[name] = value`. |
| `src/client/headers.ts` | `setHeaderIfAbsent` | `(headers: Record<string, string>, name: string, value: string) => void` | Sets `headers[name] = value` only if no case-insensitive match exists. |
| `src/client/headers.ts` | `mergeHeadersCaseInsensitive` | `(base?: Readonly<Record<string, string>>, overrides?: Readonly<Record<string, string \| undefined>>) => Record<string, string>` | Merges `base` and `overrides` case-insensitively; `undefined` override values delete the header. |

### Root Barrel Re-exports (`@co-company/http`)

`src/index.ts` re-exports all public symbols from:

- `./types/index.js` (`@co-company/http/types`)
- `./errors/index.js` (`@co-company/http/errors`)
- `./retry/index.js` (`@co-company/http/retry`)
- `./circuit-breaker/index.js` (`@co-company/http/circuit-breaker`)
- `./interceptors/index.js` (`@co-company/http/interceptors`)
- `./oauth2/index.js` (`@co-company/http/oauth2`)
- `./client/index.js` (`@co-company/http/client`)

---

## Examples

### 1. Quick Start — Scoped Client & CRUD Calls

```ts
import { createHttpClient } from "@co-company/http/client";

interface Invoice {
    readonly id: string;
    readonly totalCents: number;
    readonly status: "draft" | "issued" | "paid";
}

const billingClient = createHttpClient({
    baseUrl: "https://api.example.com/v1",
    timeoutMs: 8_000,
    defaultHeaders: {
        "X-Client-Name": "billing-web",
    },
});

// GET with typed array query parameters
const invoices = await billingClient.get<Invoice[]>("/invoices", {
    query: { status: ["issued", "paid"], limit: 25, cursor: undefined },
});

// POST with Idempotency-Key so retries are safe for non-idempotent mutations
const created = await billingClient.post<Invoice>(
    "/invoices",
    { totalCents: 14_900, issuedAt: Temporal.Now.instant().toString() },
    { idempotencyKey: "inv-2026-12-31-0001" },
);

// HEAD returns HttpResponse<void> with headers & timing metadata
const probe = await billingClient.head(`/invoices/${created.id}`);
console.log(probe.status, probe.correlationId, probe.durationMs, invoices.length);
```

### 2. Global Bootstrap & Cross-File Singleton Usage

```ts
// main.ts (application startup)
import { configureHttpClient } from "@co-company/http/client";

configureHttpClient({
    baseUrl: "https://api.example.com",
    timeoutMs: 10_000,
    retry: { maxRetries: 3, baseDelayMs: 150, maxDelayMs: 3_000 },
    circuitBreaker: { failureThreshold: 5, cooldownMs: 15_000 },
    logger: console,
});
```

```ts
// orders.service.ts (safe to import before configureHttpClient runs)
import { http } from "@co-company/http/client";

// Derived client inherits baseUrl, circuitBreaker, interceptors, and defaultHeaders
const ordersClient = http.extend({
    baseUrl: "https://api.example.com/orders",
    defaultHeaders: { "X-Domain": "orders" },
    // Explicitly remove inherited logger on this scoped client
    logger: undefined,
});

export async function fetchOrderMeta(orderId: string) {
    return ordersClient.requestWithMeta<{ id: string; state: string }>({
        method: "GET",
        path: `/${orderId}`,
        parse: (raw) => {
            if (typeof raw !== "object" || raw === null || !("id" in raw)) {
                throw new Error("Invalid order payload");
            }
            return raw as { id: string; state: string };
        },
    });
}
```

### 3. Dynamic Interceptors, Matching & Disposers

```ts
import { createHttpClient } from "@co-company/http/client";
import { isHttpError } from "@co-company/http/errors";

const api = createHttpClient({ baseUrl: "https://api.example.com" });

// Add a request timestamp header only on write operations
const ejectTiming = api.useRequest(
    (ctx) => {
        ctx.headers["X-Request-Start"] = Temporal.Now.instant().toString();
        ctx.meta["traceTag"] = "checkout";
    },
    { name: "request-timestamp", match: { methods: ["POST", "PUT", "PATCH"] } },
);

// Convert 404 responses on /catalog/ into an empty fallback envelope
const ejectFallback = api.useError(
    (error, ctx) => {
        if (isHttpError(error) && error.status === 404) {
            return {
                fallbackResponse: {
                    status: 200,
                    statusText: "Fallback",
                    ok: true,
                    url: ctx.url,
                    headers: new Headers(),
                    data: [],
                    correlationId: ctx.correlationId,
                    durationMs:
                        Temporal.Now.instant().epochMilliseconds -
                        ctx.startedAt.epochMilliseconds,
                    attempts: ctx.attempt + 1,
                },
            };
        }
        return undefined;
    },
    { name: "catalog-404-fallback", match: "/catalog/" },
);

const items = await api.get<string[]>("/catalog/seasonal");
console.log(items);

// Clean up interceptors by disposer or by name
ejectTiming();
ejectFallback();
api.removeInterceptor("catalog-404-fallback");
```

### 4. Error Handling, Cancellation & Custom `fetchImpl`

```ts
import { createHttpClient } from "@co-company/http/client";
import {
    isCircuitBreakerOpenError,
    isHttpAbortError,
    isHttpError,
    isHttpNetworkError,
    isHttpTimeoutError,
} from "@co-company/http/errors";

const controller = new AbortController();
const client = createHttpClient({
    baseUrl: "https://payments.example.com",
    timeoutMs: 5_000,
    circuitBreaker: { failureThreshold: 3, cooldownMs: 10_000 },
    fetchImpl: async (input, init) => {
        return globalThis.fetch(input, init);
    },
});

try {
    const receipt = await client.post<{ id: string }>(
        "/charges",
        { amountCents: 2_500 },
        {
            signal: controller.signal,
            idempotencyKey: "chg-98123",
            headers: { "X-Client-Name": undefined }, // remove an inherited default header
        },
    );
    console.log("Charged:", receipt.id);
} catch (error) {
    if (isCircuitBreakerOpenError(error)) {
        console.warn(`Circuit ${error.circuitKey} open; retry in ${error.retryAfterMs}ms`);
    } else if (isHttpTimeoutError(error)) {
        console.error(`Timed out after ${error.timeoutMs}ms (${error.correlationId})`);
    } else if (isHttpAbortError(error)) {
        console.info("Request was canceled by caller");
    } else if (isHttpError(error)) {
        console.error(`HTTP ${error.status}: ${JSON.stringify(error.responseBody)}`);
    } else if (isHttpNetworkError(error)) {
        console.error("Transport failure:", error.message);
    } else {
        throw error;
    }
}
```
