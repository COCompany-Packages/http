> **Language:** **English** | [Español](./types.es.md) · [Package README](../../README.md)

# Core Types (`@co-company/http/types`)

```ts
import type {
    HttpMethod,
    QueryParamPrimitive,
    QueryParamValue,
    QueryParams,
    HttpResponseType,
    HttpLogger,
    RetryPolicyOptions,
    HttpRequestContext,
    HttpResponse,
    HttpErrorInterceptorResult,
    HttpInterceptorMatcher,
    HttpInterceptorDisposer,
    HttpInterceptor,
    HttpClientOptions,
    HttpRequestOptions,
} from "@co-company/http/types";
```

## Overview & When to Use It

`@co-company/http/types` contains **zero runtime code** — only TypeScript type aliases and interfaces shared across the HTTP client, interceptors, retry policies, circuit breaker, OAuth2 helpers, and framework adapters.

Use this subpath when you want to type configuration objects, custom interceptors, logger adapters, response envelopes, or reusable service wrappers without importing runtime modules.

---

## API Reference

### Exported Type Aliases

| Symbol | Definition | Description |
| --- | --- | --- |
| `HttpMethod` | `"GET" \| "POST" \| "PUT" \| "PATCH" \| "DELETE" \| "HEAD" \| "OPTIONS"` | Supported HTTP verbs. |
| `QueryParamPrimitive` | `string \| number \| boolean` | Primitive values serialized into query string parameters. |
| `QueryParamValue` | `QueryParamPrimitive \| readonly QueryParamPrimitive[] \| null \| undefined` | Allowed query parameter value (`null`/`undefined` are omitted; arrays repeat the key). |
| `QueryParams` | `Readonly<Record<string, QueryParamValue>>` | Read-only map of query string parameters. |
| `HttpResponseType` | `"json" \| "text" \| "arrayBuffer" \| "blob" \| "raw"` | Controls how `HttpClient` reads and parses the Fetch `Response` body. |
| `HttpInterceptorMatcher` | `string \| RegExp \| { readonly methods?: readonly HttpMethod[] \| undefined; readonly url?: string \| RegExp \| undefined; readonly host?: string \| RegExp \| undefined } \| ((context: HttpRequestContext) => boolean)` | Filter restricting which requests trigger an interceptor. |
| `HttpInterceptorDisposer` | `() => void` | Cleanup function returned by `client.use(...)` (and shorthand helpers) to unregister an interceptor. |

### `HttpLogger`

Structural logger interface compatible with `@co-company/logger`, Pino, Winston, or `console`.

| Method | Signature | Required |
| --- | --- | --- |
| `debug` | `debug?(message: string, meta?: Record<string, unknown>): void` | No |
| `info` | `info?(message: string, meta?: Record<string, unknown>): void` | No |
| `warn` | `warn?(message: string, meta?: Record<string, unknown>): void` | No |
| `error` | `error?(message: string, meta?: Record<string, unknown>): void` | No |

### `RetryPolicyOptions`

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `maxRetries` | `number \| undefined` | `2` | Maximum retry attempts after the initial request. |
| `baseDelayMs` | `number \| undefined` | `200` | Initial exponential backoff delay in milliseconds. |
| `maxDelayMs` | `number \| undefined` | `5000` | Maximum backoff cap in milliseconds. |
| `jitter` | `boolean \| undefined` | `true` | Apply equal jitter (50%–100% of the backoff delay) to avoid thundering herds. |
| `retryableStatusCodes` | `readonly number[] \| undefined` | `[408, 425, 429, 500, 502, 503, 504]` | HTTP status codes eligible for automatic retry. |
| `respectRetryAfter` | `boolean \| undefined` | `true` | Honor HTTP `Retry-After` response headers when present. |
| `retryNonIdempotent` | `boolean \| undefined` | `false` | Allow retrying non-idempotent methods even without an `Idempotency-Key`. |
| `shouldRetry` | `((context: { readonly method: HttpMethod; readonly attempt: number; readonly maxRetries: number; readonly response?: Response \| undefined; readonly error?: unknown; readonly idempotencyKey?: string \| undefined }) => boolean) \| undefined` | `undefined` | Custom predicate overriding default idempotency and status-code retry decisions. |

### `HttpRequestContext`

Passed to interceptor hooks (`onRequest`, `onResponse`, `onError`) and predicate matchers.

| Property | Type | Mutability | Description |
| --- | --- | --- | --- |
| `url` | `string` | Mutable | Fully resolved request URL for the current attempt. |
| `method` | `HttpMethod` | Mutable | HTTP method for the current attempt. |
| `headers` | `Record<string, string>` | Mutable | Normalized headers map sent with the Fetch call. |
| `body` | `unknown` | Mutable (optional) | Raw request body prior to JSON serialization. |
| `correlationId` | `string` | Readonly | Correlation ID propagated via `correlationIdHeader`. |
| `idempotencyKey` | `string \| undefined` | Readonly | Optional `Idempotency-Key` supplied on the request. |
| `timeoutMs` | `number` | Readonly | Effective per-attempt timeout in milliseconds. |
| `attempt` | `number` | Readonly | Zero-based attempt index (`0` for the first attempt). |
| `startedAt` | `Temporal.Instant` | Readonly | TC39 `Temporal.Instant` timestamp recorded at the start of the current attempt. |
| `meta` | `Record<string, unknown>` | Mutable contents | Request-scoped metadata bag shared across attempts and interceptors. |

### `HttpResponse<T = unknown>`

Full response envelope returned by `requestWithMeta<T>()` and `head()`.

| Property | Type | Description |
| --- | --- | --- |
| `status` | `number` | HTTP status code. |
| `statusText` | `string` | HTTP status text from the Fetch `Response`. |
| `ok` | `boolean` | `true` for 2xx status codes. |
| `url` | `string` | Final response URL (`rawResponse.url` or `ctx.url` fallback). |
| `headers` | `Headers` | Standard Fetch `Headers` instance. |
| `data` | `T` | Parsed (and optionally validated via `parse`) response body. |
| `correlationId` | `string` | Correlation ID associated with the request. |
| `durationMs` | `number` | Total elapsed milliseconds across all attempts, measured with `Temporal.Now.instant()`. |
| `attempts` | `number` | One-based total number of attempts executed. |

### `HttpErrorInterceptorResult<T = unknown>`

Return value from an `HttpInterceptor.onError` hook.

| Property | Type | Description |
| --- | --- | --- |
| `retry` | `boolean \| undefined` | Requests `HttpClient` to re-run the request once (e.g., after refreshing an OAuth2 token). Ignored for non-replayable `ReadableStream` bodies. |
| `replaceError` | `unknown` | Replaces the active error with a custom domain error before passing to subsequent interceptors or rethrowing. |
| `fallbackResponse` | `HttpResponse<T> \| undefined` | Recovers from the error by returning a synthetic `HttpResponse<T>` instead of throwing. |

### `HttpInterceptor`

| Property / Hook | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | `string \| undefined` | No | Optional identifier enabling `removeInterceptor(name)`. |
| `match` | `HttpInterceptorMatcher \| undefined` | No | Restricts which requests invoke this interceptor. |
| `onRequest` | `onRequest?(context: HttpRequestContext): void \| Promise<void>` | No | Runs before each attempt's Fetch call (can mutate `url`, `method`, `headers`, `body`, `meta`). |
| `onResponse` | `onResponse?<T>(response: HttpResponse<T>, context: HttpRequestContext): void \| HttpResponse<T> \| Promise<void \| HttpResponse<T>>` | No | Runs after parsing and `req.parse`; may return a replacement `HttpResponse<T>`. |
| `onError` | `onError?(error: unknown, context: HttpRequestContext): void \| HttpErrorInterceptorResult \| Promise<void \| HttpErrorInterceptorResult>` | No | Runs when an error is not automatically retried; may retry once, replace the error, or return a fallback response. |

### `HttpClientOptions`

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `baseUrl` | `string \| undefined` | `undefined` | Optional base URL prepended to relative request paths. |
| `timeoutMs` | `number \| undefined` | `10000` | Default per-attempt timeout in milliseconds. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Default headers merged case-insensitively into every request. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Default retry policy | Retry configuration, or `false` to disable retries completely. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Circuit breaker instance, options object, or `false` to disable. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Header name used for correlation ID propagation. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` (+ fallbacks) | Custom correlation ID generator function. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Ordered list of interceptors executed per request. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Optional logger; automatically attaches a logging interceptor. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Custom Fetch API implementation. |

### `HttpRequestOptions<T = unknown>`

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `method` | `HttpMethod \| undefined` | `"GET"` | HTTP method for this request. |
| `path` | `string` | Required | Relative path (joined with `baseUrl`) or absolute `http(s)://` URL. |
| `query` | `QueryParams \| undefined` | `undefined` | Query parameters appended to the URL. |
| `headers` | `Readonly<Record<string, string \| undefined>> \| undefined` | `undefined` | Per-request headers (`undefined` removes an inherited header). |
| `body` | `unknown` | `undefined` | Request body (plain objects are JSON-serialized on non-`GET`/`HEAD`). |
| `responseType` | `HttpResponseType \| undefined` | `"json"` | Body parsing strategy. |
| `timeoutMs` | `number \| undefined` | Client `timeoutMs` | Per-request timeout override in milliseconds. |
| `signal` | `AbortSignal \| undefined` | `undefined` | External cancellation signal combined with the timeout signal. |
| `correlationId` | `string \| undefined` | Generated | Explicit correlation ID override for this request. |
| `idempotencyKey` | `string \| undefined` | `undefined` | Value sent in `Idempotency-Key`; enables safe retries on non-idempotent methods. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Client `retry` | Per-request retry policy override or `false` to disable. |
| `meta` | `Record<string, unknown> \| undefined` | `{}` | Initial request metadata copied into `HttpRequestContext.meta`. |
| `parse` | `((data: unknown) => T) \| undefined` | `undefined` | Runtime parser/validator (e.g., `(d) => schema.parse(d)` with Zod). |

---

## Examples

### 1. Typing a Reusable Service Configuration

```ts
import type { HttpClientOptions, HttpLogger } from "@co-company/http/types";

const structuredLogger: HttpLogger = {
    info: (message, meta) => console.info(message, meta),
    warn: (message, meta) => console.warn(message, meta),
    error: (message, meta) => console.error(message, meta),
};

export const partnerClientConfig: HttpClientOptions = {
    baseUrl: "https://partner.example.com/api",
    timeoutMs: 6_000,
    correlationIdHeader: "X-Trace-Id",
    logger: structuredLogger,
    retry: {
        maxRetries: 3,
        baseDelayMs: 250,
        maxDelayMs: 4_000,
        jitter: true,
        respectRetryAfter: true,
    },
};
```

### 2. Authoring a Typed `HttpInterceptor` with Structured Matcher

```ts
import type {
    HttpInterceptor,
    HttpInterceptorMatcher,
    HttpRequestContext,
    HttpResponse,
} from "@co-company/http/types";

const writeMatcher: HttpInterceptorMatcher = {
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    host: "api.example.com",
    url: /^https:\/\/api\.example\.com\/v\d+\//,
};

export const auditInterceptor: HttpInterceptor = {
    name: "audit-header",
    match: writeMatcher,
    onRequest(context: HttpRequestContext) {
        context.headers["X-Audit-At"] = Temporal.Now.instant().toString();
        context.meta["audited"] = true;
    },
    onResponse<T>(response: HttpResponse<T>, context: HttpRequestContext) {
        if (context.meta["audited"]) {
            console.info(
                `[${context.correlationId}] ${context.method} ${response.status} in ${response.durationMs}ms`,
            );
        }
    },
};
```

### 3. Typing Query Filters & Custom `shouldRetry` Predicates

```ts
import type {
    HttpRequestOptions,
    QueryParams,
    RetryPolicyOptions,
} from "@co-company/http/types";

interface ReportSummary {
    readonly total: number;
    readonly generatedAt: string;
}

const filters: QueryParams = {
    region: ["us-east", "eu-west"],
    includeArchived: false,
    since: Temporal.PlainDate.from("2026-01-01").toString(),
    cursor: null, // omitted by HttpClient
};

const customRetry: RetryPolicyOptions = {
    maxRetries: 2,
    shouldRetry: ({ method, response, attempt, maxRetries }) => {
        if (attempt >= maxRetries) return false;
        return method === "GET" && response?.status === 503;
    },
};

export const reportRequest: HttpRequestOptions<ReportSummary> = {
    method: "GET",
    path: "/reports/summary",
    query: filters,
    retry: customRetry,
    responseType: "json",
    parse: (raw) => raw as ReportSummary,
};
```
