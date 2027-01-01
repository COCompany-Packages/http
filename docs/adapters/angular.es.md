> **Idioma:** [English](./angular.md) | **Español** · [README del paquete](../../README.es.md)

# Adaptador para Angular (`@co-company/http/angular`)

```ts
import {
    CO_HTTP_CLIENT_TOKEN,
    createAngularHttpClient,
    provideCoHttpClient,
    type AngularValueProvider,
    type AngularHttpProviderOptions,
} from "@co-company/http/angular";
```

## Resumen y cuándo usarlo

El subpath `@co-company/http/angular` es un adaptador ligero de inyección de dependencias (DI) y fábrica de proveedores para **Angular `>=22.0.0 <24.0.0`**. Tiene **cero importaciones `node:*`** y es compatible tanto con **navegador** como con **SSR**.

> **Alcance del módulo:** Este subpath exporta **únicamente tokens de DI, tipos y fábricas de proveedores**. **No** define componentes, directivas, pipes, controles de formulario, ranuras `ng-content` ni tokens CSS `--co-*`.

Usa este adaptador cuando quieras:

- Registrar una instancia compartida de `HttpClient` en `bootstrapApplication(...)` o `Injector.create(...)` mediante `provideCoHttpClient(...)`.
- Configurar proveedores de DI **antes** de que se ejecute `configureHttpClient(...)` al arranque: `createAngularHttpClient(...)` devuelve un proxy dinámico de `HttpClient` hasta que el cliente global sea configurado, evitando congelar una instancia sin configurar.
- Reutilizar el mismo pipeline Fetch (interceptores, OAuth2, reintentos, circuit breakers, correlation IDs) en servicios Angular y SSR sin depender de XHR ni de Zone.js.

## Referencia de API

### Constantes / Tokens de DI

| Nombre | Tipo | Valor | Descripción |
| --- | --- | --- | --- |
| `CO_HTTP_CLIENT_TOKEN` | `symbol` | `Symbol.for("@co-company/http/angular")` | Clave de símbolo global usada para registrar e inyectar `HttpClient` en Angular DI (`>=22.0.0 <24.0.0`). Al usar `Symbol.for(...)`, el token coincide entre bundles/chunks que referencian la misma clave. |

### Interfaces

#### `AngularValueProvider<T>`

Estructura mínima de proveedor de valor compatible con `StaticProvider` / `ValueProvider` de Angular (`bootstrapApplication` e `Injector.create`).

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `provide` | `symbol` | Token de DI (`CO_HTTP_CLIENT_TOKEN`). |
| `useValue` | `T` | Valor provisto (instancia de `HttpClient` o proxy perezoso). |

#### `AngularHttpProviderOptions`

Extiende `HttpClientOptions` (desde `@co-company/http/types`) con una instancia de cliente preconfigurada opcional.

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Reutiliza una instancia existente de `HttpClient` (omite la resolución global y el proxy perezoso). |
| `baseUrl` | `string \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Se antepone a rutas relativas. |
| `timeoutMs` | `number \| undefined` | `10000` | Heredada de `HttpClientOptions`. Timeout por defecto en milisegundos. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Encabezados por defecto mezclados en cada petición. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Política por defecto | Heredada de `HttpClientOptions`. Configuración de reintentos o `false` para deshabilitarlos. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Instancia o configuración opcional de circuit breaker. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Heredada de `HttpClientOptions`. Nombre del encabezado para propagación de correlation ID. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` | Heredada de `HttpClientOptions`. Generador personalizado de correlation ID. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Lista ordenada de interceptores. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Logger estructurado opcional. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Heredada de `HttpClientOptions`. Implementación personalizada de Fetch API (útil en SSR o pruebas). |

### Funciones

#### `createAngularHttpClient(options?)`

Crea un `HttpClient` compatible con navegador y SSR para aplicaciones Angular >= 22.

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `options` | `AngularHttpProviderOptions` | `{}` | Instancia `client` opcional u overrides de `HttpClientOptions`. |

**Retorna:** `HttpClient`.

**Resolución y comportamiento del proxy perezoso** (implementado mediante helpers internos en `src/adapters/shared.ts`):

1. Si se pasa `options.client`, devuelve esa instancia exacta directamente.
2. Si `configureHttpClient(...)` ya fue invocado (`isHttpClientConfigured()` es `true`), resuelve y devuelve directamente el `HttpClient` global (o `getHttpClient().extend(overrides)` cuando se pasan overrides).
3. En caso contrario (antes de llamar a `configureHttpClient(...)`), devuelve un `Proxy` dinámico cuyo objeto base es `Object.create(HttpClient.prototype)` (`instanceof HttpClient` sigue siendo `true`). Cada acceso a una propiedad o método ejecuta el resolvedor perezoso y enlaza (`bind`) las funciones al cliente activo:
   - **Sin overrides**: delega dinámicamente a `getHttpClient()`.
   - **Con overrides**: crea un cliente independiente con `overrides` hasta que `configureHttpClient(...)` se ejecute; una vez configurado (o reemplazado), cachea y delega a `currentGlobal.extend(overrides)`.

#### `provideCoHttpClient(options?)`

Devuelve una tupla de proveedor de Angular DI que registra el resultado de `createAngularHttpClient(options)` bajo `CO_HTTP_CLIENT_TOKEN`.

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `options` | `AngularHttpProviderOptions` | `{}` | Instancia `client` opcional u overrides de `HttpClientOptions`. |

**Retorna:** `readonly [AngularValueProvider<HttpClient>]` — exactamente `[{ provide: CO_HTTP_CLIENT_TOKEN, useValue: createAngularHttpClient(options) }] as const`.

## Notas de SSR y Zoneless

- **Cero importaciones `node:*`:** Seguro para empaquetar en builds de navegador, servidores de desarrollo Vite/esbuild y bundles `@angular/ssr`.
- **Listo para Zoneless y Signals:** Usa `fetch()` y `Promise` estándar en lugar del `HttpClient` basado en XHR de Angular, por lo que funciona sin fricción en aplicaciones Angular 22+ sin Zone.js (`provideZonelessChangeDetection()`) junto con `signal(...)` o `resource(...)`.
- **`fetchImpl` en SSR:** En el servidor puedes pasar una implementación de `fetchImpl` personalizada mediante `provideCoHttpClient({ fetchImpl })` o `configureHttpClient({ fetchImpl })`.
- **Configuración global diferida:** Llamar a `provideCoHttpClient()` dentro de `appConfig.providers` antes de `configureHttpClient(...)` funciona sin perder `baseUrl`, interceptores ni `logger`.

## Ejemplos

### Inicio rápido: `bootstrapApplication` + servicio con Signals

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
    readonly issuedDate: string; // Cadena ISO-8601 PlainDate, p. ej. "2026-12-31"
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

### Variante 1: configuración diferida con `configureHttpClient`

```ts
// app.config.ts — registrado antes de ejecutar configureHttpClient()
import type { ApplicationConfig } from "@angular/core";
import { provideCoHttpClient } from "@co-company/http/angular";

export const appConfig: ApplicationConfig = {
    providers: [
        // Devuelve un proxy perezoso de HttpClient hasta que se llame a configureHttpClient()
        provideCoHttpClient({
            defaultHeaders: { "X-Feature-Scope": "portal" },
        }),
    ],
};
```

```ts
// main.ts — configuración global cargada al inicio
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

### Variante 2: reutilizar una instancia preconfigurada de `HttpClient`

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

### Variante 3: uso de fábrica independiente y manejo de errores en pruebas unitarias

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
        console.error(`Timeout tras ${error.timeoutMs}ms`);
    } else if (isHttpError(error)) {
        console.error(`HTTP ${error.status} en ${error.timestamp.toString()}:`, error.responseBody);
    }
}
```
