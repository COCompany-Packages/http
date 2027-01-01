> **Language:** **English** | [Español](./express.es.md) · [Package README](../../README.md)

# Express Adapter (`@co-company/http/express`)

```ts
import {
    createExpressHttpMiddleware,
    type ExpressLikeRequest,
    type ExpressLikeResponse,
    type ExpressNextFn,
    type ExpressHttpAdapterOptions,
} from "@co-company/http/express";
```

## Overview & When to Use

The `@co-company/http/express` subpath provides a minimal Express middleware (compatible with Express `>=4.18.0 <6.0.0`) that:

1. Reads the incoming correlation ID header case-insensitively (default: `X-Correlation-Id`).
2. Validates it against a safe allowlist (and optional UUID format), generating a fresh ID when missing or unsafe.
3. Stores the resolved ID on `req.correlationId` and echoes it back via `res.setHeader?.(headerName, correlationId)`.
4. Attaches a request-scoped `req.http` (`HttpClient`) created via `baseClient.extend(...)` so downstream calls share the parent client's configuration, interceptors, and circuit breakers while propagating the request's correlation ID and header name.
5. Resolves the base client lazily per request, so middleware registered **before** `configureHttpClient(...)` still picks up global startup configuration.

Use this adapter in Express APIs or BFF (Backend-for-Frontend) services that fan out to downstream HTTP services and need end-to-end distributed tracing via correlation IDs.

## API Reference

### Interfaces & Type Aliases

#### `ExpressLikeRequest`

Structural request contract compatible with Express `Request` (without forcing a hard runtime dependency on `express`).

| Property | Type | Description |
| --- | --- | --- |
| `headers` | `Readonly<Record<string, string \| string[] \| undefined>>` | Incoming Node/Express request headers map. |
| `http` | `HttpClient \| undefined` | Attached by the middleware: request-scoped `HttpClient` propagating `correlationId`. |
| `correlationId` | `string \| undefined` | Attached by the middleware: validated or newly generated correlation ID. |

#### `ExpressLikeResponse`

Structural response contract compatible with Express `Response`.

| Property | Type | Description |
| --- | --- | --- |
| `setHeader` | `((name: string, value: string) => unknown) \| undefined` | Optional method invoked with `(headerName, correlationId)` when present. |

#### `ExpressNextFn`

```ts
export type ExpressNextFn = (err?: unknown) => void;
```

Standard Express continuation callback invoked with no arguments after attaching `req.correlationId` and `req.http`.

#### `ExpressHttpAdapterOptions`

Extends `HttpClientOptions` (from `@co-company/http/types`) and `AdapterCorrelationOptions` (from shared adapter internals in `src/adapters/shared.ts`).

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Existing `HttpClient` instance to derive per-request scoped clients from (bypasses global client resolution). |
| `correlationHeader` | `string \| undefined` | `"X-Correlation-Id"` | Inherited from `AdapterCorrelationOptions`. Incoming/outgoing correlation ID header name (trimmed; blank values fall back to `"X-Correlation-Id"`). |
| `validateUuid` | `boolean \| undefined` | `false` | Inherited from `AdapterCorrelationOptions`. When `true`, incoming correlation IDs must match UUID format or a fresh correlation ID is generated. |
| `baseUrl` | `string \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Prepended to relative paths on derived clients. |
| `timeoutMs` | `number \| undefined` | `10000` | Inherited from `HttpClientOptions`. Default request timeout in milliseconds. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Default headers merged into outgoing requests. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Default retry policy | Inherited from `HttpClientOptions`. Retry policy or `false` to disable. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Circuit breaker instance or config shared across request-scoped clients. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Inherited from `HttpClientOptions`. Note: per-request scoped clients override this with the resolved `correlationHeader`. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` | Inherited from `HttpClientOptions`. Note: per-request scoped clients override this to return the request's resolved `correlationId`. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Ordered list of interceptors. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Optional logger instance. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Inherited from `HttpClientOptions`. Custom Fetch implementation. |

### Functions

#### `createExpressHttpMiddleware(options?)`

Creates an Express middleware function that propagates the correlation header and attaches `req.http` and `req.correlationId` on every incoming request.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | `ExpressHttpAdapterOptions` | `{}` | Optional base `client`, correlation settings, and `HttpClientOptions` overrides. |

**Returns:** `(req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void`

**Step-by-step execution per request:**

1. Calls `resolveBaseClient()` (lazy resolver — avoids freezing an unconfigured global client).
2. Reads the incoming header matching `headerName` case-insensitively (`readIncomingHeader`). If the header is an array, trims and reads its first string element (`raw[0]`).
3. Validates the value via `resolveCorrelationId(raw, validateUuid)`. If missing or invalid, generates a new ID (`generateCorrelationId()`).
4. Sets `req.correlationId = correlationId`.
5. Calls `res.setHeader?.(headerName, correlationId)`.
6. Attaches `req.http = createScopedRequestClient(baseClient, correlationId, headerName)`.
7. Calls `next()`.

### Shared Internal Adapter Helpers (`src/adapters/shared.ts`)

> **Internal module note:** The helpers below live in `src/adapters/shared.ts` and are **shared internally** across the Express, Fastify, Hono, Koa, NestJS, and Angular adapters. They are **not** directly exported from `@co-company/http/express` (only `AdapterCorrelationOptions`'s properties are publicly exposed via `ExpressHttpAdapterOptions`).

| Helper / Interface | Behavior / Signature |
| --- | --- |
| `AdapterCorrelationOptions` | `{ readonly correlationHeader?: string \| undefined; readonly validateUuid?: boolean \| undefined }` |
| `LazyAdapterClientOptions` | `HttpClientOptions & { readonly client?: HttpClient \| undefined }` |
| `resolveCorrelationHeaderName(correlationHeader?)` | Trims `correlationHeader`; falls back to `"X-Correlation-Id"` when undefined or empty. |
| `readIncomingHeader(headers, name)` | Case-insensitive lookup in `Record<string, string \| string[] \| undefined>`; returns trimmed string or trimmed first element of string array. |
| `resolveCorrelationId(raw, validateUuid = false)` | Allows only values matching `/^[A-Za-z0-9._:/-]{1,128}$/`. When `validateUuid` is `true`, also enforces `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. Otherwise returns `generateCorrelationId()` (`crypto.randomUUID()`, falling back to `crypto.getRandomValues()`, and finally a `Temporal.Now.instant().epochNanoseconds` string). |
| `createLazyClientResolver(options?)` | Returns `() => HttpClient`. Returns `options.client` directly if provided; delegates to `getHttpClient()` if no overrides; otherwise caches `currentGlobal.extend(overrides)` when configured (refreshing if the global client changes) or creates a standalone client from `overrides`. |
| `createScopedRequestClient(baseClient, correlationId, correlationHeader)` | Calls `baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: correlationHeader })`, preserving the parent's circuit breaker and active interceptors. |
| `createLazyHttpClientProxy(resolveClient)` | Wraps `Object.create(HttpClient.prototype)` in a `Proxy` that delegates every property/method access to `resolveClient()` and binds methods (used by Angular DI adapter). |

## Examples

### Quick Start: Express BFF with Automatic Correlation Propagation

```ts
import express from "express";
import { createExpressHttpMiddleware } from "@co-company/http/express";

const app = express();

app.use(
    createExpressHttpMiddleware({
        baseUrl: "https://internal-api.example.org",
        timeoutMs: 5000,
    }),
);

app.get("/api/orders/:id", async (req, res, next) => {
    try {
        // Outgoing request automatically sends X-Correlation-Id matching req.correlationId
        const order = await req.http!.get<{ id: string; status: string }>(
            `/v1/orders/${req.params.id}`,
        );
        res.json({
            order,
            correlationId: req.correlationId,
            servedAt: Temporal.Now.instant().toString(),
        });
    } catch (error) {
        next(error);
    }
});

app.listen(3000);
```

### Variant 1: Strict UUID Validation and Custom Correlation Header

```ts
import express from "express";
import { createExpressHttpMiddleware } from "@co-company/http/express";

const app = express();

app.use(
    createExpressHttpMiddleware({
        correlationHeader: "X-Request-Id",
        validateUuid: true, // Rejects non-UUID or unsafe values and generates a fresh UUID v4
        baseUrl: "https://payments.example.org",
    }),
);

app.post("/api/charges", async (req, res, next) => {
    try {
        const result = await req.http!.post("/v1/charges", req.body, {
            idempotencyKey: req.headers["idempotency-key"] as string | undefined,
        });
        // Response automatically echoes X-Request-Id
        res.status(201).json(result);
    } catch (error) {
        next(error);
    }
});
```

### Variant 2: Shared Client with Circuit Breaker, OAuth2, and Typed Error Handling

```ts
import express, { type ErrorRequestHandler } from "express";
import { createHttpClient } from "@co-company/http";
import {
    isCircuitBreakerOpenError,
    isHttpError,
    isHttpTimeoutError,
} from "@co-company/http/errors";
import { createExpressHttpMiddleware } from "@co-company/http/express";
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
} from "@co-company/http/oauth2";

const tokenProvider = new OAuth2ClientCredentialsProvider({
    tokenUrl: "https://auth.example.org/oauth/token",
    clientId: process.env.OAUTH_CLIENT_ID!,
    clientSecret: process.env.OAUTH_CLIENT_SECRET!,
    scope: "catalog:read",
});

// Shared base client — circuit breaker state is preserved across every request-scoped req.http
const upstreamClient = createHttpClient({
    baseUrl: "https://catalog.example.org",
    circuitBreaker: { failureThreshold: 5, resetTimeoutMs: 15_000 },
    interceptors: [createOAuth2ClientCredentialsInterceptor(tokenProvider)],
});

const app = express();
app.use(createExpressHttpMiddleware({ client: upstreamClient }));

app.get("/api/catalog", async (req, res, next) => {
    try {
        const items = await req.http!.get("/v1/items");
        res.json(items);
    } catch (error) {
        next(error);
    }
});

const httpErrorHandler: ErrorRequestHandler = (err, req, res, _next) => {
    if (isCircuitBreakerOpenError(err)) {
        res.status(503).json({
            error: "Upstream temporarily unavailable",
            retryAfterMs: err.retryAfterMs,
            correlationId: req.correlationId,
        });
        return;
    }
    if (isHttpTimeoutError(err)) {
        res.status(504).json({
            error: "Upstream request timed out",
            timeoutMs: err.timeoutMs,
            correlationId: req.correlationId,
        });
        return;
    }
    if (isHttpError(err)) {
        res.status(err.status).json({
            error: err.statusText,
            correlationId: req.correlationId,
        });
        return;
    }
    res.status(500).json({ error: "Internal server error", correlationId: req.correlationId });
};

app.use(httpErrorHandler);
```

### Variant 3: Type Augmentation for `Express.Request` & Deferred Global Configuration

```ts
// types/express.d.ts
import type { HttpClient } from "@co-company/http";

declare global {
    namespace Express {
        interface Request {
            http?: HttpClient;
            correlationId?: string;
        }
    }
}
```

```ts
// server.ts
import express from "express";
import { configureHttpClient } from "@co-company/http";
import { createExpressHttpMiddleware } from "@co-company/http/express";

const app = express();

// Safe to mount BEFORE configureHttpClient() — base client resolves lazily per request
app.use(createExpressHttpMiddleware({ defaultHeaders: { "X-Service": "bff-web" } }));

configureHttpClient({
    baseUrl: "https://core.example.org",
    logger: console,
});

app.get("/health", (_req, res) => {
    res.json({ status: "ok", timestamp: Temporal.Now.instant().toString() });
});
```
