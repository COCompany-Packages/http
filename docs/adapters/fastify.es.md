> **Idioma:** [English](./fastify.md) | **Español** · [README del paquete](../../README.es.md)

# Adaptador de Fastify (`@co-company/http/fastify`)

```ts
import {
  registerFastifyHttp,
  type FastifyHttpAdapterOptions,
  type FastifyLikeInstance,
  type FastifyLikeReply,
  type FastifyLikeRequest,
} from '@co-company/http/fastify';
```

## Descripción general y cuándo usarlo

El adaptador `@co-company/http/fastify` registra `@co-company/http` directamente sobre una instancia de Fastify sin requerir `fastify` como dependencia en tiempo de ejecución.

Al registrarse mediante `registerFastifyHttp(fastify, options)`:
1. Decora `fastify.http` con `options.client` (si se proporcionó) o con un proxy diferido de `HttpClient` que sigue a `configureHttpClient(...)`.
2. Invoca `fastify.decorateRequest?.("http", null)` para predeclarar la propiedad en la petición.
3. Añade un hook `"onRequest"` que valida/genera el ID de correlación, lo reenvía en el encabezado de respuesta, asigna `request.correlationId` y adjunta un cliente `request.http` acotado por correlación que hereda la configuración y el circuit breaker del cliente base.

### Notas de compatibilidad y entorno

- **Dependencia peer (`package.json`):** `fastify` `>=4.0.0 <6.0.0` (opcional; no se requiere en tiempo de ejecución). Verificado de extremo a extremo con Fastify 5.
- **Entorno de ejecución:** `Node.js >= 26.0.0` (TC39 `Temporal` y Fetch API nativos).
- **Sin importaciones `node:*`** en el adaptador ni en los helpers compartidos (`shared.ts`).

---

## Referencia de API

### Resumen de símbolos exportados

| Símbolo | Tipo | Firma | Descripción |
| --- | --- | --- | --- |
| `FastifyLikeRequest` | `interface` | `{ readonly headers; http?: HttpClient; correlationId?: string }` | Forma estructural mínima de la petición de Fastify. |
| `FastifyLikeReply` | `interface` | `{ header(name: string, value: string): unknown }` | Forma estructural mínima de la respuesta de Fastify. |
| `FastifyLikeInstance` | `interface` | `{ decorate?; decorateRequest?; addHook("onRequest", hook) }` | Forma estructural mínima de una instancia de Fastify. |
| `FastifyHttpAdapterOptions` | `interface` | `extends HttpClientOptions, AdapterCorrelationOptions` + `client?` | Opciones aceptadas por `registerFastifyHttp()`. |
| `registerFastifyHttp` | `function` | `(fastify: FastifyLikeInstance, options?: FastifyHttpAdapterOptions) => HttpClient` | Decora `fastify.http`, prepara `request.http`, registra el hook `onRequest` y devuelve el cliente decorado. |

### `FastifyLikeRequest`

| Propiedad | Tipo | Requerida | Descripción |
| --- | --- | --- | --- |
| `headers` | `Readonly<Record<string, string \| string[] \| undefined>>` | Sí | Mapa de encabezados HTTP entrantes (lectura insensible a mayúsculas). |
| `http` | `HttpClient \| undefined` | No | Asignado en cada hook `onRequest` con un `HttpClient` acotado por correlación. |
| `correlationId` | `string \| undefined` | No | Asignado en cada hook `onRequest` con el ID de correlación resuelto. |

### `FastifyLikeReply`

| Método | Firma | Descripción |
| --- | --- | --- |
| `header` | `(name: string, value: string) => unknown` | Establece el encabezado de correlación en la respuesta saliente. |

### `FastifyLikeInstance`

| Método | Firma | Requerida | Descripción |
| --- | --- | --- | --- |
| `decorate` | `(name: string, value: unknown) => unknown` | No | Opcional; se invoca como `fastify.decorate?.("http", decoratedClient)`. |
| `decorateRequest` | `(name: string, value: unknown) => unknown` | No | Opcional; se invoca como `fastify.decorateRequest?.("http", null)`. |
| `addHook` | `(name: "onRequest", hook: (request: FastifyLikeRequest, reply: FastifyLikeReply) => Promise<void> \| void) => unknown` | Sí | Registra el hook de correlación y creación de cliente por petición. |

### `FastifyHttpAdapterOptions`

Extiende `HttpClientOptions` (`@co-company/http/types`) y la interfaz interna `AdapterCorrelationOptions` (`shared.ts`).

| Opción | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Instancia explícita de `HttpClient` base. Cuando se indica, se devuelve como `fastify.http` y se usa para derivar clientes por petición. |
| `correlationHeader` | `string \| undefined` | `"X-Correlation-Id"` | Nombre del encabezado de correlación entrante y saliente. Se recorta con `trim()`; valores vacíos usan `"X-Correlation-Id"`. |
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

### `registerFastifyHttp(fastify, options?)`

| Parámetro | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `fastify` | `FastifyLikeInstance` | — | Instancia de Fastify (o mock estructuralmente compatible) a decorar. |
| `options` | `FastifyHttpAdapterOptions` | `{}` | Opciones del cliente y propagación de correlación. |

**Retorna:** `HttpClient` — `options.client` si se indicó; en caso contrario, un proxy diferido de `HttpClient` que delega cada acceso al cliente base activo.

### Comportamiento compartido del adaptador (`shared.ts`, interno)

- **Resolución del encabezado (`resolveCorrelationHeaderName`):** Recorta `correlationHeader`; si falta o solo contiene espacios, usa `"X-Correlation-Id"`.
- **Lectura insensible a mayúsculas (`readIncomingHeader`):** Busca en `request.headers` sin distinguir mayúsculas/minúsculas y devuelve la cadena recortada o el primer elemento recortado de un `string[]`.
- **Validación de correlación (`resolveCorrelationId`):** Recorta el valor y valida contra `/^[A-Za-z0-9._:/-]{1,128}$/`. Si `validateUuid` es `true`, valida también `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. Si falta o no es válido, invoca `generateCorrelationId()` (`crypto.randomUUID()`, respaldo con `crypto.getRandomValues()` UUID v4 y luego `req-<epochNanoseconds.toString(36)>-<rand>` basado en `Temporal`).
- **Resolución diferida (`createLazyClientResolver`):**
  - Con `options.client`: devuelve siempre esa instancia.
  - Sin sobrescrituras de `HttpClientOptions`: llama dinámicamente a `getHttpClient()` en cada petición.
  - Con sobrescrituras: extiende `getHttpClient()` cuando `configureHttpClient()` ya se ejecutó (reconstruyendo la caché si cambia la instancia global); mientras tanto mantiene en caché `createHttpClient(overrides)`.
- **Alcance por petición (`createScopedRequestClient`):** Llama a `baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: headerName })`, conservando el circuit breaker del cliente padre.
- **Proxy dinámico (`createLazyHttpClientProxy`):** Envuelve `Object.create(HttpClient.prototype)` en un `Proxy`, resolviendo el cliente activo en cada acceso y enlazando funciones con `.bind(current)`.

### Errores lanzados

`registerFastifyHttp()` no lanza errores síncronos en uso estándar. Las llamadas salientes realizadas con `fastify.http` o `request.http` rechazan con las clases de `@co-company/http/errors` (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`).

---

## Ejemplos

### 1. Inicio rápido — Fastify 5 con aumento de tipos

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
  // request.http propaga automáticamente el encabezado X-Correlation-Id entrante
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

### 2. Validación estricta de UUID y cliente base explícito

Usa `options.client` cuando tu servicio ya construye un `HttpClient` dedicado (por ejemplo, con OAuth2 o interceptores propios), y activa `validateUuid` para rechazar valores arbitrarios.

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

// `baseHttp` coincide con `ordersClient` y `app.http` para tareas fuera de una petición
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

### 3. Cliente global diferido y manejo de errores en Fastify

Dado que `registerFastifyHttp` usa un resolvedor diferido, puedes registrar el adaptador antes de llamar a `configureHttpClient()` y mapear `@co-company/http/errors` a códigos HTTP de forma limpia.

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

// Hereda dinámicamente el cliente global cuando se ejecute configureHttpClient()
registerFastifyHttp(app, {
  timeoutMs: 5_000, // sobrescribe el timeoutMs global en las peticiones derivadas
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
