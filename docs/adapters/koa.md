> **Language:** **English** | [Español](./koa.es.md) · [Package README](../../README.md)

# Koa Adapter (`@co-company/http/koa`)

```ts
import {
  createKoaHttpMiddleware,
  type KoaHttpAdapterOptions,
  type KoaLikeContext,
  type KoaNextFn,
} from '@co-company/http/koa';
```

## Overview & When to Use

The `@co-company/http/koa` adapter provides an async Koa middleware without requiring `koa` as a runtime dependency and with zero `node:*` imports.

Use `createKoaHttpMiddleware()` in Koa services to:
- Read and validate the incoming correlation header case-insensitively from `ctx.headers`.
- Echo the resolved correlation ID on the response via `ctx.set(headerName, correlationId)`.
- Store `ctx.state.correlationId = correlationId`.
- Attach a correlation-scoped `HttpClient` (inheriting the base client's configuration and circuit breaker) to `ctx.state[stateKey]` (default: `"http"`).

### Compatibility & Runtime Notes

- **Peer dependency (`package.json`):** `koa` `>=2.14.0 <4.0.0` (optional; not required at runtime). Verified end-to-end with Koa 3.
- **Runtime:** `Node.js >= 26.0.0` (native TC39 `Temporal` and Fetch API).
- **Zero `node:*` imports** in the adapter and shared helpers (`shared.ts`).

---

## API Reference

### Exported Symbols Summary

| Symbol | Kind | Signature | Description |
| --- | --- | --- | --- |
| `KoaLikeContext` | `interface` | `{ readonly headers; readonly state: Record<string, unknown>; set(field: string, value: string): void }` | Minimal structural Koa context shape. |
| `KoaNextFn` | `type` | `() => Promise<unknown>` | Koa `next()` middleware continuation function. |
| `KoaHttpAdapterOptions` | `interface` | `extends HttpClientOptions, AdapterCorrelationOptions` + `client?`, `stateKey?` | Options accepted by `createKoaHttpMiddleware()`. |
| `createKoaHttpMiddleware` | `function` | `(options?: KoaHttpAdapterOptions) => (ctx: KoaLikeContext, next: KoaNextFn) => Promise<void>` | Creates an async Koa middleware attaching `ctx.state.http` (or custom `stateKey`) and propagating correlation IDs. |

### `KoaLikeContext`

| Member | Type | Description |
| --- | --- | --- |
| `headers` | `Readonly<Record<string, string \| string[] \| undefined>>` | Incoming request headers map (read case-insensitively). |
| `state` | `Record<string, unknown>` | Koa per-request state object; receives `correlationId` and `[stateKey]`. |
| `set` | `(field: string, value: string) => void` | Sets the outgoing correlation header on the Koa response. |

### `KoaNextFn`

| Definition | Description |
| --- | --- |
| `() => Promise<unknown>` | Invokes downstream Koa middleware. |

### `KoaHttpAdapterOptions`

Extends `HttpClientOptions` (`@co-company/http/types`) and the internal `AdapterCorrelationOptions` (`shared.ts`).

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Explicit base `HttpClient` instance to derive per-request clients from. |
| `stateKey` | `string \| undefined` | `"http"` | Key on `ctx.state` storing the scoped `HttpClient`. |
| `correlationHeader` | `string \| undefined` | `"X-Correlation-Id"` | Incoming and outgoing correlation ID header name. Trimmed; blank values fall back to `"X-Correlation-Id"`. |
| `validateUuid` | `boolean \| undefined` | `false` | When `true`, incoming IDs must match UUID format or a fresh UUID is generated. |
| `baseUrl` | `string \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Base URL prepended to relative paths. |
| `timeoutMs` | `number \| undefined` | `10000` | Inherited from `HttpClientOptions`. Default request timeout in milliseconds. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Default headers merged into every request. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Enabled (default policy) | Inherited from `HttpClientOptions`. Retry policy or `false` to disable. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Circuit breaker instance or options. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Inherited from `HttpClientOptions` (overridden on per-request clients by `correlationHeader`). |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` | Inherited from `HttpClientOptions` (overridden on per-request clients with the resolved request ID). |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Ordered list of interceptors. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Optional structural logger. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Inherited from `HttpClientOptions`. Custom Fetch implementation. |

### `createKoaHttpMiddleware(options?)`

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | `KoaHttpAdapterOptions` | `{}` | Client, `ctx.state` key, and correlation header options. |

**Returns:** `(ctx: KoaLikeContext, next: KoaNextFn) => Promise<void>`

**Execution steps per request:**
1. Calls `resolveBaseClient()` lazily.
2. Reads the correlation header case-insensitively via `readIncomingHeader(ctx.headers, headerName)`.
3. Validates or generates the correlation ID via `resolveCorrelationId(raw, validateUuid)`.
4. Calls `ctx.set(headerName, correlationId)`.
5. Assigns `ctx.state.correlationId = correlationId` (always under `"correlationId"`).
6. Assigns `ctx.state[stateKey] = createScopedRequestClient(baseClient, correlationId, headerName)`.
7. Awaits `next()`.

### Shared Adapter Behavior (`shared.ts`, internal)

- **Header resolution (`resolveCorrelationHeaderName`):** Trims `correlationHeader`; falls back to `"X-Correlation-Id"` when undefined or whitespace-only.
- **Case-insensitive reading (`readIncomingHeader`):** Searches `ctx.headers` case-insensitively and returns the trimmed string or trimmed first element of a `string[]`.
- **Correlation validation (`resolveCorrelationId`):** Trims input and validates against `/^[A-Za-z0-9._:/-]{1,128}$/`. When `validateUuid` is `true`, also validates against `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. Missing or rejected values invoke `generateCorrelationId()` (`crypto.randomUUID()`, falling back to `crypto.getRandomValues()` UUID v4, then a Temporal-seeded `req-<epochNanoseconds.toString(36)>-<rand>`).
- **Lazy client resolution (`createLazyClientResolver`):** Uses `options.client` when supplied; calls `getHttpClient()` dynamically when no `HttpClientOptions` overrides are passed; otherwise extends `getHttpClient()` once `configureHttpClient()` has run (rebuilding if the global client changes) or caches `createHttpClient(overrides)` while unconfigured.
- **Request scoping (`createScopedRequestClient`):** Calls `baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: headerName })`, preserving the parent circuit breaker.

### Thrown Errors

`createKoaHttpMiddleware()` does not throw synchronously on registration. Outbound requests executed via `ctx.state[stateKey]` reject with `@co-company/http/errors` classes (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`). Downstream errors propagate through `await next()` so standard Koa error-handling middleware can catch them.

---

## Examples

### 1. Quick Start — Koa 3 Middleware

```ts
import Koa from 'koa';
import type { HttpClient } from '@co-company/http';
import { createKoaHttpMiddleware } from '@co-company/http/koa';

const app = new Koa();

app.use(
  createKoaHttpMiddleware({
    baseUrl: 'https://orders.internal.example/v1',
    timeoutMs: 8_000,
  }),
);

app.use(async (ctx) => {
  const http = ctx.state.http as HttpClient;
  const order = await http.get<{ id: string; totalCents: number }>('/orders/latest');

  ctx.body = {
    ...order,
    correlationId: ctx.state.correlationId,
    servedAt: Temporal.Now.instant().toString(),
  };
});

app.listen(3000);
```

### 2. Custom `stateKey`, Dedicated Client & Strict UUID Correlation

Attach multiple scoped clients on distinct `ctx.state` keys when orchestrating calls across separate backend services.

```ts
import Koa from 'koa';
import { createHttpClient, type HttpClient } from '@co-company/http';
import { createKoaHttpMiddleware } from '@co-company/http/koa';

const crmClient = createHttpClient({
  baseUrl: 'https://crm.internal.example/v2',
  defaultHeaders: { 'X-Source': 'koa-bff' },
  retry: { maxRetries: 2, baseDelayMs: 150, jitter: true },
});

const app = new Koa();

app.use(
  createKoaHttpMiddleware({
    client: crmClient,
    stateKey: 'crmHttp',
    correlationHeader: 'X-Request-Id',
    validateUuid: true,
  }),
);

app.use(async (ctx) => {
  const crmHttp = ctx.state.crmHttp as HttpClient;
  const correlationId = ctx.state.correlationId as string;

  const contact = await crmHttp.post(
    '/contacts/sync',
    { path: ctx.path, syncedAt: Temporal.Now.instant().toString() },
    { idempotencyKey: correlationId },
  );

  ctx.body = { contact, correlationId };
});

app.listen(3000);
```

### 3. Upstream Error Handling Middleware & Deferred Global Client

```ts
import Koa from 'koa';
import {
  CircuitBreakerOpenError,
  configureHttpClient,
  HttpError,
  HttpTimeoutError,
  type HttpClient,
} from '@co-company/http';
import { createKoaHttpMiddleware } from '@co-company/http/koa';

const app = new Koa();

// Register correlation middleware first so errors include ctx.state.correlationId
app.use(createKoaHttpMiddleware());

// Translate typed @co-company/http errors into HTTP responses
app.use(async (ctx, next) => {
  try {
    await next();
  } catch (error) {
    const correlationId = ctx.state.correlationId;
    if (error instanceof CircuitBreakerOpenError) {
      ctx.status = 503;
      ctx.body = {
        error: 'upstream_paused',
        retryAfterMs: error.retryAfterMs,
        correlationId,
      };
      return;
    }
    if (error instanceof HttpTimeoutError) {
      ctx.status = 504;
      ctx.body = {
        error: 'upstream_timeout',
        timeoutMs: error.timeoutMs,
        correlationId,
      };
      return;
    }
    if (error instanceof HttpError) {
      ctx.status = 502;
      ctx.body = {
        error: 'upstream_error',
        upstreamStatus: error.status,
        correlationId,
      };
      return;
    }
    throw error;
  }
});

app.use(async (ctx) => {
  const http = ctx.state.http as HttpClient;
  const data = await http.get('/dashboard');
  ctx.body = { data, generatedAt: Temporal.Now.instant().toString() };
});

// Picked up lazily on the first incoming request
configureHttpClient({
  baseUrl: 'https://analytics.internal.example',
  circuitBreaker: { failureThreshold: 5, windowMs: 30_000, cooldownMs: 15_000 },
});

app.listen(3000);
```
