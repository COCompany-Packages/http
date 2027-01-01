> **Idioma:** [English](./express.md) | **Español** · [README del paquete](../../README.es.md)

# Adaptador para Express (`@co-company/http/express`)

```ts
import {
    createExpressHttpMiddleware,
    type ExpressLikeRequest,
    type ExpressLikeResponse,
    type ExpressNextFn,
    type ExpressHttpAdapterOptions,
} from "@co-company/http/express";
```

## Resumen y cuándo usarlo

El subpath `@co-company/http/express` ofrece un middleware mínimo para Express (compatible con Express `>=4.18.0 <6.0.0`) que:

1. Lee el encabezado entrante de correlación de forma insensible a mayúsculas/minúsculas (por defecto: `X-Correlation-Id`).
2. Lo valida contra una lista segura de caracteres (y formato UUID opcional), generando un ID nuevo cuando falta o no es seguro.
3. Guarda el ID resuelto en `req.correlationId` y lo devuelve en la respuesta mediante `res.setHeader?.(headerName, correlationId)`.
4. Adjunta un cliente con alcance de petición en `req.http` (`HttpClient`) creado con `baseClient.extend(...)`, de modo que las llamadas salientes comparten la configuración, interceptores y circuit breakers del cliente base mientras propagan el `correlationId` y el nombre de encabezado de la petición.
5. Resuelve el cliente base de forma perezosa en cada petición, por lo que registrar el middleware **antes** de `configureHttpClient(...)` sigue recogiendo la configuración global.

Usa este adaptador en APIs Express o servicios BFF (Backend-for-Frontend) que consumen servicios HTTP internos y requieren trazabilidad distribuida mediante correlation IDs.

## Referencia de API

### Interfaces y alias de tipo

#### `ExpressLikeRequest`

Contrato estructural compatible con `Request` de Express (sin forzar una dependencia dura en tiempo de ejecución sobre `express`).

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `headers` | `Readonly<Record<string, string \| string[] \| undefined>>` | Mapa de encabezados entrantes de Node/Express. |
| `http` | `HttpClient \| undefined` | Adjuntado por el middleware: `HttpClient` con alcance de petición que propaga `correlationId`. |
| `correlationId` | `string \| undefined` | Adjuntado por el middleware: correlation ID validado o recién generado. |

#### `ExpressLikeResponse`

Contrato estructural compatible con `Response` de Express.

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `setHeader` | `((name: string, value: string) => unknown) \| undefined` | Método opcional invocado con `(headerName, correlationId)` cuando está disponible. |

#### `ExpressNextFn`

```ts
export type ExpressNextFn = (err?: unknown) => void;
```

Callback estándar de continuación de Express invocado sin argumentos tras adjuntar `req.correlationId` y `req.http`.

#### `ExpressHttpAdapterOptions`

Extiende `HttpClientOptions` (desde `@co-company/http/types`) y `AdapterCorrelationOptions` (de las utilidades compartidas en `src/adapters/shared.ts`).

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Instancia existente de `HttpClient` desde la cual derivar clientes por petición (omite la resolución global). |
| `correlationHeader` | `string \| undefined` | `"X-Correlation-Id"` | Heredada de `AdapterCorrelationOptions`. Nombre del encabezado de correlación entrante/saliente (se recorta con `.trim()`; si queda vacío usa `"X-Correlation-Id"`). |
| `validateUuid` | `boolean \| undefined` | `false` | Heredada de `AdapterCorrelationOptions`. Cuando es `true`, los IDs entrantes deben tener formato UUID o se genera uno nuevo. |
| `baseUrl` | `string \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Se antepone a rutas relativas en los clientes derivados. |
| `timeoutMs` | `number \| undefined` | `10000` | Heredada de `HttpClientOptions`. Timeout por defecto en milisegundos. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Encabezados por defecto mezclados en peticiones salientes. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Política por defecto | Heredada de `HttpClientOptions`. Política de reintentos o `false` para desactivarlos. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Instancia o configuración de circuit breaker compartida entre los clientes por petición. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Heredada de `HttpClientOptions`. Nota: el cliente por petición sobrescribe este valor con el `correlationHeader` resuelto. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` | Heredada de `HttpClientOptions`. Nota: el cliente por petición sobrescribe esto para devolver el `correlationId` de la petición actual. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Lista ordenada de interceptores. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Instancia opcional de logger. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Heredada de `HttpClientOptions`. Implementación personalizada de Fetch. |

### Funciones

#### `createExpressHttpMiddleware(options?)`

Crea un middleware de Express que propaga el encabezado de correlación y adjunta `req.http` y `req.correlationId` en cada petición entrante.

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `options` | `ExpressHttpAdapterOptions` | `{}` | Cliente base opcional, configuración de correlación y overrides de `HttpClientOptions`. |

**Retorna:** `(req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void`

**Flujo por petición:**

1. Ejecuta `resolveBaseClient()` (resolución perezosa para no congelar un cliente global sin configurar).
2. Lee el encabezado entrante correspondiente a `headerName` de forma insensible a mayúsculas/minúsculas (`readIncomingHeader`). Si el valor es un arreglo, recorta y toma el primer elemento string (`raw[0]`).
3. Valida el valor con `resolveCorrelationId(raw, validateUuid)`. Si falta o es inválido, genera un nuevo ID (`generateCorrelationId()`).
4. Asigna `req.correlationId = correlationId`.
5. Invoca `res.setHeader?.(headerName, correlationId)`.
6. Adjunta `req.http = createScopedRequestClient(baseClient, correlationId, headerName)`.
7. Invoca `next()`.

### Utilidades internas compartidas (`src/adapters/shared.ts`)

> **Nota sobre módulo interno:** Las siguientes utilidades residen en `src/adapters/shared.ts` y se **comparten internamente** entre los adaptadores Express, Fastify, Hono, Koa, NestJS y Angular. **No** se exportan directamente desde `@co-company/http/express` (solo las propiedades de `AdapterCorrelationOptions` quedan expuestas públicamente a través de `ExpressHttpAdapterOptions`).

| Utilidad / Interfaz | Comportamiento / Firma |
| --- | --- |
| `AdapterCorrelationOptions` | `{ readonly correlationHeader?: string \| undefined; readonly validateUuid?: boolean \| undefined }` |
| `LazyAdapterClientOptions` | `HttpClientOptions & { readonly client?: HttpClient \| undefined }` |
| `resolveCorrelationHeaderName(correlationHeader?)` | Recorta `correlationHeader`; devuelve `"X-Correlation-Id"` si falta o queda vacío. |
| `readIncomingHeader(headers, name)` | Búsqueda insensible a mayúsculas/minúsculas en `Record<string, string \| string[] \| undefined>`; devuelve el string recortado o el primer elemento string recortado de un arreglo. |
| `resolveCorrelationId(raw, validateUuid = false)` | Solo permite valores que cumplan `/^[A-Za-z0-9._:/-]{1,128}$/`. Si `validateUuid` es `true`, exige además `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. De lo contrario devuelve `generateCorrelationId()` (`crypto.randomUUID()`, respaldo con `crypto.getRandomValues()`, y finalmente un string basado en `Temporal.Now.instant().epochNanoseconds`). |
| `createLazyClientResolver(options?)` | Devuelve `() => HttpClient`. Usa `options.client` directamente si existe; delega a `getHttpClient()` si no hay overrides; en otro caso cachea `currentGlobal.extend(overrides)` cuando está configurado (actualizando si cambia el cliente global) o crea un cliente independiente con `overrides`. |
| `createScopedRequestClient(baseClient, correlationId, correlationHeader)` | Ejecuta `baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: correlationHeader })`, preservando el circuit breaker y los interceptores activos del padre. |
| `createLazyHttpClientProxy(resolveClient)` | Envuelve `Object.create(HttpClient.prototype)` en un `Proxy` que delega cada acceso de propiedad o método a `resolveClient()` y enlaza las funciones (usado por el adaptador Angular DI). |

## Ejemplos

### Inicio rápido: BFF en Express con propagación automática de correlación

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
        // La petición saliente envía automáticamente X-Correlation-Id igual a req.correlationId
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

### Variante 1: validación estricta de UUID y encabezado personalizado

```ts
import express from "express";
import { createExpressHttpMiddleware } from "@co-company/http/express";

const app = express();

app.use(
    createExpressHttpMiddleware({
        correlationHeader: "X-Request-Id",
        validateUuid: true, // Rechaza valores inseguros o no-UUID y genera un UUID v4 nuevo
        baseUrl: "https://payments.example.org",
    }),
);

app.post("/api/charges", async (req, res, next) => {
    try {
        const result = await req.http!.post("/v1/charges", req.body, {
            idempotencyKey: req.headers["idempotency-key"] as string | undefined,
        });
        // La respuesta devuelve automáticamente X-Request-Id
        res.status(201).json(result);
    } catch (error) {
        next(error);
    }
});
```

### Variante 2: cliente compartido con circuit breaker, OAuth2 y manejo tipado de errores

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

// Cliente base compartido: el estado del circuit breaker se conserva entre cada req.http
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
            error: "Servicio interno temporalmente no disponible",
            retryAfterMs: err.retryAfterMs,
            correlationId: req.correlationId,
        });
        return;
    }
    if (isHttpTimeoutError(err)) {
        res.status(504).json({
            error: "Tiempo de espera agotado hacia el servicio interno",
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
    res.status(500).json({ error: "Error interno del servidor", correlationId: req.correlationId });
};

app.use(httpErrorHandler);
```

### Variante 3: aumentación de tipos para `Express.Request` y configuración global diferida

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

// Seguro registrar ANTES de configureHttpClient(): el cliente base se resuelve perezosamente por petición
app.use(createExpressHttpMiddleware({ defaultHeaders: { "X-Service": "bff-web" } }));

configureHttpClient({
    baseUrl: "https://core.example.org",
    logger: console,
});

app.get("/health", (_req, res) => {
    res.json({ status: "ok", timestamp: Temporal.Now.instant().toString() });
});
```
