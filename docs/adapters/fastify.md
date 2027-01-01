> **Language:** **English** | [Español](./fastify.es.md) · [Package README](../../README.md)

# Fastify Adapter (`@co-company/http/fastify`)

```ts
import {
  registerFastifyHttp,
  type FastifyHttpAdapterOptions,
  type FastifyLikeInstance,
  type FastifyLikeReply,
  type FastifyLikeRequest,
} from '@co-company/http/fastify';
```

## Overview & When to Use

The `@co-company/http/fastify` adapter registers `@co-company/http` directly on a Fastify instance without requiring `fastify` as a runtime dependency.

When registered via `registerFastifyHttp(fastify, options)`:
1. Decorates `fastify.http` with either the explicit `options.client` or a lazy `HttpClient` proxy that follows `configureHttpClient(...)`.
2. Calls `fastify.decorateRequest?.("http", null)` to pre-declare the request property for optimal Fastify hidden-class performance.
3. Adds an `"onRequest"` hook that validates/generates the correlation ID, echoes it on the reply header, sets `request.correlationId`, and attaches a correlation-scoped `request.http` client inheriting the base client's configuration and circuit breaker.

### Compatibility & Runtime Notes

- **Peer dependency (`package.json`):** `fastify` `>=4.0.0 <6.0.0` (optional; not required at runtime). Verified end-to-end with Fastify 5.
- **Runtime:** `Node.js >= 26.0.0` (native TC39 `Temporal` and Fetch API).
- **Zero `node:*` imports** in the adapter and shared helpers (`shared.ts`).

---

## API Reference

### Exported Symbols Summary

| Symbol | Kind | Signature | Description |
| --- | --- | --- | --- |
| `FastifyLikeRequest` | `interface` | `{ readonly headers; http?: HttpClient; correlationId?: string }` | Minimal structural Fastify request shape. |
| `FastifyLikeReply` | `interface` | `{ header(name: string, value: string): unknown }` | Minimal structural Fastify reply shape. |
| `FastifyLikeInstance` | `interface` | `{ decorate?; decorateRequest?; addHook("onRequest", hook) }` | Minimal structural Fastify instance shape. |
| `FastifyHttpAdapterOptions` | `interface` | `extends HttpClientOptions, AdapterCorrelationOptions` + `client?` | Options passed to `registerFastifyHttp()`. |
| `registerFastifyHttp` | `function` | `(fastify: FastifyLikeInstance, options?: FastifyHttpAdapterOptions) => HttpClient` | Decorates `fastify.http`, prepares `request.http`, registers the `onRequest` hook, and returns the decorated client. |

### `FastifyLikeRequest`

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `headers` | `Readonly<Record<string, string \| string[] \| undefined>>` | Yes | Incoming HTTP headers map (read case-insensitively). |
| `http` | `HttpClient \| undefined` | No | Populated on every `onRequest` hook with a correlation-scoped `HttpClient`. |
| `correlationId` | `string \| undefined` | No | Populated on every `onRequest` hook with the resolved correlation ID. |

### `FastifyLikeReply`

| Method | Signature | Description |
| --- | --- | --- |
| `header` | `(name: string, value: string) => unknown` | Sets the outgoing correlation ID header on the reply. |

### `FastifyLikeInstance`

| Method | Signature | Required | Description |
| --- | --- | --- | --- |
| `decorate` | `(name: string, value: unknown) => unknown` | No | Optional; invoked as `fastify.decorate?.("http", decoratedClient)`. |
| `decorateRequest` | `(name: string, value: unknown) => unknown` | No | Optional; invoked as `fastify.decorateRequest?.("http", null)`. |
| `addHook` | `(name: "onRequest", hook: (request: FastifyLikeRequest, reply: FastifyLikeReply) => Promise<void> \| void) => unknown` | Yes | Registers the correlation and request-scoping hook. |

### `FastifyHttpAdapterOptions`

Extends `HttpClientOptions` (`@co-company/http/types`) and the internal `AdapterCorrelationOptions` (`shared.ts`).

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Explicit base `HttpClient` instance. When set, returned directly as `fastify.http` and used to derive per-request clients. |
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

### `registerFastifyHttp(fastify, options?)`

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `fastify` | `FastifyLikeInstance` | — | Fastify instance (or structurally compatible mock) to decorate and hook. |
| `options` | `FastifyHttpAdapterOptions` | `{}` | Client and correlation propagation options. |

**Returns:** `HttpClient` — `options.client` if provided, otherwise a lazy `HttpClient` proxy delegating every property/method access to the active base client.

### Shared Adapter Behavior (`shared.ts`, internal)

- **Header resolution (`resolveCorrelationHeaderName`):** Trims `correlationHeader`; falls back to `"X-Correlation-Id"` when missing or whitespace-only.
- **Case-insensitive reading (`readIncomingHeader`):** Scans `request.headers` case-insensitively and returns the trimmed string or trimmed first element of a `string[]`.
- **Correlation validation (`resolveCorrelationId`):** Trims the header value and checks `/^[A-Za-z0-9._:/-]{1,128}$/`. When `validateUuid` is `true`, also checks `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. Missing or rejected values trigger `generateCorrelationId()` (`crypto.randomUUID()`, falling back to `crypto.getRandomValues()` UUID v4, then a Temporal-seeded `req-<epochNanoseconds.toString(36)>-<rand>`).
- **Lazy client resolution (`createLazyClientResolver`):**
  - With `options.client`: always returns that instance.
  - Without `HttpClientOptions` overrides: calls `getHttpClient()` dynamically on every request.
  - With overrides: extends `getHttpClient()` once `configureHttpClient()` has been called (rebuilding the cached child if the global instance is replaced); otherwise caches `createHttpClient(overrides)` until global configuration occurs.
- **Request scoping (`createScopedRequestClient`):** Calls `baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: headerName })`, preserving the parent circuit breaker.
- **Dynamic proxy (`createLazyHttpClientProxy`):** Wraps `Object.create(HttpClient.prototype)` in a `Proxy`, resolving the active client on each property access and binding functions to it.

### Thrown Errors

`registerFastifyHttp()` itself does not throw synchronously for standard usage. Outbound calls executed through `fastify.http` or `request.http` reject with `@co-company/http/errors` classes (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`).

---

## Examples

### 1. Quick Start — Fastify 5 with Type Augmentation

```ts
import Fastify from 'fastify';
import type { HttpClient } from '@co-company/http';
import { registerFastifyHttp } from '@co-company/http/fastify';

declare module 'fastify' {
  interface FastifyInstance {
    http: HttpClient;
  }
  interface FastifyRequest {
    http: HttpClient;
    correlationId: string;
  }
}

const app = Fastify({ logger: true });

registerFastifyHttp(app, {
  baseUrl: 'https://users.internal.example/v1',
  timeoutMs: 8_000,
});

app.get('/users/:id', async (request) => {
  // request.http propagates the incoming X-Correlation-Id header automatically
  const user = await request.http.get<{ id: string; name: string }>(
    `/users/${request.params.id}`,
  );
  return {
    ...user,
    correlationId: request.correlationId,
    respondedAt: Temporal.Now.instant().toString(),
  };
});

await app.listen({ port: 3000, host: '0.0.0.0' });
```

### 2. Strict UUID Correlation Header & Explicit Base Client

Use `options.client` when your service already builds a dedicated `HttpClient` (for example with OAuth2 or custom interceptors), and enable `validateUuid` to reject arbitrary header strings.

```ts
import Fastify from 'fastify';
import { createHttpClient } from '@co-company/http';
import { registerFastifyHttp } from '@co-company/http/fastify';

const ordersClient = createHttpClient({
  baseUrl: 'https://orders.internal.example/v2',
  defaultHeaders: { 'X-Caller': 'edge-gateway' },
  retry: { maxRetries: 2, baseDelayMs: 200, jitter: true },
  circuitBreaker: { failureThreshold: 5, windowMs: 30_000, cooldownMs: 10_000 },
});

const app = Fastify({ logger: false });
const baseHttp = registerFastifyHttp(app, {
  client: ordersClient,
  correlationHeader: 'X-Trace-Correlation-Id',
  validateUuid: true,
});

// `baseHttp` is identical to `ordersClient` and `app.http` for non-request tasks (e.g. startup health checks)
app.addHook('onReady', async () => {
  await baseHttp.get('/health');
});

app.post('/orders', async (request) => {
  return request.http.post(
    '/orders',
    { ...(request.body as object), createdAt: Temporal.Now.instant().toString() },
    { idempotencyKey: request.correlationId },
  );
});
```

### 3. Global Client Configuration + Fastify Error Handling

Because `registerFastifyHttp` uses a lazy resolver, you can register the adapter before calling `configureHttpClient()` and map `@co-company/http/errors` to HTTP status codes cleanly.

```ts
import Fastify from 'fastify';
import {
  CircuitBreakerOpenError,
  configureHttpClient,
  HttpError,
  HttpTimeoutError,
} from '@co-company/http';
import { registerFastifyHttp } from '@co-company/http/fastify';

const app = Fastify({ logger: true });

// Inherits global client dynamically once configureHttpClient() runs
registerFastifyHttp(app, {
  timeoutMs: 5_000, // overrides global timeoutMs on derived requests
});

app.setErrorHandler((error, request, reply) => {
  if (error instanceof CircuitBreakerOpenError) {
    return reply.status(503).send({
      error: 'upstream_unavailable',
      circuitKey: error.circuitKey,
      retryAfterMs: error.retryAfterMs,
      correlationId: request.correlationId,
    });
  }
  if (error instanceof HttpTimeoutError) {
    return reply.status(504).send({
      error: 'upstream_timeout',
      timeoutMs: error.timeoutMs,
      correlationId: request.correlationId,
    });
  }
  if (error instanceof HttpError) {
    return reply.status(502).send({
      error: 'upstream_error',
      upstreamStatus: error.status,
      correlationId: request.correlationId,
    });
  }
  throw error;
});

app.get('/summary', async (request) => {
  const data = await request.http.get('/reports/summary');
  return { data, generatedAt: Temporal.Now.instant().toString() };
});

configureHttpClient({
  baseUrl: 'https://reports.internal.example',
  defaultHeaders: { 'X-Env': 'production' },
});

await app.listen({ port: 3000, host: '127.0.0.1' });
```
