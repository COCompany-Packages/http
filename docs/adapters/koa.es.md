> **Idioma:** [English](./koa.md) | **Español** · [README del paquete](../../README.es.md)

# Adaptador de Koa (`@co-company/http/koa`)

```ts
import {
  createKoaHttpMiddleware,
  type KoaHttpAdapterOptions,
  type KoaLikeContext,
  type KoaNextFn,
} from '@co-company/http/koa';
```

## Descripción general y cuándo usarlo

El adaptador `@co-company/http/koa` proporciona un middleware asíncrono para Koa sin requerir `koa` como dependencia en tiempo de ejecución y sin importaciones `node:*`.

Usa `createKoaHttpMiddleware()` en servicios Koa para:
- Leer y validar el encabezado de correlación entrante sin distinción entre mayúsculas y minúsculas desde `ctx.headers`.
- Reenviar el ID de correlación resuelto en la respuesta mediante `ctx.set(headerName, correlationId)`.
- Guardar `ctx.state.correlationId = correlationId`.
- Adjuntar un `HttpClient` acotado por correlación (heredando la configuración y el circuit breaker del cliente base) en `ctx.state[stateKey]` (por defecto: `"http"`).

### Notas de compatibilidad y entorno

- **Dependencia peer (`package.json`):** `koa` `>=2.14.0 <4.0.0` (opcional; no se requiere en tiempo de ejecución). Verificado de extremo a extremo con Koa 3.
- **Entorno de ejecución:** `Node.js >= 26.0.0` (TC39 `Temporal` y Fetch API nativos).
- **Sin importaciones `node:*`** en el adaptador ni en los helpers compartidos (`shared.ts`).

---

## Referencia de API

### Resumen de símbolos exportados

| Símbolo | Tipo | Firma | Descripción |
| --- | --- | --- | --- |
| `KoaLikeContext` | `interface` | `{ readonly headers; readonly state: Record<string, unknown>; set(field: string, value: string): void }` | Forma estructural mínima del contexto de Koa. |
| `KoaNextFn` | `type` | `() => Promise<unknown>` | Función de continuación `next()` en middlewares de Koa. |
| `KoaHttpAdapterOptions` | `interface` | `extends HttpClientOptions, AdapterCorrelationOptions` + `client?`, `stateKey?` | Opciones aceptadas por `createKoaHttpMiddleware()`. |
| `createKoaHttpMiddleware` | `function` | `(options?: KoaHttpAdapterOptions) => (ctx: KoaLikeContext, next: KoaNextFn) => Promise<void>` | Crea un middleware asíncrono de Koa que adjunta `ctx.state.http` (o `stateKey`) y propaga los IDs de correlación. |

### `KoaLikeContext`

| Miembro | Tipo | Descripción |
| --- | --- | --- |
| `headers` | `Readonly<Record<string, string \| string[] \| undefined>>` | Mapa de encabezados entrantes (lectura insensible a mayúsculas). |
| `state` | `Record<string, unknown>` | Objeto de estado por petición en Koa; recibe `correlationId` y `[stateKey]`. |
| `set` | `(field: string, value: string) => void` | Establece el encabezado de correlación saliente en la respuesta de Koa. |

### `KoaNextFn`

| Definición | Descripción |
| --- | --- |
| `() => Promise<unknown>` | Invoca los siguientes middlewares de Koa. |

### `KoaHttpAdapterOptions`

Extiende `HttpClientOptions` (`@co-company/http/types`) y la interfaz interna `AdapterCorrelationOptions` (`shared.ts`).

| Opción | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Instancia explícita de `HttpClient` base para derivar clientes por petición. |
| `stateKey` | `string \| undefined` | `"http"` | Clave en `ctx.state` donde se almacena el `HttpClient` acotado. |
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

### `createKoaHttpMiddleware(options?)`

| Parámetro | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `options` | `KoaHttpAdapterOptions` | `{}` | Opciones del cliente, clave de `ctx.state` y encabezado de correlación. |

**Retorna:** `(ctx: KoaLikeContext, next: KoaNextFn) => Promise<void>`

**Pasos de ejecución por petición:**
1. Invoca `resolveBaseClient()` de forma diferida.
2. Lee el encabezado de correlación sin distinguir mayúsculas/minúsculas mediante `readIncomingHeader(ctx.headers, headerName)`.
3. Valida o genera el ID de correlación mediante `resolveCorrelationId(raw, validateUuid)`.
4. Invoca `ctx.set(headerName, correlationId)`.
5. Asigna `ctx.state.correlationId = correlationId` (siempre bajo `"correlationId"`).
6. Asigna `ctx.state[stateKey] = createScopedRequestClient(baseClient, correlationId, headerName)`.
7. Espera con `await next()`.

### Comportamiento compartido del adaptador (`shared.ts`, interno)

- **Resolución del encabezado (`resolveCorrelationHeaderName`):** Recorta `correlationHeader`; usa `"X-Correlation-Id"` si falta o solo contiene espacios.
- **Lectura insensible a mayúsculas (`readIncomingHeader`):** Recorre `ctx.headers` sin distinguir mayúsculas/minúsculas y devuelve la cadena recortada o el primer elemento recortado de un `string[]`.
- **Validación de correlación (`resolveCorrelationId`):** Recorta el valor y valida contra `/^[A-Za-z0-9._:/-]{1,128}$/`. Cuando `validateUuid` es `true`, valida además `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. Si falta o no es válido, invoca `generateCorrelationId()` (`crypto.randomUUID()`, respaldo con `crypto.getRandomValues()` UUID v4 y luego `req-<epochNanoseconds.toString(36)>-<rand>` basado en `Temporal`).
- **Resolución diferida (`createLazyClientResolver`):** Usa `options.client` si se indicó; invoca `getHttpClient()` dinámicamente cuando no hay sobrescrituras de `HttpClientOptions`; de lo contrario extiende `getHttpClient()` una vez ejecutado `configureHttpClient()` (reconstruyendo si cambia la instancia global) o mantiene en caché `createHttpClient(overrides)`.
- **Alcance por petición (`createScopedRequestClient`):** Llama a `baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: headerName })`, preservando el circuit breaker del cliente padre.

### Errores lanzados

`createKoaHttpMiddleware()` no lanza errores síncronos al registrarse. Las peticiones salientes ejecutadas a través de `ctx.state[stateKey]` rechazan con clases de `@co-company/http/errors` (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`). Los errores posteriores se propagan mediante `await next()` para que un middleware estándar de manejo de errores en Koa los capture.

---

## Ejemplos

### 1. Inicio rápido — Middleware en Koa 3

```ts
import Koa from 'koa';
import type { HttpClient } from '@co-company/http';
import { createKoaHttpMiddleware } from '@co-company/http/koa';

const app = new Koa();

app.use(
  createKoaHttpMiddleware({
    baseUrl: 'https://orders.internal.example/v1',
    timeoutMs: 8_000,
  }),
);

app.use(async (ctx) => {
  const http = ctx.state.http as HttpClient;
  const order = await http.get<{ id: string; totalCents: number }>('/orders/latest');

  ctx.body = {
    ...order,
    correlationId: ctx.state.correlationId,
    servedAt: Temporal.Now.instant().toString(),
  };
});

app.listen(3000);
```

### 2. `stateKey` personalizado, cliente dedicado y validación estricta de UUID

Adjunta múltiples clientes acotados en claves distintas de `ctx.state` cuando tu servicio orquesta llamadas hacia varios backends.

```ts
import Koa from 'koa';
import { createHttpClient, type HttpClient } from '@co-company/http';
import { createKoaHttpMiddleware } from '@co-company/http/koa';

const crmClient = createHttpClient({
  baseUrl: 'https://crm.internal.example/v2',
  defaultHeaders: { 'X-Source': 'koa-bff' },
  retry: { maxRetries: 2, baseDelayMs: 150, jitter: true },
});

const app = new Koa();

app.use(
  createKoaHttpMiddleware({
    client: crmClient,
    stateKey: 'crmHttp',
    correlationHeader: 'X-Request-Id',
    validateUuid: true,
  }),
);

app.use(async (ctx) => {
  const crmHttp = ctx.state.crmHttp as HttpClient;
  const correlationId = ctx.state.correlationId as string;

  const contact = await crmHttp.post(
    '/contacts/sync',
    { path: ctx.path, syncedAt: Temporal.Now.instant().toString() },
    { idempotencyKey: correlationId },
  );

  ctx.body = { contact, correlationId };
});

app.listen(3000);
```

### 3. Middleware de manejo de errores upstream y cliente global diferido

```ts
import Koa from 'koa';
import {
  CircuitBreakerOpenError,
  configureHttpClient,
  HttpError,
  HttpTimeoutError,
  type HttpClient,
} from '@co-company/http';
import { createKoaHttpMiddleware } from '@co-company/http/koa';

const app = new Koa();

// Registra primero la correlación para que los errores incluyan ctx.state.correlationId
app.use(createKoaHttpMiddleware());

// Traduce errores tipados de @co-company/http a respuestas HTTP
app.use(async (ctx, next) => {
  try {
    await next();
  } catch (error) {
    const correlationId = ctx.state.correlationId;
    if (error instanceof CircuitBreakerOpenError) {
      ctx.status = 503;
      ctx.body = {
        error: 'upstream_paused',
        retryAfterMs: error.retryAfterMs,
        correlationId,
      };
      return;
    }
    if (error instanceof HttpTimeoutError) {
      ctx.status = 504;
      ctx.body = {
        error: 'upstream_timeout',
        timeoutMs: error.timeoutMs,
        correlationId,
      };
      return;
    }
    if (error instanceof HttpError) {
      ctx.status = 502;
      ctx.body = {
        error: 'upstream_error',
        upstreamStatus: error.status,
        correlationId,
      };
      return;
    }
    throw error;
  }
});

app.use(async (ctx) => {
  const http = ctx.state.http as HttpClient;
  const data = await http.get('/dashboard');
  ctx.body = { data, generatedAt: Temporal.Now.instant().toString() };
});

// Se resuelve de forma diferida en la primera petición entrante
configureHttpClient({
  baseUrl: 'https://analytics.internal.example',
  circuitBreaker: { failureThreshold: 5, windowMs: 30_000, cooldownMs: 15_000 },
});

app.listen(3000);
```
