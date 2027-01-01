# `@co-company/http`

> **Idioma:** [English](./README.md) | **Español**

Cliente HTTP en TypeScript para **C. O. Company** basado en Fetch, sin dependencias de runtime y **nativo en TC39 Temporal API**, con reintentos conscientes de idempotencia (backoff exponencial + *jitter*), **Circuit Breaker** de 3 estados, sistema extensible de **interceptores personalizados**, gestión OAuth2 `client_credentials`, errores tipados y adaptadores verificados para **Angular `>=22 <24`, Express, NestJS, Fastify, Hono y Koa**.

---

## Instalación

```bash
npm install @co-company/http
```

Peer dependencies opcionales (instala únicamente las que utilice tu proyecto):
- `@co-company/logger` — telemetría estructurada de peticiones y eventos del circuit breaker.
- `@angular/core` y `@angular/common` (`>=22.0.0 <24.0.0`), `express`, `@nestjs/common`, `fastify`, `hono`, `koa`.

**Requisito de entorno:** `Node.js >= 26.0.0` (con `Temporal` y Fetch nativos).

---

## Puntos de entrada (Subpath Exports)

| Subruta | Contenido |
| --- | --- |
| `@co-company/http` | API pública completa (`http`, `configureHttpClient`, `getHttpClient`, `isHttpClientConfigured`, `resetHttpClient`, `createHttpClient`, `HttpClient`, interceptores, circuit breaker, retry, OAuth2, errores, tipos) |
| `@co-company/http/client` | `HttpClient`, `createHttpClient`, `http`, `configureHttpClient`, `getHttpClient`, `isHttpClientConfigured`, `resetHttpClient` |
| `@co-company/http/interceptors` | Constructores de interceptores propios (`createInterceptor`, `createRequestInterceptor`, `createResponseInterceptor`, `createErrorInterceptor`, `composeInterceptors`, `matchesInterceptor`) + interceptores incluidos (`createBearerAuthInterceptor`, `createApiKeyInterceptor`, `createDefaultHeadersInterceptor`, `createLoggingInterceptor`) |
| `@co-company/http/circuit-breaker` | `CircuitBreaker`, `createCircuitBreaker`, `CircuitState`, `CircuitBreakerPolicy`, `CircuitBreakerEvent` |
| `@co-company/http/retry` | `normalizeRetryPolicy`, `computeBackoffDelayMs`, `parseRetryAfterMs`, `shouldRetryAttempt` |
| `@co-company/http/oauth2` | `OAuth2TokenManager`, `createOAuth2ClientCredentialsInterceptor` |
| `@co-company/http/errors` | `HttpClientError`, `HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`, `isHttpError` |
| `@co-company/http/angular` | Proveedor DI para Angular (`CO_HTTP_CLIENT_TOKEN`, `provideCoHttpClient`, `createCoAngularHttpInterceptor`) |
| `@co-company/http/express` | Middleware para Express (`createExpressHttpMiddleware`) |
| `@co-company/http/nestjs` | Proveedor DI para NestJS (`CO_HTTP_CLIENT_TOKEN`, `createNestHttpClientProvider`) |
| `@co-company/http/fastify` | Plugin para Fastify (`createFastifyHttpPlugin`) |
| `@co-company/http/hono` | Middleware para Hono (`createHonoHttpMiddleware`) |
| `@co-company/http/koa` | Middleware para Koa (`createKoaHttpMiddleware`) |

---

## 1. Inicio rápido (`HttpClient` y `createHttpClient`)

```ts
import { createHttpClient } from '@co-company/http';
import { createLogger } from '@co-company/logger';

const logger = createLogger({ service: 'orders-service' });

const api = createHttpClient({
  baseUrl: 'https://api.example.com/v1',
  timeoutMs: 8_000,
  defaultHeaders: { 'X-Client-Name': 'orders-service' },
  logger, // agrega automáticamente logging seguro con redacción de Authorization / Cookie / X-API-Key
  retry: {
    maxRetries: 3,
    baseDelayMs: 200,
    maxDelayMs: 5_000,
    jitter: true,
    respectRetryAfter: true,
  },
});

// Los métodos cortos devuelven directamente `T`:
const users = await api.get<User[]>('/users', { query: { active: true, page: 1 } });
const created = await api.post<Order>(
  '/orders',
  { itemId: 'sku-1', qty: 2 },
  { idempotencyKey: 'ord-2026-0001' }, // habilita reintentos seguros en POST
);

// `requestWithMeta` entrega metadatos completos (status, headers, durationMs, correlationId, attempts):
const metaRes = await api.requestWithMeta<Order>({
  method: 'GET',
  path: '/orders/123',
  parse: (raw) => OrderSchema.parse(raw), // compatible con Zod o cualquier validador en runtime
});
```

### Cliente global de aplicación (`configureHttpClient` y `http`)
Configura un único `HttpClient` una sola vez en el arranque (`root.ts` / `main.ts`) con `baseUrl`, `defaultHeaders`, `interceptors`, `retry`, `circuitBreaker` y `logger`, e importa `http` directamente desde cualquier archivo de tu API. Las instancias creadas con `createHttpClient(...)` o `new HttpClient(...)` siguen siendo 100 % independientes; los adaptadores (`express`, `fastify`, `koa`, `hono`, `nestjs`, `angular`) reutilizan automáticamente el cliente global si no pasas `client` explícito.

```ts
// root.ts (una sola vez al iniciar)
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

// cualquier-servicio.ts (puedes importar `http` arriba del archivo aunque configureHttpClient corra después)
import { http } from '@co-company/http';

const users = await http.get<User[]>('/users');
```

### Extender un cliente (`client.extend()`)
Crea clientes derivados heredando configuración base, headers por defecto e interceptores activos:

```ts
const billingApi = api.extend({
  baseUrl: 'https://billing.example.com',
  timeoutMs: 15_000,
  defaultHeaders: { 'X-Service-Scope': 'billing' },
});
```

---

## 2. Creación de interceptores propios (Request, Response y Error)

Los usuarios pueden construir sus propios interceptores con tipado estricto, filtros `match` por ruta/método/host, transformación de respuestas, reemplazo o recuperación de errores y registro/eliminación dinámica.

### A. Interceptor reutilizable (`createInterceptor`)
```ts
import { createHttpClient, createInterceptor } from '@co-company/http';

const tenantInterceptor = createInterceptor({
  name: 'tenant-context',
  // Filtro opcional: string | RegExp | { methods?, url?, host? } | (ctx) => boolean
  match: { methods: ['POST', 'PUT', 'PATCH'], url: /^https:\/\/api\.example\.com\/v1\// },
  onRequest(ctx) {
    ctx.headers['X-Tenant-Id'] = 'co-enterprise';
    ctx.meta.startedBy = 'tenant-interceptor';
  },
  onResponse(res, ctx) {
    // Opcionalmente devuelve un HttpResponse modificado
    return { ...res, data: res.data };
  },
  onError(error, ctx) {
    // Opcionalmente devuelve { retry: true }, { replaceError } o { fallbackResponse }
    return undefined;
  },
});

const api = createHttpClient({
  baseUrl: 'https://api.example.com/v1',
  interceptors: [tenantInterceptor],
});
```

### B. Registro y eliminación dinámica (`client.use()`, `useRequest()`, `useResponse()`, `useError()`)
Cada método devuelve una función `eject()` para desregistrar el interceptor cuando ya no haga falta, o bien puedes removerlo por nombre con `client.removeInterceptor('nombre')`:

```ts
// 1. Inyectar un header dinámico en cada petición
const ejectTrace = api.useRequest(
  (ctx) => {
    ctx.headers['X-Request-Origin'] = 'checkout-ui';
  },
  { name: 'origin-header' },
);

// 2. Desempaquetar un sobre `{ data: T }` en todas las respuestas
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

// 3. Recuperarse de un 503 con respuesta de respaldo en `/catalog`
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

// 4. Traducir errores HTTP a errores de dominio
api.useError(
  (error) => {
    if (isHttpError(error) && error.status === 402) {
      return { replaceError: new Error('Pago requerido para este espacio de trabajo') };
    }
    return undefined;
  },
  { name: 'payment-error-mapper', match: '/billing' },
);

// Quitar interceptores en tiempo de ejecución:
ejectTrace();
api.removeInterceptor('unwrap-envelope');
```

### C. Componer varios interceptores (`composeInterceptors`)
Agrupa múltiples interceptores en una sola unidad reutilizable:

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
    // inspeccionar métricas de respuesta
  }),
]);

api.use(auditBundle);
```

### D. Interceptores incluidos
- `createBearerAuthInterceptor(getToken, { headerName?, scheme? })`: Inyecta `Authorization: Bearer <token>` dinámico.
- `createApiKeyInterceptor(apiKeyOrFn, headerName?)`: Inyecta `X-API-Key` (o un header personalizado).
- `createDefaultHeadersInterceptor(headers)`: Aplica headers solo si no fueron definidos en la petición.
- `createLoggingInterceptor(logger, { logHeaders?, redactedHeaders? })`: Registra inicio, resultado y errores redactando headers sensibles.

---

## 3. Circuit Breaker (`@co-company/http/circuit-breaker`)

Protege servicios remotos con una máquina de 3 estados (`closed` → `open` → `half-open`), ventana deslizante `Temporal`, enfriamiento (*cooldown*), políticas por host o por ruta y eventos observables vía `@co-company/logger`.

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
    failureThreshold: 5,       // abre tras 5 fallos dentro de windowMs
    windowMs: 30_000,          // ventana deslizante Temporal (30s)
    cooldownMs: 15_000,        // espera 15s antes de probar en half-open
    halfOpenMaxSuccesses: 2,   // cierra tras 2 éxitos consecutivos en half-open
    scope: 'host',             // 'host' | 'route' | keyResolver personalizado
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
    // Fallo rápido: err.circuitKey, err.retryAfterMs
  }
}
```

---

## 4. OAuth2 `client_credentials` (`@co-company/http/oauth2`)

Obtiene, cachea (calculando expiración con `Temporal.Instant`), deduplica refrescos concurrentes y reintenta automáticamente una vez ante `401 Unauthorized`:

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

## 5. Jerarquía de errores tipados (`@co-company/http/errors`)

| Clase de error | Cuándo se lanza | Propiedades clave |
| --- | --- | --- |
| `HttpError` | Estado HTTP no 2xx tras agotar reintentos | `status`, `statusText`, `headers`, `responseBody`, `correlationId`, `attempt`, `url`, `method` |
| `HttpTimeoutError` | La petición superó `timeoutMs` | `timeoutMs`, `correlationId`, `attempt`, `url`, `method` |
| `HttpAbortError` | El llamador canceló su `AbortSignal` | `correlationId`, `attempt`, `cause` |
| `HttpNetworkError` | Fallo de DNS, red o TLS | `correlationId`, `attempt`, `cause` |
| `CircuitBreakerOpenError` | Rechazo inmediato con circuito en estado `open` | `circuitKey`, `retryAfterMs`, `correlationId` |

---

## 6. Adaptadores de frameworks (Verificados E2E)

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
// Los handlers acceden a `res.locals.httpClient` con propagación automática de X-Correlation-Id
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

### Fastify, Hono y Koa
```ts
import { createFastifyHttpPlugin } from '@co-company/http/fastify';
import { createHonoHttpMiddleware } from '@co-company/http/hono';
import { createKoaHttpMiddleware } from '@co-company/http/koa';
```

---

## Documentación detallada (`docs/`)

Cada módulo y adaptador de framework cuenta con una guía bilingüe dedicada con tablas completas de tipos/interfaces/clases/funciones y múltiples ejemplos concretos:

| Carpeta | Guías |
| --- | --- |
| **`docs/core/`** | [client](./docs/core/client.es.md) · [types](./docs/core/types.es.md) · [errors](./docs/core/errors.es.md) |
| **`docs/resilience/`** | [retry](./docs/resilience/retry.es.md) · [circuit-breaker](./docs/resilience/circuit-breaker.es.md) |
| **`docs/pipeline/`** | [interceptors](./docs/pipeline/interceptors.es.md) · [oauth2](./docs/pipeline/oauth2.es.md) |
| **`docs/adapters/`** | [angular](./docs/adapters/angular.es.md) · [express](./docs/adapters/express.es.md) · [nestjs](./docs/adapters/nestjs.es.md) · [fastify](./docs/adapters/fastify.es.md) · [hono](./docs/adapters/hono.es.md) · [koa](./docs/adapters/koa.es.md) |

---

## Comandos

```bash
npm run check:policy     # Verifica Node >= 26, solo Temporal y docs bilingües
npm run typecheck        # Chequeo estricto de TypeScript
npm run lint             # ESLint (no-console: error)
npm run build            # Compilación dual ESM + CJS + DTS
npm test                 # Pruebas unitarias + integración E2E en los 6 frameworks
npm run test:integration # Verificación de paquete npm y exports
npm run docs:api         # Genera documentación HTML con TypeDoc en docs/api/
```
