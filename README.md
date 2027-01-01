# `@co-company/http`

> **Language:** **English** | [Español](./README.es.md)

Zero-dependency, **TC39 Temporal-native**, Fetch-based TypeScript HTTP client for **C. O. Company** featuring idempotency-aware retries with exponential backoff + jitter, a 3-state **Circuit Breaker**, extensible **custom user interceptors**, OAuth2 `client_credentials` token management, typed errors, and native adapters for **Angular `>=22 <24`, Express, NestJS, Fastify, Hono, and Koa**.

---

## Installation

```bash
npm install @co-company/http
```

Optional peer dependencies (only install the ones you use):
- `@co-company/logger` — structured HTTP & circuit-breaker telemetry.
- `@angular/core` & `@angular/common` (`>=22.0.0 <24.0.0`), `express`, `@nestjs/common`, `fastify`, `hono`, `koa`.

**Runtime requirement:** `Node.js >= 26.0.0` (native TC39 `Temporal` & Fetch API).

---

## Subpath Exports

| Subpath | Contents |
| --- | --- |
| `@co-company/http` | Complete public API (`http`, `configureHttpClient`, `getHttpClient`, `isHttpClientConfigured`, `resetHttpClient`, `createHttpClient`, `HttpClient`, interceptors, circuit breaker, retry, OAuth2, errors, types) |
| `@co-company/http/client` | `HttpClient`, `createHttpClient`, `http`, `configureHttpClient`, `getHttpClient`, `isHttpClientConfigured`, `resetHttpClient` |
| `@co-company/http/interceptors` | Custom interceptor builders (`createInterceptor`, `createRequestInterceptor`, `createResponseInterceptor`, `createErrorInterceptor`, `composeInterceptors`, `matchesInterceptor`) + built-ins (`createBearerAuthInterceptor`, `createApiKeyInterceptor`, `createDefaultHeadersInterceptor`, `createLoggingInterceptor`) |
| `@co-company/http/circuit-breaker` | `CircuitBreaker`, `createCircuitBreaker`, `CircuitState`, `CircuitBreakerPolicy`, `CircuitBreakerEvent` |
| `@co-company/http/retry` | `normalizeRetryPolicy`, `computeBackoffDelayMs`, `parseRetryAfterMs`, `shouldRetryAttempt` |
| `@co-company/http/oauth2` | `OAuth2TokenManager`, `createOAuth2ClientCredentialsInterceptor` |
| `@co-company/http/errors` | `HttpClientError`, `HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`, `isHttpError` |
| `@co-company/http/angular` | Angular DI provider (`CO_HTTP_CLIENT_TOKEN`, `provideCoHttpClient`, `createCoAngularHttpInterceptor`) |
| `@co-company/http/express` | Express middleware (`createExpressHttpMiddleware`) |
| `@co-company/http/nestjs` | NestJS DI provider (`CO_HTTP_CLIENT_TOKEN`, `createNestHttpClientProvider`) |
| `@co-company/http/fastify` | Fastify plugin (`createFastifyHttpPlugin`) |
| `@co-company/http/hono` | Hono middleware (`createHonoHttpMiddleware`) |
| `@co-company/http/koa` | Koa middleware (`createKoaHttpMiddleware`) |

---

## 1. Quick Start (`HttpClient` & `createHttpClient`)

```ts
import { createHttpClient } from '@co-company/http';
import { createLogger } from '@co-company/logger';

const logger = createLogger({ service: 'orders-service' });

const api = createHttpClient({
  baseUrl: 'https://api.example.com/v1',
  timeoutMs: 8_000,
  defaultHeaders: { 'X-Client-Name': 'orders-service' },
  logger, // automatically attaches safe logging interceptor (redacts Authorization / Cookie / X-API-Key)
  retry: {
    maxRetries: 3,
    baseDelayMs: 200,
    maxDelayMs: 5_000,
    jitter: true,
    respectRetryAfter: true,
  },
});

// Shorthand methods return parsed `T` directly:
const users = await api.get<User[]>('/users', { query: { active: true, page: 1 } });
const created = await api.post<Order>(
  '/orders',
  { itemId: 'sku-1', qty: 2 },
  { idempotencyKey: 'ord-2026-0001' }, // enables safe retries on POST
);

// `requestWithMeta` returns full metadata (status, headers, durationMs, correlationId, attempts):
const metaRes = await api.requestWithMeta<Order>({
  method: 'GET',
  path: '/orders/123',
  parse: (raw) => OrderSchema.parse(raw), // works with Zod or any runtime validator
});
```

### Global App-Wide Client (`configureHttpClient` & `http`)
Configure one shared `HttpClient` once at startup (e.g. `root.ts` / `main.ts`) with `baseUrl`, `defaultHeaders`, `interceptors`, `retry`, `circuitBreaker`, and `logger`, then import `http` anywhere in your app. Independent `createHttpClient(...)` / `new HttpClient(...)` instances remain completely isolated from this global context; framework adapters (`express`, `fastify`, `koa`, `hono`, `nestjs`, `angular`) automatically reuse it when no explicit `client` is passed.

```ts
// root.ts (once at startup)
import { configureHttpClient, createRequestInterceptor } from '@co-company/http';
import { logger } from '@co-company/logger';

configureHttpClient({
  baseUrl: 'https://api.example.com/v1',
  timeoutMs: 8_000,
  logger,
  interceptors: [
    createRequestInterceptor((ctx) => {
      ctx.headers['X-Service'] = 'orders-api';
    }),
  ],
});

// any-service.ts (import `http` directly — even if imported before `configureHttpClient` runs)
import { http } from '@co-company/http';

const users = await http.get<User[]>('/users');
```

### Extending a Client (`client.extend()`)
Create specialized child clients that inherit base options, default headers, and active interceptors:

```ts
const billingApi = api.extend({
  baseUrl: 'https://billing.example.com',
  timeoutMs: 15_000,
  defaultHeaders: { 'X-Service-Scope': 'billing' },
});
```

---

## 2. Creating Custom Interceptors (Request, Response & Error)

Users can author custom interceptors with full TypeScript types, route/method/host `match` filtering, response transformation, error replacement, fallback recovery, and dynamic registration/removal.

### A. Reusable Custom Interceptor (`createInterceptor`)
```ts
import { createHttpClient, createInterceptor } from '@co-company/http';

const tenantInterceptor = createInterceptor({
  name: 'tenant-context',
  // Optional matcher: string | RegExp | { methods?, url?, host? } | (ctx) => boolean
  match: { methods: ['POST', 'PUT', 'PATCH'], url: /^https:\/\/api\.example\.com\/v1\// },
  onRequest(ctx) {
    ctx.headers['X-Tenant-Id'] = 'co-enterprise';
    ctx.meta.startedBy = 'tenant-interceptor';
  },
  onResponse(res, ctx) {
    // Optionally transform and return a modified HttpResponse
    return { ...res, data: res.data };
  },
  onError(error, ctx) {
    // Optionally return { retry: true }, { replaceError }, or { fallbackResponse }
    return undefined;
  },
});

const api = createHttpClient({
  baseUrl: 'https://api.example.com/v1',
  interceptors: [tenantInterceptor],
});
```

### B. Dynamic Registration & Removal (`client.use()`, `useRequest()`, `useResponse()`, `useError()`)
Every registration method returns an `eject()` disposer function, or you can remove by name with `client.removeInterceptor('name')`:

```ts
// 1. Add a dynamic request header
const ejectTrace = api.useRequest(
  (ctx) => {
    ctx.headers['X-Request-Origin'] = 'checkout-ui';
  },
  { name: 'origin-header' },
);

// 2. Unwrap an API envelope `{ data: T }` on every response
api.useResponse(
  (res) => {
    const body = res.data as { data?: unknown };
    if (body && typeof body === 'object' && 'data' in body) {
      return { ...res, data: body.data } as typeof res;
    }
    return undefined;
  },
  { name: 'unwrap-envelope' },
);

// 3. Recover from 503 with cached fallback on `/catalog`
api.useError(
  (error, ctx) => {
    if (isHttpError(error) && error.status === 503) {
      return {
        fallbackResponse: {
          status: 200,
          statusText: 'OK (Fallback)',
          ok: true,
          url: ctx.url,
          headers: new Headers({ 'X-From-Cache': 'true' }),
          data: { items: [] },
          correlationId: ctx.correlationId,
          durationMs: 0,
          attempts: ctx.attempt + 1,
        },
      };
    }
    return undefined;
  },
  { name: 'catalog-fallback', match: '/catalog' },
);

// 4. Map HTTP errors to domain errors
api.useError(
  (error) => {
    if (isHttpError(error) && error.status === 402) {
      return { replaceError: new Error('Payment required for this workspace') };
    }
    return undefined;
  },
  { name: 'payment-error-mapper', match: '/billing' },
);

// Remove dynamically when no longer needed:
ejectTrace();
api.removeInterceptor('unwrap-envelope');
```

### C. Composing Multiple Interceptors (`composeInterceptors`)
Bundle multiple custom interceptors into a single shareable plugin:

```ts
import {
  composeInterceptors,
  createRequestInterceptor,
  createResponseInterceptor,
} from '@co-company/http/interceptors';

const auditBundle = composeInterceptors('audit-bundle', [
  createRequestInterceptor((ctx) => {
    ctx.headers['X-Audit-Actor'] = 'system-bot';
  }),
  createResponseInterceptor((res) => {
    // inspect response metrics
  }),
]);

api.use(auditBundle);
```

### D. Built-in Interceptors
- `createBearerAuthInterceptor(getToken, { headerName?, scheme? })`: Injects dynamic `Authorization: Bearer <token>`.
- `createApiKeyInterceptor(apiKeyOrFn, headerName?)`: Injects `X-API-Key` (or custom header).
- `createDefaultHeadersInterceptor(headers)`: Sets headers only if not already present.
- `createLoggingInterceptor(logger, { logHeaders?, redactedHeaders? })`: Logs request/response/error events with automatic header redaction.

---

## 3. Circuit Breaker (`@co-company/http/circuit-breaker`)

Protects downstream services with a 3-state machine (`closed` → `open` → `half-open`) using sliding TC39 `Temporal` failure windows, configurable cooldown, per-host or per-route policies, and structured `@co-company/logger` telemetry.

```ts
import { createHttpClient, CircuitBreakerOpenError } from '@co-company/http';
import { createLogger } from '@co-company/logger';

const logger = createLogger({ service: 'gateway' });

const client = createHttpClient({
  baseUrl: 'https://payments.example.com',
  logger,
  timeoutMs: 3_000,
  retry: { maxRetries: 2, baseDelayMs: 150, jitter: true },
  circuitBreaker: {
    failureThreshold: 5,       // open after 5 failures within windowMs
    windowMs: 30_000,          // sliding Temporal window (30s)
    cooldownMs: 15_000,        // stay open for 15s before half-open probe
    halfOpenMaxSuccesses: 2,   // close after 2 consecutive half-open successes
    scope: 'host',             // 'host' | 'route' | custom keyResolver
    rules: [
      {
        match: /\/charges$/,
        failureThreshold: 3,
        cooldownMs: 20_000,
      },
    ],
    onEvent: (event) => {
      // event.type: 'state-change' | 'failure-recorded' | 'success-recorded' | 'rejected'
    },
  },
});

try {
  await client.post('/charges', { amount: 500 }, { idempotencyKey: 'chg-1' });
} catch (err) {
  if (err instanceof CircuitBreakerOpenError) {
    // Fast-fail: err.circuitKey, err.retryAfterMs
  }
}
```

---

## 4. OAuth2 `client_credentials` (`@co-company/http/oauth2`)

Automatically fetches, caches (using `Temporal.Instant` expiry with safety skew), deduplicates concurrent refreshes, and retries once on `401 Unauthorized`:

```ts
import { createHttpClient } from '@co-company/http';
import { createOAuth2ClientCredentialsInterceptor } from '@co-company/http/oauth2';

const m2mClient = createHttpClient({
  baseUrl: 'https://internal.co-company.example/api',
  interceptors: [
    createOAuth2ClientCredentialsInterceptor({
      tokenUrl: 'https://auth.co-company.example/oauth/token',
      clientId: process.env.OAUTH_CLIENT_ID!,
      clientSecret: process.env.OAUTH_CLIENT_SECRET!,
      scope: 'streams:read streams:write',
    }),
  ],
});
```

---

## 5. Typed Error Hierarchy (`@co-company/http/errors`)

| Error Class | When Thrown | Key Properties |
| --- | --- | --- |
| `HttpError` | Non-2xx HTTP status after retries | `status`, `statusText`, `headers`, `responseBody`, `correlationId`, `attempt`, `url`, `method` |
| `HttpTimeoutError` | Request exceeded `timeoutMs` | `timeoutMs`, `correlationId`, `attempt`, `url`, `method` |
| `HttpAbortError` | Caller aborted `AbortSignal` | `correlationId`, `attempt`, `cause` |
| `HttpNetworkError` | DNS/socket/TLS failure | `correlationId`, `attempt`, `cause` |
| `CircuitBreakerOpenError` | Request rejected while circuit is `open` | `circuitKey`, `retryAfterMs`, `correlationId` |

---

## 6. Framework Adapters (Verified E2E)

### Angular (`>=22.0.0 <24.0.0`)
```ts
import { provideCoHttpClient, CO_HTTP_CLIENT_TOKEN } from '@co-company/http/angular';

export const appConfig = {
  providers: [
    provideCoHttpClient({ baseUrl: 'https://api.example.com', timeoutMs: 10_000 }),
  ],
};
```

### Express
```ts
import express from 'express';
import { createExpressHttpMiddleware } from '@co-company/http/express';

const app = express();
app.use(createExpressHttpMiddleware({ baseUrl: 'https://upstream.example.com' }));
// Downstream handlers read `res.locals.httpClient` with automatic correlation ID propagation
```

### NestJS
```ts
import { Module } from '@nestjs/common';
import { CO_HTTP_CLIENT_TOKEN, createNestHttpClientProvider } from '@co-company/http/nestjs';

@Module({
  providers: [createNestHttpClientProvider({ baseUrl: 'https://upstream.example.com' })],
  exports: [CO_HTTP_CLIENT_TOKEN],
})
export class HttpIntegrationModule {}
```

### Fastify, Hono & Koa
```ts
import { createFastifyHttpPlugin } from '@co-company/http/fastify';
import { createHonoHttpMiddleware } from '@co-company/http/hono';
import { createKoaHttpMiddleware } from '@co-company/http/koa';
```

---

## Detailed Documentation (`docs/`)

Every module and framework adapter has a dedicated bilingual API guide with complete type/interface/class/function reference tables and multiple concrete examples:

| Folder | Guides |
| --- | --- |
| **`docs/core/`** | [client](./docs/core/client.md) · [types](./docs/core/types.md) · [errors](./docs/core/errors.md) |
| **`docs/resilience/`** | [retry](./docs/resilience/retry.md) · [circuit-breaker](./docs/resilience/circuit-breaker.md) |
| **`docs/pipeline/`** | [interceptors](./docs/pipeline/interceptors.md) · [oauth2](./docs/pipeline/oauth2.md) |
| **`docs/adapters/`** | [angular](./docs/adapters/angular.md) · [express](./docs/adapters/express.md) · [nestjs](./docs/adapters/nestjs.md) · [fastify](./docs/adapters/fastify.md) · [hono](./docs/adapters/hono.md) · [koa](./docs/adapters/koa.md) |

---

## Scripts

```bash
npm run check:policy     # Verify Node >= 26, Temporal-only, bilingual docs
npm run typecheck        # Strict TypeScript check
npm run lint             # ESLint (no-console: error)
npm run build            # Dual ESM + CJS + DTS build
npm test                 # Vitest unit + 6-framework E2E integration suite
npm run test:integration # Tarball & exports verification
npm run docs:api         # Generate TypeDoc HTML documentation in docs/api/
```
