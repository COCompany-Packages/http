> **Language:** **English** | [Español](./angular.es.md) · [Package README](../../README.md)

# Angular Adapter (`@co-company/http/angular`)

```ts
import {
    CO_HTTP_CLIENT_TOKEN,
    createAngularHttpClient,
    provideCoHttpClient,
    type AngularValueProvider,
    type AngularHttpProviderOptions,
} from "@co-company/http/angular";
```

## Overview & When to Use

The `@co-company/http/angular` subpath is a lightweight Dependency Injection (DI) adapter and provider factory for **Angular `>=22.0.0 <24.0.0`**. It has **zero `node:*` imports** and is compatible with both **browser** and **SSR** environments.

> **Module scope:** This subpath exports **DI tokens, types, and provider factories only**. It does **not** define any Angular components, directives, pipes, form controls, projected `ng-content` slots, or `--co-*` CSS custom properties.

Use this adapter when you want to:

- Register a shared `HttpClient` instance in `bootstrapApplication(...)` or standalone `Injector.create(...)` using `provideCoHttpClient(...)`.
- Safely wire DI providers **before** `configureHttpClient(...)` runs at startup — `createAngularHttpClient(...)` returns a dynamic `HttpClient` proxy until the global client is configured, avoiding frozen unconfigured instances.
- Reuse a single Fetch-based HTTP pipeline (interceptors, OAuth2, retries, circuit breakers, correlation IDs) across Angular services and server-side rendering without depending on XHR or Zone.js.

## API Reference

### Constants / DI Tokens

| Name | Type | Value | Description |
| --- | --- | --- | --- |
| `CO_HTTP_CLIENT_TOKEN` | `symbol` | `Symbol.for("@co-company/http/angular")` | Global registry symbol key used to register and inject `HttpClient` in Angular DI (`>=22.0.0 <24.0.0`). Because it uses `Symbol.for(...)`, the token matches across bundles/chunks referencing the same key. |

### Interfaces

#### `AngularValueProvider<T>`

Minimal structural value provider shape compatible with Angular's `StaticProvider` / `ValueProvider` (`bootstrapApplication` and `Injector.create`).

| Property | Type | Description |
| --- | --- | --- |
| `provide` | `symbol` | DI token key (`CO_HTTP_CLIENT_TOKEN`). |
| `useValue` | `T` | Provided value (`HttpClient` instance or lazy proxy). |

#### `AngularHttpProviderOptions`

Extends `HttpClientOptions` (from `@co-company/http/types`) with an optional pre-built client instance.

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Reuse an existing pre-configured `HttpClient` instance (bypasses global client lookup and lazy proxy wrapping). |
| `baseUrl` | `string \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Prepended to relative request paths. |
| `timeoutMs` | `number \| undefined` | `10000` | Inherited from `HttpClientOptions`. Default request timeout in milliseconds. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Default headers merged into every request. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Default retry policy | Inherited from `HttpClientOptions`. Retry settings or `false` to disable retries. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Optional circuit breaker instance or config. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Inherited from `HttpClientOptions`. Header name for correlation ID propagation. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` | Inherited from `HttpClientOptions`. Custom correlation ID generator. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Ordered list of interceptors. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Inherited from `HttpClientOptions`. Optional structured logger. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Inherited from `HttpClientOptions`. Custom Fetch API implementation (useful for SSR or tests). |

### Functions

#### `createAngularHttpClient(options?)`

Creates a browser/SSR-compatible `HttpClient` for Angular >= 22 applications.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | `AngularHttpProviderOptions` | `{}` | Optional pre-existing `client` or `HttpClientOptions` overrides. |

**Returns:** `HttpClient`.

**Resolution & lazy proxy behavior** (backed by internal helpers in `src/adapters/shared.ts`):

1. If `options.client` is supplied, returns that exact `HttpClient` directly.
2. If `configureHttpClient(...)` has already been called (`isHttpClientConfigured()` is `true`), resolves and returns the configured global `HttpClient` (or `getHttpClient().extend(overrides)` when overrides were passed) directly.
3. Otherwise (when called before `configureHttpClient(...)`), returns a dynamic `Proxy` whose target is `Object.create(HttpClient.prototype)` (`instanceof HttpClient` remains `true`). Every property/method access calls the lazy resolver and binds functions to the active client:
   - With **no overrides**: delegates dynamically to `getHttpClient()`.
   - With **overrides**: creates a standalone client from `overrides` until `configureHttpClient(...)` is called; once `configureHttpClient(...)` is called (or replaced), caches and delegates to `currentGlobal.extend(overrides)`.

#### `provideCoHttpClient(options?)`

Returns an Angular DI provider tuple registering the result of `createAngularHttpClient(options)` under `CO_HTTP_CLIENT_TOKEN`.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | `AngularHttpProviderOptions` | `{}` | Optional pre-existing `client` or `HttpClientOptions` overrides. |

**Returns:** `readonly [AngularValueProvider<HttpClient>]` — specifically `[{ provide: CO_HTTP_CLIENT_TOKEN, useValue: createAngularHttpClient(options) }] as const`.

## SSR & Zoneless Notes

- **Zero `node:*` imports:** Safe to bundle in Angular browser builds, Vite/esbuild dev servers, and `@angular/ssr` server bundles.
- **Zoneless & Signals ready:** Uses standard `fetch()` and `Promise` APIs rather than Angular's XHR-based `HttpClient`, so it works cleanly in zoneless Angular 22+ applications (`provideZonelessChangeDetection()`) when paired with `signal(...)` or `resource(...)`.
- **SSR `fetchImpl`:** On the server, you can pass a request-aware or mock `fetchImpl` via `provideCoHttpClient({ fetchImpl })` or `configureHttpClient({ fetchImpl })`.
- **Deferred global config:** Calling `provideCoHttpClient()` inside `appConfig.providers` before `configureHttpClient(...)` runs in `main.ts` or an app initializer works without losing base URL, interceptors, or logger settings.

## Examples

### Quick Start: `bootstrapApplication` + Signal-Based Service

```ts
// app.config.ts
import type { ApplicationConfig } from "@angular/core";
import { provideCoHttpClient } from "@co-company/http/angular";
import { createDefaultHeadersInterceptor } from "@co-company/http/interceptors";

export const appConfig: ApplicationConfig = {
    providers: [
        provideCoHttpClient({
            baseUrl: "https://api.example.org",
            timeoutMs: 8000,
            interceptors: [
                createDefaultHeadersInterceptor({ "X-App-Platform": "angular-web" }),
            ],
        }),
    ],
};
```

```ts
// invoices.service.ts
import { inject, Injectable, signal } from "@angular/core";
import { CO_HTTP_CLIENT_TOKEN } from "@co-company/http/angular";
import type { HttpClient } from "@co-company/http";

export interface InvoiceSummary {
    readonly id: string;
    readonly issuedDate: string; // ISO-8601 PlainDate string, e.g. "2026-12-31"
    readonly totalCents: number;
}

@Injectable({ providedIn: "root" })
export class InvoicesService {
    private readonly http = inject<HttpClient>(CO_HTTP_CLIENT_TOKEN);

    readonly invoices = signal<readonly InvoiceSummary[]>([]);
    readonly lastSyncedAt = signal<Temporal.Instant | null>(null);

    async refresh(): Promise<void> {
        const data = await this.http.get<readonly InvoiceSummary[]>("/v1/invoices");
        this.invoices.set(data);
        this.lastSyncedAt.set(Temporal.Now.instant());
    }
}
```

### Variant 1: Deferred Configuration with `configureHttpClient`

```ts
// app.config.ts — registered before configureHttpClient() runs
import type { ApplicationConfig } from "@angular/core";
import { provideCoHttpClient } from "@co-company/http/angular";

export const appConfig: ApplicationConfig = {
    providers: [
        // Returns a lazy HttpClient proxy until configureHttpClient() is invoked
        provideCoHttpClient({
            defaultHeaders: { "X-Feature-Scope": "portal" },
        }),
    ],
};
```

```ts
// main.ts — global configuration loaded at startup (e.g. from runtime config)
import { bootstrapApplication } from "@angular/platform-browser";
import { configureHttpClient } from "@co-company/http";
import { createBearerAuthInterceptor } from "@co-company/http/interceptors";
import { AppComponent } from "./app.component.js";
import { appConfig } from "./app.config.js";

configureHttpClient({
    baseUrl: "https://portal-api.example.org",
    interceptors: [
        createBearerAuthInterceptor(() => sessionStorage.getItem("access_token") ?? ""),
    ],
});

await bootstrapApplication(AppComponent, appConfig);
```

### Variant 2: Passing a Pre-Configured `HttpClient` Instance

```ts
import { Injector } from "@angular/core";
import { createHttpClient } from "@co-company/http";
import {
    CO_HTTP_CLIENT_TOKEN,
    provideCoHttpClient,
} from "@co-company/http/angular";
import { createApiKeyInterceptor } from "@co-company/http/interceptors";

const analyticsClient = createHttpClient({
    baseUrl: "https://analytics.example.org",
    retry: { maxRetries: 1, baseDelayMs: 150 },
    interceptors: [createApiKeyInterceptor(() => "public-client-key", "X-Analytics-Key")],
});

const injector = Injector.create({
    providers: [provideCoHttpClient({ client: analyticsClient })],
});

const resolved = injector.get(CO_HTTP_CLIENT_TOKEN);
console.log(resolved === analyticsClient); // true
```

### Variant 3: Standalone Factory Usage & Error Handling in Unit Tests

```ts
import { resetHttpClient } from "@co-company/http";
import { isHttpError, isHttpTimeoutError } from "@co-company/http/errors";
import { createAngularHttpClient } from "@co-company/http/angular";

resetHttpClient();

const client = createAngularHttpClient({
    baseUrl: "https://test.local",
    timeoutMs: 1000,
    fetchImpl: async () =>
        new Response(JSON.stringify({ message: "Service unavailable" }), {
            status: 503,
            statusText: "Service Unavailable",
            headers: { "Content-Type": "application/json" },
        }),
    retry: false,
});

try {
    await client.get("/health");
} catch (error) {
    if (isHttpTimeoutError(error)) {
        console.error(`Timed out after ${error.timeoutMs}ms`);
    } else if (isHttpError(error)) {
        console.error(`HTTP ${error.status} at ${error.timestamp.toString()}:`, error.responseBody);
    }
}
```
