> **Language:** **English** | [Español](./hono.es.md) · [Package README](../../README.md)

# Hono Adapter (`@co-company/http/hono`)

```ts
import {
  createHonoHttpMiddleware,
  type HonoHttpAdapterOptions,
  type HonoLikeContext,
  type HonoNextFn,
} from '@co-company/http/hono';
```

## Overview & When to Use

The `@co-company/http/hono` adapter provides a Web-standard middleware for Hono with zero `node:*` imports and no runtime dependency on `hono`.

Use `createHonoHttpMiddleware()` when building Hono APIs, BFFs, or edge proxies (Node.js, Deno, Bun, Cloudflare Workers) to:
- Read and validate the incoming correlation ID via `c.req.header(headerName)`.
- Echo the resolved correlation ID on the response via `c.header(headerName, correlationId)`.
- Store `"correlationId"` in the Hono context via `c.set("correlationId", correlationId)`.
- Store a correlation-scoped `HttpClient` (sharing the parent circuit breaker and configuration) at `c.get(contextKey)` (default: `"http"`).

### Compatibility & Runtime Notes

- **Peer dependency (`package.json`):** `hono` `>=4.0.0 <6.0.0` (optional; not required at runtime). Verified end-to-end with Hono 5.
- **Runtime:** `Node.js >= 26.0.0` or Web-standard runtimes with native TC39 `Temporal` and Fetch API.
- **Zero `node:*` imports:** Safe for edge, worker, and SSR environments.

---

## API Reference

### Exported Symbols Summary

| Symbol | Kind | Signature | Description |
| --- | --- | --- | --- |
| `HonoLikeContext` | `interface` | `{ req: { header(name: string): string \| undefined }; header(name: string, value: string): void; set(key: string, value: unknown): void }` | Minimal structural Hono context shape. |
| `HonoNextFn` | `type` | `() => Promise<void>` | Hono `next()` middleware continuation function. |
| `HonoHttpAdapterOptions` | `interface` | `extends HttpClientOptions, AdapterCorrelationOptions` + `client?`, `contextKey?` | Configuration options for `createHonoHttpMiddleware()`. |
| `createHonoHttpMiddleware` | `function` | `(options?: HonoHttpAdapterOptions) => (c: HonoLikeContext, next: HonoNextFn) => Promise<void>` | Creates an async Hono middleware attaching a scoped `HttpClient` and propagating the correlation ID. |

### `HonoLikeContext`

| Member | Type | Description |
| --- | --- | --- |
| `req.header` | `(name: string) => string \| undefined` | Reads the incoming correlation header from the Hono request. |
| `header` | `(name: string, value: string) => void` | Sets the outgoing correlation header on the Hono response. |
| `set` | `(key: string, value: unknown) => void` | Stores `"correlationId"` and the scoped `HttpClient` (under `contextKey`, default `"http"`). |

### `HonoNextFn`

| Definition | Description |
| --- | --- |
| `() => Promise<void>` | Invokes downstream middleware and route handlers. |

### `HonoHttpAdapterOptions`

Extends `HttpClientOptions` (`@co-company/http/types`) and the internal `AdapterCorrelationOptions` (`shared.ts`).

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Explicit base `HttpClient` instance to derive per-request clients from. |
| `contextKey` | `string \| undefined` | `"http"` | Context variable key passed to `c.set(contextKey, scopedClient)`. |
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

### `createHonoHttpMiddleware(options?)`

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | `HonoHttpAdapterOptions` | `{}` | Client, context key, and correlation header options. |

**Returns:** `(c: HonoLikeContext, next: HonoNextFn) => Promise<void>`

**Execution steps per request:**
1. Calls `resolveBaseClient()` lazily.
2. Reads `c.req.header(headerName)` and resolves/validates the correlation ID.
3. Calls `c.header(headerName, correlationId)`.
4. Calls `c.set("correlationId", correlationId)` (the key for correlation ID is always `"correlationId"`).
5. Calls `c.set(contextKey, createScopedRequestClient(baseClient, correlationId, headerName))`.
6. Awaits `next()`.

### Shared Adapter Behavior (`shared.ts`, internal)

- **Header resolution (`resolveCorrelationHeaderName`):** Trims `correlationHeader`; falls back to `"X-Correlation-Id"` when undefined or whitespace-only.
- **Correlation validation (`resolveCorrelationId`):** Trims input and checks `/^[A-Za-z0-9._:/-]{1,128}$/`. When `validateUuid` is `true`, also requires `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. Invalid or missing values invoke `generateCorrelationId()` (`crypto.randomUUID()`, falling back to `crypto.getRandomValues()` UUID v4, then a Temporal-seeded `req-<epochNanoseconds.toString(36)>-<rand>`).
- **Lazy client resolution (`createLazyClientResolver`):** Uses `options.client` when given; calls `getHttpClient()` dynamically when no `HttpClientOptions` overrides are passed; otherwise extends `getHttpClient()` once `configureHttpClient()` has run (rebuilding if the global client reference changes) or caches `createHttpClient(overrides)` while unconfigured.
- **Request scoping (`createScopedRequestClient`):** Calls `baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: headerName })`, preserving the parent circuit breaker.

### Thrown Errors

`createHonoHttpMiddleware()` does not throw synchronously when creating the middleware. Outbound requests performed through `c.get(contextKey)` reject with `@co-company/http/errors` classes (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`). Errors thrown by downstream handlers propagate through `await next()`.

---

## Examples

### 1. Quick Start — Typed Hono 5 App

```ts
import { Hono } from 'hono';
import type { HttpClient } from '@co-company/http';
import { createHonoHttpMiddleware } from '@co-company/http/hono';

type AppVariables = {
  http: HttpClient;
  correlationId: string;
};

const app = new Hono<{ Variables: AppVariables }>();

app.use(
  '*',
  createHonoHttpMiddleware({
    baseUrl: 'https://catalog.internal.example/v1',
    timeoutMs: 7_000,
  }),
);

app.get('/products/:id', async (c) => {
  const product = await c.get('http').get<{ id: string; title: string }>(
    `/products/${c.req.param('id')}`,
  );
  return c.json({
    ...product,
    correlationId: c.get('correlationId'),
    servedAt: Temporal.Now.instant().toString(),
  });
});

export default app;
```

### 2. Custom `contextKey`, Multiple Upstreams & UUID Validation

Compose two middleware instances on different route prefixes when your Hono gateway talks to distinct downstream domains.

```ts
import { Hono } from 'hono';
import type { HttpClient } from '@co-company/http';
import { createHonoHttpMiddleware } from '@co-company/http/hono';

type GatewayVariables = {
  billingHttp: HttpClient;
  searchHttp: HttpClient;
  correlationId: string;
};

const app = new Hono<{ Variables: GatewayVariables }>();

app.use(
  '/api/billing/*',
  createHonoHttpMiddleware({
    baseUrl: 'https://billing.internal.example',
    contextKey: 'billingHttp',
    correlationHeader: 'X-Correlation-Id',
    validateUuid: true,
    retry: { maxRetries: 2, baseDelayMs: 200, jitter: true },
  }),
);

app.use(
  '/api/search/*',
  createHonoHttpMiddleware({
    baseUrl: 'https://search.internal.example',
    contextKey: 'searchHttp',
    timeoutMs: 2_500,
  }),
);

app.post('/api/billing/invoices', async (c) => {
  const payload = await c.req.json<{ accountId: string; totalCents: number }>();
  const invoice = await c.get('billingHttp').post(
    '/invoices',
    { ...payload, issuedAt: Temporal.Now.instant().toString() },
    { idempotencyKey: c.get('correlationId') },
  );
  return c.json(invoice, 201);
});

app.get('/api/search/items', async (c) => {
  const q = c.req.query('q') ?? '';
  const results = await c.get('searchHttp').get('/items', { query: { q } });
  return c.json(results);
});
```

### 3. Global Client Configuration & Error Handling in Hono

```ts
import { Hono } from 'hono';
import {
  CircuitBreakerOpenError,
  configureHttpClient,
  HttpError,
  HttpTimeoutError,
  type HttpClient,
} from '@co-company/http';
import { createHonoHttpMiddleware } from '@co-company/http/hono';

configureHttpClient({
  baseUrl: 'https://accounts.internal.example/v1',
  defaultHeaders: { 'X-Client-App': 'hono-bff' },
  circuitBreaker: {
    failureThreshold: 4,
    windowMs: 20_000,
    cooldownMs: 10_000,
  },
});

const app = new Hono<{ Variables: { http: HttpClient; correlationId: string } }>();

app.use('*', createHonoHttpMiddleware());

app.onError((error, c) => {
  const correlationId = c.get('correlationId');
  if (error instanceof CircuitBreakerOpenError) {
    return c.json(
      { error: 'service_paused', retryAfterMs: error.retryAfterMs, correlationId },
      503,
    );
  }
  if (error instanceof HttpTimeoutError) {
    return c.json(
      { error: 'upstream_timeout', timeoutMs: error.timeoutMs, correlationId },
      504,
    );
  }
  if (error instanceof HttpError) {
    return c.json(
      { error: 'upstream_failure', status: error.status, correlationId },
      502,
    );
  }
  return c.json({ error: 'internal_error', correlationId }, 500);
});

app.get('/profile', async (c) => {
  const profile = await c.get('http').get('/me');
  return c.json({ profile, fetchedAt: Temporal.Now.instant().toString() });
});
```
