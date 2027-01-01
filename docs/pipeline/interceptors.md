> **Language:** **English** | [Español](./interceptors.es.md) · [Package README](../../README.md)

# Interceptors (`@co-company/http/interceptors`)

```ts
import {
    matchesInterceptor,
    createInterceptor,
    createRequestInterceptor,
    createResponseInterceptor,
    createErrorInterceptor,
    composeInterceptors,
    createBearerAuthInterceptor,
    createApiKeyInterceptor,
    createDefaultHeadersInterceptor,
    createLoggingInterceptor,
    type CustomInterceptorOptions,
    type LoggingInterceptorOptions,
} from "@co-company/http/interceptors";
```

## Overview & When to Use

The `@co-company/http/interceptors` subpath provides composable, zero-dependency, Fetch-compatible request/response/error middleware for `HttpClient`. It covers two primary needs:

- **Built-in cross-cutting concerns**: Bearer token injection (`createBearerAuthInterceptor`), API key headers (`createApiKeyInterceptor`), non-overwriting default headers (`createDefaultHeadersInterceptor`), and structured logging with automatic secret redaction (`createLoggingInterceptor`).
- **Custom and composed pipelines**: typed factory helpers (`createInterceptor`, `createRequestInterceptor`, `createResponseInterceptor`, `createErrorInterceptor`), route/method/host matching (`matchesInterceptor`), and deterministic ordered composition (`composeInterceptors`).

Use this subpath whenever you want reusable, testable HTTP middleware that can be passed to `createHttpClient({ interceptors: [...] })`, registered dynamically with `client.use(...)`, or shared across framework adapters without pulling in framework-specific packages.

> **Note:** Core structural types referenced in interceptor signatures (`HttpInterceptor`, `HttpInterceptorMatcher`, `HttpRequestContext`, `HttpResponse`, `HttpErrorInterceptorResult`, `HttpLogger`, `HttpMethod`) are defined in `@co-company/http/types` and re-exported from the root `@co-company/http` entry point.

## Execution Lifecycle in `HttpClient`

Understanding when `HttpClient` invokes each hook prevents subtle bugs with retries and error mapping:

| Hook | When it executes | Key guarantees |
| --- | --- | --- |
| `onRequest(context)` | Before every attempt (initial request and retries) | Can mutate `context.url`, `context.method`, `context.headers`, `context.body`, and `context.meta`. `context.startedAt` is a `Temporal.Instant`. |
| `onResponse(response, context)` | After response body parsing and `req.parse`, only on 2xx responses | Runs **outside** transport error handling, so exceptions thrown here are not retried or misclassified as `HttpNetworkError`. Returning a new `HttpResponse<T>` replaces it; returning `undefined` leaves it unchanged. |
| `onError(error, context)` | On transport, timeout, abort, circuit-breaker-open, non-2xx `HttpError`, or body-read errors | Returning `{ fallbackResponse }` recovers immediately. Returning `{ replaceError }` substitutes the error passed to downstream interceptors and eventually thrown. Returning `{ retry: true }` asks `HttpClient` to retry once (capped at **1** interceptor-triggered retry per request, skipped for non-replayable `ReadableStream` bodies and unretryable phases such as backoff aborts, circuit-open rejections, or body-read failures). |

## API Reference

### Interfaces

#### `CustomInterceptorOptions`

Optional metadata passed to `createRequestInterceptor`, `createResponseInterceptor`, and `createErrorInterceptor`.

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string \| undefined` | `undefined` | Optional interceptor identifier (used by `client.removeInterceptor(name)`). |
| `match` | `HttpInterceptorMatcher \| undefined` | `undefined` | Optional filter restricting which requests invoke the interceptor. |

#### `LoggingInterceptorOptions`

Configuration options for `createLoggingInterceptor`.

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `logHeaders` | `boolean \| undefined` | `false` | When `true`, includes redacted `ctx.headers` in the `debug` log metadata for started requests. |
| `redactedHeaders` | `readonly string[] \| undefined` | `undefined` | Additional header names (case-insensitive) to redact as `"[REDACTED]"` alongside the built-in defaults. |

### Functions

#### Summary Table

| Function | Signature | Returns | Default `name` |
| --- | --- | --- | --- |
| `matchesInterceptor` | `(interceptor: HttpInterceptor, ctx: HttpRequestContext)` | `boolean` | — |
| `createInterceptor` | `(definition: HttpInterceptor)` | `HttpInterceptor` | `definition.name` |
| `createRequestInterceptor` | `(onRequest, options?: CustomInterceptorOptions)` | `HttpInterceptor` | `options.name` |
| `createResponseInterceptor` | `(onResponse, options?: CustomInterceptorOptions)` | `HttpInterceptor` | `options.name` |
| `createErrorInterceptor` | `(onError, options?: CustomInterceptorOptions)` | `HttpInterceptor` | `options.name` |
| `composeInterceptors` | `(name: string, interceptors: readonly HttpInterceptor[], options?: { readonly match?: HttpInterceptorMatcher \| undefined })` | `HttpInterceptor` | `name` |
| `createBearerAuthInterceptor` | `(getToken: () => string \| Promise<string>, options?: { readonly headerName?: string; readonly scheme?: string })` | `HttpInterceptor` | `"bearer-auth"` |
| `createApiKeyInterceptor` | `(apiKey: string \| (() => string \| Promise<string>), headerName?: string)` | `HttpInterceptor` | `"api-key"` |
| `createDefaultHeadersInterceptor` | `(headers: Readonly<Record<string, string>>)` | `HttpInterceptor` | `"default-headers"` |
| `createLoggingInterceptor` | `(logger: HttpLogger, options?: LoggingInterceptorOptions)` | `HttpInterceptor` | `"logging"` |

#### `matchesInterceptor(interceptor, ctx)`

Evaluates whether an `HttpInterceptor` should execute for the given `HttpRequestContext`.

| Parameter | Type | Description |
| --- | --- | --- |
| `interceptor` | `HttpInterceptor` | Interceptor whose optional `match` rule is evaluated. |
| `ctx` | `HttpRequestContext` | Current request context containing `url`, `method`, and headers. |

**Matching rules:**

1. If `interceptor.match` is omitted or falsy, returns `true`.
2. If `match` is a `function`, returns `matcher(ctx)`.
3. If `match` is a `string`, returns `ctx.url.includes(matcher)`.
4. If `match` is a `RegExp`, tests against `ctx.url` using a safe regex helper that preserves `lastIndex` for `/g` and `/y` patterns (resets to `0` for the test and restores the caller's original value in `finally`).
5. If `match` is a structured rule object (`{ methods?, url?, host? }`), all specified fields must pass:
   - `methods`: checked only when defined and `methods.length > 0`; requires `methods.includes(ctx.method)`.
   - `url`: substring match (`ctx.url.includes`) for `string`, or safe `RegExp` test against `ctx.url`.
   - `host`: extracts `new URL(ctx.url).host` (falls back to `""` if `ctx.url` is not a valid absolute URL); for `string`, matches exact host (`host === matcher.host`) or any subdomain (`host.endsWith("." + matcher.host)`); for `RegExp`, runs a safe `RegExp` test against `host`.

**Returns:** `boolean`.

#### `createInterceptor(definition)`

Creates a shallow copy (`{ ...definition }`) of a typed `HttpInterceptor` definition with optional `name`, `match`, `onRequest`, `onResponse`, and `onError` hooks.

| Parameter | Type | Description |
| --- | --- | --- |
| `definition` | `HttpInterceptor` | Full or partial interceptor object. |

**Returns:** `HttpInterceptor`.

#### `createRequestInterceptor(onRequest, options?)`

Creates a request-only `HttpInterceptor`.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `onRequest` | `(context: HttpRequestContext) => void \| Promise<void>` | Required | Hook executed before each request attempt. |
| `options` | `CustomInterceptorOptions` | `{}` | Optional `name` and `match` filter. |

**Returns:** `HttpInterceptor` (only includes `name`/`match` properties when defined).

#### `createResponseInterceptor(onResponse, options?)`

Creates a response-only `HttpInterceptor` capable of inspecting or transforming responses.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `onResponse` | `<T>(response: HttpResponse<T>, context: HttpRequestContext) => void \| HttpResponse<T> \| Promise<void \| HttpResponse<T>>` | Required | Hook invoked on successful responses after body parsing and `req.parse`. |
| `options` | `CustomInterceptorOptions` | `{}` | Optional `name` and `match` filter. |

**Returns:** `HttpInterceptor`.

#### `createErrorInterceptor(onError, options?)`

Creates an error-only `HttpInterceptor` capable of retrying, replacing errors, or returning a fallback response.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `onError` | `(error: unknown, context: HttpRequestContext) => void \| HttpErrorInterceptorResult \| Promise<void \| HttpErrorInterceptorResult>` | Required | Hook invoked when a request fails. |
| `options` | `CustomInterceptorOptions` | `{}` | Optional `name` and `match` filter. |

**Returns:** `HttpInterceptor`.

#### `composeInterceptors(name, interceptors, options?)`

Composes multiple interceptors into a single reusable `HttpInterceptor` executing in array order. Takes a shallow snapshot (`[...interceptors]`) at composition time, so mutating the source array afterward does not affect the composed interceptor.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | Required | Name assigned to the composed interceptor. |
| `interceptors` | `readonly HttpInterceptor[]` | Required | Ordered interceptors to run. |
| `options` | `{ readonly match?: HttpInterceptorMatcher \| undefined }` | `{}` | Optional outer `match` filter gating the entire composed pipeline. |

**Composition semantics:**

- **`onRequest(ctx)`**: awaits each inner `item.onRequest(ctx)` in order when `matchesInterceptor(item, ctx)` is `true`.
- **`onResponse(res, ctx)`**: awaits each matching inner `item.onResponse(current, ctx)` in order; replaces `current` only when the returned value is not `undefined`.
- **`onError(err, ctx)`**: awaits each matching inner `item.onError(activeError, ctx)` in order:
  - If `decision.fallbackResponse !== undefined`, **short-circuits immediately** and returns `decision`.
  - If `decision.replaceError !== undefined`, updates `activeError` for subsequent interceptors.
  - If `decision.retry` is truthy, OR-merges `retry: true` into the combined result.
  - Returns `{ retry?, replaceError? }` if either occurred, or `undefined` otherwise.

**Returns:** `HttpInterceptor`.

#### `createBearerAuthInterceptor(getToken, options?)`

Injects a token into an HTTP header (default: `Authorization: Bearer <token>`) on every matching request. Trims the resolved token and **skips** setting the header when the trimmed token is empty. Uses case-insensitive header replacement (`setHeader`).

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `getToken` | `() => string \| Promise<string>` | Required | Sync or async function returning the raw access token. |
| `options.headerName` | `string` | `"Authorization"` | Target request header name. |
| `options.scheme` | `string` | `"Bearer"` | Authentication scheme prepended before the token (`"${scheme} ${token}"`). |

**Returns:** `HttpInterceptor` with `name: "bearer-auth"`.

#### `createApiKeyInterceptor(apiKey, headerName?)`

Injects an API key header on every request. Accepts a static string or a sync/async provider function. Trims the resolved value and **skips** setting the header when blank. Uses case-insensitive header replacement (`setHeader`).

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `apiKey` | `string \| (() => string \| Promise<string>)` | Required | Static key or sync/async factory returning the API key. |
| `headerName` | `string` | `"X-API-Key"` | Target request header name. |

**Returns:** `HttpInterceptor` with `name: "api-key"`.

#### `createDefaultHeadersInterceptor(headers)`

Injects static default headers into `ctx.headers` only when a header with the same name (case-insensitive) is **not already present** (`setHeaderIfAbsent`).

| Parameter | Type | Description |
| --- | --- | --- |
| `headers` | `Readonly<Record<string, string>>` | Key/value header map to apply when absent. |

**Returns:** `HttpInterceptor` with `name: "default-headers"`.

#### `createLoggingInterceptor(logger, options?)`

Creates a structured request/response/error logging interceptor compatible with `@co-company/logger`, Pino, Winston, or custom `HttpLogger` implementations.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `logger` | `HttpLogger` | Required | Logger providing optional `debug`, `info`, `warn`, and `error` methods. |
| `options` | `LoggingInterceptorOptions` | `{}` | Controls header logging and extra redacted header names. |

**Default redacted headers (case-insensitive, replaced with `"[REDACTED]"`):**

`authorization`, `proxy-authorization`, `cookie`, `set-cookie`, `x-api-key`

**Emitted log calls:**

| Hook | Level & Message | Metadata fields |
| --- | --- | --- |
| `onRequest` | `logger.debug?.("HTTP request started", meta)` | `method`, `url`, `correlationId`, `attempt`, and `headers` (only when `options.logHeaders` is `true`, redacted) |
| `onResponse` | `logger.info?.("HTTP request completed", meta)` | `method`, `url`, `status`, `durationMs`, `attempts`, `correlationId` |
| `onError` | `logger.warn?.("HTTP request failed", meta)` | `method`, `url`, `correlationId`, `attempt`, `error` (`error instanceof Error ? error.message : String(error)`) |

**Returns:** `HttpInterceptor` with `name: "logging"`.

### Referenced Types (from `@co-company/http/types`)

| Type | Key Fields |
| --- | --- |
| `HttpInterceptor` | `name?`, `match?`, `onRequest?`, `onResponse?`, `onError?` |
| `HttpInterceptorMatcher` | `string \| RegExp \| { methods?: readonly HttpMethod[]; url?: string \| RegExp; host?: string \| RegExp } \| ((context: HttpRequestContext) => boolean)` |
| `HttpRequestContext` | `url`, `method`, `headers`, `body?`, `correlationId`, `idempotencyKey?`, `timeoutMs`, `attempt`, `startedAt: Temporal.Instant`, `meta` |
| `HttpResponse<T>` | `status`, `statusText`, `ok`, `url`, `headers`, `data: T`, `correlationId`, `durationMs`, `attempts` |
| `HttpErrorInterceptorResult<T>` | `retry?: boolean`, `replaceError?: unknown`, `fallbackResponse?: HttpResponse<T>` |
| `HttpLogger` | `debug?(message, meta?)`, `info?(message, meta?)`, `warn?(message, meta?)`, `error?(message, meta?)` |

## Examples

### Quick Start: Auth, Default Headers, and Redacted Logging

```ts
import { createHttpClient } from "@co-company/http";
import {
    createBearerAuthInterceptor,
    createDefaultHeadersInterceptor,
    createLoggingInterceptor,
} from "@co-company/http/interceptors";

const client = createHttpClient({
    baseUrl: "https://api.example.org",
    interceptors: [
        createDefaultHeadersInterceptor({
            "X-Client-App": "billing-web",
            "Accept-Language": "en-US",
        }),
        createBearerAuthInterceptor(async () => sessionStore.getAccessToken()),
        createLoggingInterceptor(console, {
            logHeaders: true,
            redactedHeaders: ["x-tenant-secret"],
        }),
    ],
});

const invoice = await client.get<{ id: string; totalCents: number }>("/v1/invoices/inv_42");
console.log(invoice.id, invoice.totalCents);
```

### Variant 1: Scoped Interceptors with `match` Rules and `Temporal` Timing

```ts
import { createHttpClient } from "@co-company/http";
import {
    createApiKeyInterceptor,
    createRequestInterceptor,
    createResponseInterceptor,
    matchesInterceptor,
} from "@co-company/http/interceptors";

const partnerKey = {
    ...createApiKeyInterceptor(() => process.env.PARTNER_API_KEY ?? "", "X-Partner-Key"),
    match: {
        host: "partner.example.net", // Matches partner.example.net and *.partner.example.net
        methods: ["POST", "PUT", "PATCH"],
    },
};

const stampRequestTime = createRequestInterceptor(
    (ctx) => {
        ctx.meta.customStartedAt = Temporal.Now.instant();
        ctx.headers["X-Request-Timestamp"] = ctx.startedAt.toString();
    },
    { name: "request-timestamp", match: "/v2/" },
);

const logSlowResponses = createResponseInterceptor(
    (res, ctx) => {
        const started = ctx.meta.customStartedAt as Temporal.Instant | undefined;
        if (started) {
            const elapsedMs = started.until(Temporal.Now.instant()).total("milliseconds");
            if (elapsedMs > 500) {
                console.warn(`Slow call (${elapsedMs.toFixed(1)}ms): ${ctx.method} ${ctx.url} [${res.status}]`);
            }
        }
    },
    { name: "slow-response-monitor" },
);

const client = createHttpClient({
    interceptors: [partnerKey, stampRequestTime, logSlowResponses],
});

// Optional: unit-test whether a matcher triggers for a synthetic request context
const shouldAttachKey = matchesInterceptor(partnerKey, {
    url: "https://sandbox.partner.example.net/orders",
    method: "POST",
    headers: {},
    correlationId: "corr-101",
    timeoutMs: 5000,
    attempt: 0,
    startedAt: Temporal.Now.instant(),
    meta: {},
});
console.log("Partner key attached:", shouldAttachKey); // true
```

### Variant 2: Error Transformation and Fallback Recovery

```ts
import { isHttpError } from "@co-company/http/errors";
import { createErrorInterceptor, createInterceptor } from "@co-company/http/interceptors";

class BillingServiceError extends Error {
    constructor(
        public readonly status: number,
        public readonly correlationId: string,
        message: string,
    ) {
        super(message);
        this.name = "BillingServiceError";
    }
}

const mapDomainErrors = createErrorInterceptor(
    (error, ctx) => {
        if (isHttpError(error) && error.status === 422) {
            return {
                replaceError: new BillingServiceError(
                    error.status,
                    ctx.correlationId,
                    `Validation failed for ${ctx.method} ${ctx.url}`,
                ),
            };
        }
        return undefined;
    },
    { name: "billing-error-mapper", match: "/billing/" },
);

const cachedFeatureFlagsFallback = createInterceptor({
    name: "feature-flags-fallback",
    match: { methods: ["GET"], url: /\/feature-flags$/ },
    onError(_error, ctx) {
        return {
            fallbackResponse: {
                status: 200,
                statusText: "OK (Fallback)",
                ok: true,
                url: ctx.url,
                headers: new Headers({ "X-Fallback": "true" }),
                data: { darkMode: true, checkoutV2: false },
                correlationId: ctx.correlationId,
                durationMs: 0,
                attempts: ctx.attempt + 1,
            },
        };
    },
});
```

### Variant 3: Composing a Reusable Cross-File Pipeline

```ts
// shared/http-pipeline.ts
import {
    composeInterceptors,
    createBearerAuthInterceptor,
    createDefaultHeadersInterceptor,
    createErrorInterceptor,
    createLoggingInterceptor,
} from "@co-company/http/interceptors";

export function createInternalApiPipeline(
    getAccessToken: () => Promise<string>,
    logger: { debug?(m: string, meta?: Record<string, unknown>): void; info?(m: string, meta?: Record<string, unknown>): void; warn?(m: string, meta?: Record<string, unknown>): void },
) {
    return composeInterceptors(
        "internal-api-pipeline",
        [
            createDefaultHeadersInterceptor({ "X-Service-Mesh": "co-platform" }),
            createBearerAuthInterceptor(getAccessToken),
            createLoggingInterceptor(logger),
            createErrorInterceptor((error, ctx) => {
                if (error instanceof Error && error.message.includes("ECONNRESET")) {
                    // Signal HttpClient to perform one interceptor-triggered retry
                    if (!ctx.meta.resetRetried) {
                        ctx.meta.resetRetried = true;
                        return { retry: true };
                    }
                }
                return undefined;
            }),
        ],
        { match: { host: "internal.company.local" } },
    );
}
```

```ts
// services/orders.ts
import { createHttpClient } from "@co-company/http";
import { createInternalApiPipeline } from "./shared/http-pipeline.js";

const pipeline = createInternalApiPipeline(
    async () => tokenVault.read("orders-svc"),
    console,
);

const ordersClient = createHttpClient({
    baseUrl: "https://orders.internal.company.local",
    interceptors: [pipeline],
});

// Remove the entire composed pipeline cleanly when needed
ordersClient.removeInterceptor("internal-api-pipeline");
```
