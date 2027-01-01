> **Language:** **English** | [Español](./nestjs.es.md) · [Package README](../../README.md)

# NestJS Adapter (`@co-company/http/nestjs`)

```ts
import {
  CO_HTTP_CLIENT_TOKEN,
  CoHttpNestModule,
  createNestHttpMiddleware,
  createNestHttpProvider,
  type NestDynamicModuleLike,
  type NestHttpModuleOptions,
  type NestValueProvider,
} from '@co-company/http/nestjs';
```

## Overview & When to Use

The `@co-company/http/nestjs` adapter integrates `@co-company/http` with NestJS dependency injection and HTTP middleware without adding `@nestjs/common` as a runtime dependency.

- **Use `CoHttpNestModule.forRoot()`** to register a shared `HttpClient` as a global (or module-scoped) NestJS dynamic module injectable via `CO_HTTP_CLIENT_TOKEN`.
- **Use `createNestHttpProvider()`** when you prefer registering a standalone value provider inside an existing `@Module({ providers: [...] })` declaration.
- **Use `createNestHttpMiddleware()`** in `NestModule.configure()` (with Express-based NestJS platforms) to propagate incoming correlation headers and attach a request-scoped `req.http` client sharing your base client's circuit breaker and configuration.

### Compatibility & Runtime Notes

- **Peer dependency (`package.json`):** `@nestjs/common` `>=10.0.0 <13.0.0` (optional; not required at runtime). The structural JSDoc in `nestjs.ts` references `>=10 <12`, and the integration test suite verifies NestJS 12 end-to-end.
- **Runtime:** `Node.js >= 26.0.0` (native TC39 `Temporal` and Fetch API).
- **Zero runtime framework coupling:** Exported types (`NestValueProvider`, `NestDynamicModuleLike`) are structural interfaces compatible with NestJS without importing `@nestjs/common`.

---

## API Reference

### Exported Symbols Summary

| Symbol | Kind | Signature / Value | Description |
| --- | --- | --- | --- |
| `CO_HTTP_CLIENT_TOKEN` | `const` | `Symbol.for("@co-company/http/client")` | NestJS DI injection token for injecting `HttpClient`. |
| `NestValueProvider<T>` | `interface` | `{ readonly provide: symbol; readonly useValue: T }` | Structural NestJS value provider object. |
| `NestDynamicModuleLike` | `interface` | `{ readonly module: unknown; readonly global?: boolean; readonly providers: readonly NestValueProvider<HttpClient>[]; readonly exports: readonly symbol[] }` | Structural NestJS dynamic module returned by `CoHttpNestModule.forRoot()`. |
| `NestHttpModuleOptions` | `interface` | `extends HttpClientOptions` + `client?`, `isGlobal?` | Configuration options for `CoHttpNestModule.forRoot()` and `createNestHttpProvider()`. |
| `CoHttpNestModule` | `class` | `static forRoot(options?: NestHttpModuleOptions): NestDynamicModuleLike` | Dynamic module helper registering and exporting `CO_HTTP_CLIENT_TOKEN`. |
| `createNestHttpProvider` | `function` | `(options?: NestHttpModuleOptions) => NestValueProvider<HttpClient>` | Creates a standalone NestJS value provider for `CO_HTTP_CLIENT_TOKEN`. |
| `createNestHttpMiddleware` | `function` | `(options?: ExpressHttpAdapterOptions) => (req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void` | Creates Express-compatible NestJS middleware attaching correlation-scoped `req.http` and `req.correlationId`. |

### `CO_HTTP_CLIENT_TOKEN`

| Property | Value |
| --- | --- |
| Type | `symbol` |
| Definition | `Symbol.for("@co-company/http/client")` |

Because it uses `Symbol.for(...)`, the token is resolved from the global symbol registry across module boundaries and duplicate package instances.

### `NestValueProvider<T>`

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `provide` | `symbol` | Yes | Injection token (`CO_HTTP_CLIENT_TOKEN`). |
| `useValue` | `T` | Yes | Provided value (an `HttpClient` instance or lazy proxy). |

### `NestDynamicModuleLike`

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `module` | `unknown` | Yes | Module class reference (`CoHttpNestModule`). |
| `global` | `boolean \| undefined` | No | Whether the dynamic module is registered globally in NestJS. |
| `providers` | `readonly NestValueProvider<HttpClient>[]` | Yes | Single-element array containing `{ provide: CO_HTTP_CLIENT_TOKEN, useValue: client }`. |
| `exports` | `readonly symbol[]` | Yes | `[CO_HTTP_CLIENT_TOKEN]`. |

### `NestHttpModuleOptions`

Extends `HttpClientOptions` from `@co-company/http/types`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Reuse an existing `HttpClient` instance instead of resolving/creating one. |
| `isGlobal` | `boolean \| undefined` | `true` | Register the dynamic module globally in NestJS (`global: options.isGlobal ?? true`). |
| `baseUrl` | `string \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Base URL prepended to relative paths. |
| `timeoutMs` | `number \| undefined` | `10000` | Inherited from `HttpClientOptions`. Default request timeout in milliseconds. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Headers merged into every request. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Enabled (default policy) | Inherited from `HttpClientOptions`. Retry configuration or `false` to disable retries. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Circuit breaker instance/config composed with timeouts and retries. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Inherited from `HttpClientOptions`. Outgoing correlation ID header name. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` | Inherited from `HttpClientOptions`. Custom correlation ID generator. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Ordered list of interceptors. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Optional structural logger (attaches logging interceptor). |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Inherited from `HttpClientOptions`. Custom Fetch implementation. |

### `CoHttpNestModule.forRoot(options?)`

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | `NestHttpModuleOptions` | `{}` | Module and client configuration options. |

**Returns:** `NestDynamicModuleLike` — `{ module: CoHttpNestModule, global: options.isGlobal ?? true, providers: [{ provide: CO_HTTP_CLIENT_TOKEN, useValue: client }], exports: [CO_HTTP_CLIENT_TOKEN] }`.

### `createNestHttpProvider(options?)`

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | `NestHttpModuleOptions` | `{}` | Client configuration options (`isGlobal` is ignored by the standalone provider helper). |

**Returns:** `NestValueProvider<HttpClient>` — `{ provide: CO_HTTP_CLIENT_TOKEN, useValue: resolveNestClient(options) }`.

### `createNestHttpMiddleware(options?)`

Delegates directly to `createExpressHttpMiddleware(options)` from `@co-company/http/express`.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | `ExpressHttpAdapterOptions` | `{}` | Accepts `HttpClientOptions`, `client?: HttpClient`, `correlationHeader?: string` (default `"X-Correlation-Id"`), and `validateUuid?: boolean` (default `false`). |

**Returns:** `(req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void`

**Middleware runtime behavior:**
1. Resolves the base `HttpClient` lazily on each request.
2. Reads the incoming correlation header case-insensitively from `req.headers` (first non-empty trimmed element if `string[]`).
3. Validates the ID against `/^[A-Za-z0-9._:/-]{1,128}$/` (and UUID v1–v5/any-version hex format `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i` when `validateUuid: true`). Generates a new ID via `crypto.randomUUID()` (with `crypto.getRandomValues()` and Temporal-seeded fallbacks) when missing or invalid.
4. Assigns `req.correlationId = correlationId`.
5. Calls `res.setHeader?.(headerName, correlationId)`.
6. Attaches `req.http = baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: headerName })`, preserving the parent circuit breaker and configuration.
7. Calls `next()`.

### Lazy Client Resolution & Error Behavior

- **Lazy resolution (`resolveNestClient`):** If `options.client` is passed or `isHttpClientConfigured()` is already `true` when `forRoot()` / `createNestHttpProvider()` is called, the client is resolved immediately. Otherwise, a dynamic `Proxy` around `HttpClient.prototype` is returned so that calling `configureHttpClient(...)` later during bootstrap is automatically picked up on the first method/property access.
- **Thrown errors:** None of the exported adapter helpers (`CoHttpNestModule.forRoot`, `createNestHttpProvider`, `createNestHttpMiddleware`) throw synchronously on registration. Outbound requests made through the injected or middleware-attached `HttpClient` reject with `@co-company/http/errors` classes (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`).

---

## Examples

### 1. Quick Start — Global Dynamic Module & Controller Injection

```ts
// app.module.ts
import { Module } from '@nestjs/common';
import { CoHttpNestModule } from '@co-company/http/nestjs';
import { OrdersController } from './orders.controller.js';

@Module({
  imports: [
    CoHttpNestModule.forRoot({
      baseUrl: 'https://orders.internal.example/v1',
      timeoutMs: 8_000,
      defaultHeaders: { 'X-Service': 'gateway-api' },
    }),
  ],
  controllers: [OrdersController],
})
export class AppModule {}
```

```ts
// orders.controller.ts
import { Controller, Get, Inject, Param } from '@nestjs/common';
import type { HttpClient } from '@co-company/http';
import { CO_HTTP_CLIENT_TOKEN } from '@co-company/http/nestjs';

interface OrderSummary {
  id: string;
  status: string;
  fetchedAt: string;
}

@Controller('orders')
export class OrdersController {
  constructor(@Inject(CO_HTTP_CLIENT_TOKEN) private readonly http: HttpClient) {}

  @Get(':id')
  async getOrder(@Param('id') id: string): Promise<OrderSummary> {
    const order = await this.http.get<{ id: string; status: string }>(`/orders/${id}`);
    return {
      ...order,
      fetchedAt: Temporal.Now.instant().toString(),
    };
  }
}
```

### 2. Standalone Value Provider (`createNestHttpProvider`) & Scoped Module

Use `createNestHttpProvider()` when you want to register the client inside a feature module without making it global, or reuse an existing configured `HttpClient` instance.

```ts
// billing-http.module.ts
import { Module } from '@nestjs/common';
import { createHttpClient } from '@co-company/http';
import {
  CO_HTTP_CLIENT_TOKEN,
  createNestHttpProvider,
} from '@co-company/http/nestjs';

const billingClient = createHttpClient({
  baseUrl: 'https://billing.internal.example/v2',
  timeoutMs: 12_000,
  retry: { maxRetries: 3, baseDelayMs: 250, jitter: true },
});

@Module({
  providers: [
    // Reuses billingClient without modifying or reading global configureHttpClient state
    createNestHttpProvider({ client: billingClient }),
  ],
  exports: [CO_HTTP_CLIENT_TOKEN],
})
export class BillingHttpModule {}
```

You can also achieve module scoping with `CoHttpNestModule.forRoot({ isGlobal: false, baseUrl: '...' })`.

### 3. Request-Scoped Correlation Middleware (`createNestHttpMiddleware`)

Attach correlation-scoped `req.http` instances to every Express-backed NestJS request so outbound calls automatically echo the validated correlation ID and share circuit breakers.

```ts
// app.module.ts
import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { createNestHttpMiddleware } from '@co-company/http/nestjs';
import { CheckoutController } from './checkout.controller.js';

@Module({
  controllers: [CheckoutController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(
        createNestHttpMiddleware({
          baseUrl: 'https://payments.internal.example/v1',
          correlationHeader: 'X-Request-Id',
          validateUuid: true, // replaces non-UUID headers with a fresh UUID
        }),
      )
      .forRoutes('*');
  }
}
```

```ts
// checkout.controller.ts
import { Controller, Post, Req } from '@nestjs/common';
import type { HttpClient } from '@co-company/http';

interface RequestWithHttp {
  http: HttpClient;
  correlationId?: string;
}

@Controller('checkout')
export class CheckoutController {
  @Post()
  async submit(@Req() req: RequestWithHttp) {
    // req.http automatically sends the validated X-Request-Id header upstream
    const receipt = await req.http.post<{ receiptId: string }>(
      '/charges',
      {
        amountCents: 4_500,
        requestedAt: Temporal.Now.instant().toString(),
      },
      { idempotencyKey: req.correlationId },
    );

    return {
      receiptId: receipt.receiptId,
      correlationId: req.correlationId,
    };
  }
}
```

### 4. Deferred Global Configuration & Error Handling

When `CoHttpNestModule.forRoot()` is evaluated before `configureHttpClient()`, the returned proxy automatically delegates to the global client once configured at bootstrap.

```ts
// main.ts
import { NestFactory } from '@nestjs/core';
import { configureHttpClient } from '@co-company/http';
import { AppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
  configureHttpClient({
    baseUrl: 'https://api.internal.example',
    timeoutMs: 6_000,
    circuitBreaker: {
      failureThreshold: 5,
      windowMs: 30_000,
      cooldownMs: 15_000,
    },
  });

  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}

void bootstrap();
```

```ts
// inventory.service.ts
import {
  BadGatewayException,
  GatewayTimeoutException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  CircuitBreakerOpenError,
  HttpError,
  HttpTimeoutError,
  type HttpClient,
} from '@co-company/http';
import { CO_HTTP_CLIENT_TOKEN } from '@co-company/http/nestjs';

@Injectable()
export class InventoryService {
  constructor(@Inject(CO_HTTP_CLIENT_TOKEN) private readonly http: HttpClient) {}

  async getStock(sku: string): Promise<{ sku: string; available: number; checkedAt: string }> {
    try {
      const stock = await this.http.get<{ sku: string; available: number }>(`/stock/${sku}`);
      return { ...stock, checkedAt: Temporal.Now.instant().toString() };
    } catch (error) {
      if (error instanceof CircuitBreakerOpenError) {
        throw new ServiceUnavailableException(
          `Inventory upstream paused; retry after ${error.retryAfterMs}ms`,
        );
      }
      if (error instanceof HttpTimeoutError) {
        throw new GatewayTimeoutException(`Inventory timeout after ${error.timeoutMs}ms`);
      }
      if (error instanceof HttpError) {
        throw new BadGatewayException(`Inventory returned HTTP ${error.status}`);
      }
      throw error;
    }
  }
}
```
