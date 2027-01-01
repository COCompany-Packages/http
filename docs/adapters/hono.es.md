> **Idioma:** [English](./hono.md) | **Español** · [README del paquete](../../README.es.md)

# Adaptador de Hono (`@co-company/http/hono`)

```ts
import {
  createHonoHttpMiddleware,
  type HonoHttpAdapterOptions,
  type HonoLikeContext,
  type HonoNextFn,
} from '@co-company/http/hono';
```

## Descripción general y cuándo usarlo

El adaptador `@co-company/http/hono` ofrece un middleware compatible con estándares Web para Hono sin importaciones `node:*` y sin dependencia de ejecución en `hono`.

Usa `createHonoHttpMiddleware()` al construir APIs, BFFs o proxies en el borde con Hono (Node.js, Deno, Bun, Cloudflare Workers) para:
- Leer y validar el ID de correlación entrante mediante `c.req.header(headerName)`.
- Reenviar el ID de correlación resuelto en la respuesta con `c.header(headerName, correlationId)`.
- Guardar `"correlationId"` en el contexto de Hono mediante `c.set("correlationId", correlationId)`.
- Guardar un `HttpClient` acotado por correlación (compartiendo el circuit breaker y la configuración padre) en `c.get(contextKey)` (por defecto: `"http"`).

### Notas de compatibilidad y entorno

- **Dependencia peer (`package.json`):** `hono` `>=4.0.0 <6.0.0` (opcional; no se requiere en tiempo de ejecución). Verificado de extremo a extremo con Hono 5.
- **Entorno de ejecución:** `Node.js >= 26.0.0` o runtimes con estándares Web que soporten TC39 `Temporal` y Fetch API nativos.
- **Sin importaciones `node:*`:** Seguro para entornos edge, workers y SSR.

---

## Referencia de API

### Resumen de símbolos exportados

| Símbolo | Tipo | Firma | Descripción |
| --- | --- | --- | --- |
| `HonoLikeContext` | `interface` | `{ req: { header(name: string): string \| undefined }; header(name: string, value: string): void; set(key: string, value: unknown): void }` | Forma estructural mínima del contexto de Hono. |
| `HonoNextFn` | `type` | `() => Promise<void>` | Función de continuación `next()` en middlewares de Hono. |
| `HonoHttpAdapterOptions` | `interface` | `extends HttpClientOptions, AdapterCorrelationOptions` + `client?`, `contextKey?` | Opciones de configuración para `createHonoHttpMiddleware()`. |
| `createHonoHttpMiddleware` | `function` | `(options?: HonoHttpAdapterOptions) => (c: HonoLikeContext, next: HonoNextFn) => Promise<void>` | Crea un middleware asíncrono de Hono que adjunta un `HttpClient` acotado y propaga la correlación. |

### `HonoLikeContext`

| Miembro | Tipo | Descripción |
| --- | --- | --- |
| `req.header` | `(name: string) => string \| undefined` | Lee el encabezado de correlación entrante de la petición en Hono. |
| `header` | `(name: string, value: string) => void` | Establece el encabezado de correlación en la respuesta de Hono. |
| `set` | `(key: string, value: unknown) => void` | Guarda `"correlationId"` y el `HttpClient` acotado (bajo `contextKey`, por defecto `"http"`). |

### `HonoNextFn`

| Definición | Descripción |
| --- | --- |
| `() => Promise<void>` | Invoca los siguientes middlewares y manejadores de ruta. |

### `HonoHttpAdapterOptions`

Extiende `HttpClientOptions` (`@co-company/http/types`) y la interfaz interna `AdapterCorrelationOptions` (`shared.ts`).

| Opción | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Instancia explícita de `HttpClient` base para derivar clientes por petición. |
| `contextKey` | `string \| undefined` | `"http"` | Clave de variable de contexto pasada a `c.set(contextKey, scopedClient)`. |
| `correlationHeader` | `string \| undefined` | `"X-Correlation-Id"` | Nombre del encabezado de correlación entrante y saliente. Se recorta; valores vacíos usan `"X-Correlation-Id"`. |
| `validateUuid` | `boolean \| undefined` | `false` | Cuando es `true`, los IDs entrantes deben tener formato UUID o se genera un UUID nuevo. |
| `baseUrl` | `string \| undefined` | `undefined` | Heredada de `HttpClientOptions`. URL base antepuesta a rutas relativas. |
| `timeoutMs` | `number \| undefined` | `10000` | Heredada de `HttpClientOptions`. Timeout por defecto en milisegundos. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Encabezados combinados en cada petición. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Habilitado (política por defecto) | Heredada de `HttpClientOptions`. Política de reintentos o `false` para deshabilitarlos. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Instancia o configuración del circuit breaker. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Heredada de `HttpClientOptions` (sobrescrita en clientes por petición por `correlationHeader`). |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` | Heredada de `HttpClientOptions` (sobrescrita en clientes por petición con el ID resuelto). |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Lista ordenada de interceptores. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Logger estructural opcional. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Heredada de `HttpClientOptions`. Implementación personalizada de Fetch. |

### `createHonoHttpMiddleware(options?)`

| Parámetro | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `options` | `HonoHttpAdapterOptions` | `{}` | Opciones del cliente, clave de contexto y encabezado de correlación. |

**Retorna:** `(c: HonoLikeContext, next: HonoNextFn) => Promise<void>`

**Pasos de ejecución por petición:**
1. Invoca `resolveBaseClient()` de forma diferida.
2. Lee `c.req.header(headerName)` y resuelve/valida el ID de correlación.
3. Invoca `c.header(headerName, correlationId)`.
4. Invoca `c.set("correlationId", correlationId)` (la clave para el ID de correlación siempre es `"correlationId"`).
5. Invoca `c.set(contextKey, createScopedRequestClient(baseClient, correlationId, headerName))`.
6. Espera con `await next()`.

### Comportamiento compartido del adaptador (`shared.ts`, interno)

- **Resolución del encabezado (`resolveCorrelationHeaderName`):** Recorta `correlationHeader`; usa `"X-Correlation-Id"` cuando falta o solo contiene espacios.
- **Validación de correlación (`resolveCorrelationId`):** Recorta el valor y valida contra `/^[A-Za-z0-9._:/-]{1,128}$/`. Cuando `validateUuid` es `true`, exige además `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. Si falta o no es válido, invoca `generateCorrelationId()` (`crypto.randomUUID()`, respaldo con `crypto.getRandomValues()` UUID v4 y luego `req-<epochNanoseconds.toString(36)>-<rand>` basado en `Temporal`).
- **Resolución diferida (`createLazyClientResolver`):** Usa `options.client` si se indicó; invoca `getHttpClient()` dinámicamente si no hay sobrescrituras de `HttpClientOptions`; de lo contrario extiende `getHttpClient()` una vez ejecutado `configureHttpClient()` (reconstruyendo si cambia la instancia global) o mantiene en caché `createHttpClient(overrides)`.
- **Alcance por petición (`createScopedRequestClient`):** Llama a `baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: headerName })`, preservando el circuit breaker del cliente padre.

### Errores lanzados

`createHonoHttpMiddleware()` no lanza errores síncronos al crear el middleware. Las peticiones salientes realizadas mediante `c.get(contextKey)` rechazan con las clases de `@co-company/http/errors` (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`). Los errores lanzados por manejadores posteriores se propagan a través de `await next()`.

---

## Ejemplos

### 1. Inicio rápido — Aplicación tipada en Hono 5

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

### 2. `contextKey` personalizado, múltiples upstreams y validación UUID

Compón dos instancias del middleware en prefijos distintos cuando tu gateway en Hono consume dominios upstream separados.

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

### 3. Cliente global y manejo de errores en Hono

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
