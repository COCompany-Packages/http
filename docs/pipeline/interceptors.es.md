> **Idioma:** [English](./interceptors.md) | **Español** · [README del paquete](../../README.es.md)

# Interceptores (`@co-company/http/interceptors`)

```ts
import {
    matchesInterceptor,
    createInterceptor,
    createRequestInterceptor,
    createResponseInterceptor,
    createErrorInterceptor,
    composeInterceptors,
    createBearerAuthInterceptor,
    createApiKeyInterceptor,
    createDefaultHeadersInterceptor,
    createLoggingInterceptor,
    type CustomInterceptorOptions,
    type LoggingInterceptorOptions,
} from "@co-company/http/interceptors";
```

## Resumen y cuándo usarlo

El subpath `@co-company/http/interceptors` ofrece middleware composable, sin dependencias y compatible con Fetch para las fases de petición, respuesta y error en `HttpClient`. Cubre dos necesidades principales:

- **Preocupaciones transversales integradas**: inyección de token Bearer (`createBearerAuthInterceptor`), encabezados de API key (`createApiKeyInterceptor`), encabezados por defecto que no sobrescriben valores existentes (`createDefaultHeadersInterceptor`) y registro estructurado con ocultación automática de credenciales (`createLoggingInterceptor`).
- **Pipelines personalizados y compuestos**: fábricas tipadas (`createInterceptor`, `createRequestInterceptor`, `createResponseInterceptor`, `createErrorInterceptor`), filtrado por ruta/método/host (`matchesInterceptor`) y composición ordenada determinista (`composeInterceptors`).

Usa este subpath cuando necesites middleware HTTP reutilizable y fácil de probar que pueda pasarse a `createHttpClient({ interceptors: [...] })`, registrarse dinámicamente con `client.use(...)` o compartirse entre adaptadores de frameworks sin añadir dependencias específicas de ningún framework.

> **Nota:** Los tipos estructurales referenciados en las firmas de los interceptores (`HttpInterceptor`, `HttpInterceptorMatcher`, `HttpRequestContext`, `HttpResponse`, `HttpErrorInterceptorResult`, `HttpLogger`, `HttpMethod`) están definidos en `@co-company/http/types` y reexportados desde el punto de entrada raíz `@co-company/http`.

## Ciclo de ejecución en `HttpClient`

Conocer el momento exacto en que `HttpClient` invoca cada hook evita errores sutiles con reintentos y mapeo de errores:

| Hook | Cuándo se ejecuta | Garantías clave |
| --- | --- | --- |
| `onRequest(context)` | Antes de cada intento (petición inicial y reintentos) | Puede mutar `context.url`, `context.method`, `context.headers`, `context.body` y `context.meta`. `context.startedAt` es un `Temporal.Instant`. |
| `onResponse(response, context)` | Después de parsear el cuerpo y ejecutar `req.parse`, solo en respuestas 2xx | Se ejecuta **fuera** del manejo de errores de transporte, por lo que las excepciones lanzadas aquí no se reintentan ni se clasifican erróneamente como `HttpNetworkError`. Devolver una nueva `HttpResponse<T>` la reemplaza; devolver `undefined` la mantiene sin cambios. |
| `onError(error, context)` | Ante errores de transporte, timeout, aborto, circuit breaker abierto, `HttpError` no-2xx o errores leyendo el cuerpo | Devolver `{ fallbackResponse }` recupera inmediatamente la respuesta. Devolver `{ replaceError }` sustituye el error propagado a los interceptores siguientes y lanzado al final. Devolver `{ retry: true }` solicita a `HttpClient` un reintento (limitado a **1** reintento disparado por interceptor por petición; se omite para cuerpos `ReadableStream` no reproducibles y fases no reintentables como aborto en backoff, rechazo por circuito abierto o fallo al leer el cuerpo). |

## Referencia de API

### Interfaces

#### `CustomInterceptorOptions`

Metadatos opcionales que se pasan a `createRequestInterceptor`, `createResponseInterceptor` y `createErrorInterceptor`.

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `name` | `string \| undefined` | `undefined` | Identificador opcional del interceptor (usado por `client.removeInterceptor(name)`). |
| `match` | `HttpInterceptorMatcher \| undefined` | `undefined` | Filtro opcional que restringe qué peticiones ejecutan el interceptor. |

#### `LoggingInterceptorOptions`

Opciones de configuración para `createLoggingInterceptor`.

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `logHeaders` | `boolean \| undefined` | `false` | Cuando es `true`, incluye `ctx.headers` redactados en los metadatos del log `debug` al iniciar la petición. |
| `redactedHeaders` | `readonly string[] \| undefined` | `undefined` | Nombres adicionales de encabezados (insensibles a mayúsculas/minúsculas) que se ocultarán como `"[REDACTED]"` junto con los predeterminados. |

### Funciones

#### Tabla resumen

| Función | Firma | Retorno | `name` por defecto |
| --- | --- | --- | --- |
| `matchesInterceptor` | `(interceptor: HttpInterceptor, ctx: HttpRequestContext)` | `boolean` | — |
| `createInterceptor` | `(definition: HttpInterceptor)` | `HttpInterceptor` | `definition.name` |
| `createRequestInterceptor` | `(onRequest, options?: CustomInterceptorOptions)` | `HttpInterceptor` | `options.name` |
| `createResponseInterceptor` | `(onResponse, options?: CustomInterceptorOptions)` | `HttpInterceptor` | `options.name` |
| `createErrorInterceptor` | `(onError, options?: CustomInterceptorOptions)` | `HttpInterceptor` | `options.name` |
| `composeInterceptors` | `(name: string, interceptors: readonly HttpInterceptor[], options?: { readonly match?: HttpInterceptorMatcher \| undefined })` | `HttpInterceptor` | `name` |
| `createBearerAuthInterceptor` | `(getToken: () => string \| Promise<string>, options?: { readonly headerName?: string; readonly scheme?: string })` | `HttpInterceptor` | `"bearer-auth"` |
| `createApiKeyInterceptor` | `(apiKey: string \| (() => string \| Promise<string>), headerName?: string)` | `HttpInterceptor` | `"api-key"` |
| `createDefaultHeadersInterceptor` | `(headers: Readonly<Record<string, string>>)` | `HttpInterceptor` | `"default-headers"` |
| `createLoggingInterceptor` | `(logger: HttpLogger, options?: LoggingInterceptorOptions)` | `HttpInterceptor` | `"logging"` |

#### `matchesInterceptor(interceptor, ctx)`

Evalúa si un `HttpInterceptor` debe ejecutarse para el `HttpRequestContext` indicado.

| Parámetro | Tipo | Descripción |
| --- | --- | --- |
| `interceptor` | `HttpInterceptor` | Interceptor cuya regla opcional `match` se evalúa. |
| `ctx` | `HttpRequestContext` | Contexto de la petición actual con `url`, `method` y encabezados. |

**Reglas de coincidencia:**

1. Si `interceptor.match` se omite o es falsy, devuelve `true`.
2. Si `match` es una `function`, devuelve `matcher(ctx)`.
3. Si `match` es un `string`, devuelve `ctx.url.includes(matcher)`.
4. Si `match` es una `RegExp`, evalúa `ctx.url` mediante una utilidad segura que preserva `lastIndex` para banderas `/g` y `/y` (lo reinicia a `0` durante la prueba y restaura el valor original en `finally`).
5. Si `match` es un objeto estructurado (`{ methods?, url?, host? }`), todos los campos especificados deben cumplirse:
   - `methods`: solo se valida cuando está definido y `methods.length > 0`; exige `methods.includes(ctx.method)`.
   - `url`: coincidencia por subcadena (`ctx.url.includes`) para `string`, o evaluación segura de `RegExp` sobre `ctx.url`.
   - `host`: extrae `new URL(ctx.url).host` (si `ctx.url` no es una URL absoluta válida, usa `""`); para `string`, coincide con el host exacto (`host === matcher.host`) o cualquier subdominio (`host.endsWith("." + matcher.host)`); para `RegExp`, realiza una evaluación segura sobre `host`.

**Retorna:** `boolean`.

#### `createInterceptor(definition)`

Crea una copia superficial (`{ ...definition }`) de una definición tipada de `HttpInterceptor` con hooks opcionales `name`, `match`, `onRequest`, `onResponse` y `onError`.

| Parámetro | Tipo | Descripción |
| --- | --- | --- |
| `definition` | `HttpInterceptor` | Objeto interceptor completo o parcial. |

**Retorna:** `HttpInterceptor`.

#### `createRequestInterceptor(onRequest, options?)`

Crea un `HttpInterceptor` exclusivo de petición.

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `onRequest` | `(context: HttpRequestContext) => void \| Promise<void>` | Requerido | Hook ejecutado antes de cada intento de petición. |
| `options` | `CustomInterceptorOptions` | `{}` | `name` y `match` opcionales. |

**Retorna:** `HttpInterceptor` (solo incluye las propiedades `name`/`match` cuando están definidas).

#### `createResponseInterceptor(onResponse, options?)`

Crea un `HttpInterceptor` exclusivo de respuesta capaz de inspeccionar o transformar respuestas.

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `onResponse` | `<T>(response: HttpResponse<T>, context: HttpRequestContext) => void \| HttpResponse<T> \| Promise<void \| HttpResponse<T>>` | Requerido | Hook invocado en respuestas exitosas después del parseo del cuerpo y de `req.parse`. |
| `options` | `CustomInterceptorOptions` | `{}` | `name` y `match` opcionales. |

**Retorna:** `HttpInterceptor`.

#### `createErrorInterceptor(onError, options?)`

Crea un `HttpInterceptor` exclusivo de error capaz de reintentar, reemplazar errores o devolver una respuesta alternativa (`fallbackResponse`).

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `onError` | `(error: unknown, context: HttpRequestContext) => void \| HttpErrorInterceptorResult \| Promise<void \| HttpErrorInterceptorResult>` | Requerido | Hook invocado cuando una petición falla. |
| `options` | `CustomInterceptorOptions` | `{}` | `name` y `match` opcionales. |

**Retorna:** `HttpInterceptor`.

#### `composeInterceptors(name, interceptors, options?)`

Compone múltiples interceptores en un único `HttpInterceptor` reutilizable que se ejecuta en orden de arreglo. Toma una copia superficial (`[...interceptors]`) al momento de crear la composición, de modo que mutar el arreglo original después no altera el interceptor compuesto.

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `name` | `string` | Requerido | Nombre asignado al interceptor compuesto. |
| `interceptors` | `readonly HttpInterceptor[]` | Requerido | Interceptores ordenados a ejecutar. |
| `options` | `{ readonly match?: HttpInterceptorMatcher \| undefined }` | `{}` | Filtro `match` externo opcional que condiciona toda la composición. |

**Semántica de composición:**

- **`onRequest(ctx)`**: espera (`await`) cada `item.onRequest(ctx)` en orden cuando `matchesInterceptor(item, ctx)` es `true`.
- **`onResponse(res, ctx)`**: espera cada `item.onResponse(current, ctx)` coincidente en orden; reemplaza `current` solo cuando el valor devuelto no es `undefined`.
- **`onError(err, ctx)`**: espera cada `item.onError(activeError, ctx)` coincidente en orden:
  - Si `decision.fallbackResponse !== undefined`, **corta de inmediato** y devuelve `decision`.
  - Si `decision.replaceError !== undefined`, actualiza `activeError` para los siguientes interceptores.
  - Si `decision.retry` es verdadero, combina `retry: true` mediante OR en el resultado final.
  - Devuelve `{ retry?, replaceError? }` si ocurrió alguno de los dos, o `undefined` en caso contrario.

**Retorna:** `HttpInterceptor`.

#### `createBearerAuthInterceptor(getToken, options?)`

Inyecta un token en un encabezado HTTP (por defecto: `Authorization: Bearer <token>`) en cada petición coincidente. Aplica `.trim()` al token resuelto y **omite** el encabezado si el resultado queda vacío. Usa reemplazo insensible a mayúsculas/minúsculas (`setHeader`).

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `getToken` | `() => string \| Promise<string>` | Requerido | Función síncrona o asíncrona que devuelve el token de acceso. |
| `options.headerName` | `string` | `"Authorization"` | Nombre del encabezado de destino. |
| `options.scheme` | `string` | `"Bearer"` | Esquema de autenticación antepuesto al token (`"${scheme} ${token}"`). |

**Retorna:** `HttpInterceptor` con `name: "bearer-auth"`.

#### `createApiKeyInterceptor(apiKey, headerName?)`

Inyecta un encabezado de API key en cada petición. Acepta un string estático o una función síncrona/asíncrona. Aplica `.trim()` al valor resuelto y **omite** el encabezado si queda vacío. Usa reemplazo insensible a mayúsculas/minúsculas (`setHeader`).

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `apiKey` | `string \| (() => string \| Promise<string>)` | Requerido | Clave estática o fábrica síncrona/asíncrona. |
| `headerName` | `string` | `"X-API-Key"` | Nombre del encabezado de destino. |

**Retorna:** `HttpInterceptor` con `name: "api-key"`.

#### `createDefaultHeadersInterceptor(headers)`

Inyecta encabezados estáticos por defecto en `ctx.headers` solo cuando no exista ya un encabezado con el mismo nombre (insensible a mayúsculas/minúsculas, mediante `setHeaderIfAbsent`).

| Parámetro | Tipo | Descripción |
| --- | --- | --- |
| `headers` | `Readonly<Record<string, string>>` | Mapa de encabezados que se aplicarán si están ausentes. |

**Retorna:** `HttpInterceptor` con `name: "default-headers"`.

#### `createLoggingInterceptor(logger, options?)`

Crea un interceptor de registro estructurado para petición/respuesta/error compatible con `@co-company/logger`, Pino, Winston o cualquier implementación de `HttpLogger`.

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `logger` | `HttpLogger` | Requerido | Logger con métodos opcionales `debug`, `info`, `warn` y `error`. |
| `options` | `LoggingInterceptorOptions` | `{}` | Controla el registro de encabezados y los nombres adicionales a redactar. |

**Encabezados redactados por defecto (insensibles a mayúsculas/minúsculas, reemplazados por `"[REDACTED]"`):**

`authorization`, `proxy-authorization`, `cookie`, `set-cookie`, `x-api-key`

**Llamadas de log emitidas:**

| Hook | Nivel y mensaje | Campos de metadatos |
| --- | --- | --- |
| `onRequest` | `logger.debug?.("HTTP request started", meta)` | `method`, `url`, `correlationId`, `attempt` y `headers` (solo cuando `options.logHeaders` es `true`, redactados) |
| `onResponse` | `logger.info?.("HTTP request completed", meta)` | `method`, `url`, `status`, `durationMs`, `attempts`, `correlationId` |
| `onError` | `logger.warn?.("HTTP request failed", meta)` | `method`, `url`, `correlationId`, `attempt`, `error` (`error instanceof Error ? error.message : String(error)`) |

**Retorna:** `HttpInterceptor` con `name: "logging"`.

### Tipos referenciados (desde `@co-company/http/types`)

| Tipo | Campos principales |
| --- | --- |
| `HttpInterceptor` | `name?`, `match?`, `onRequest?`, `onResponse?`, `onError?` |
| `HttpInterceptorMatcher` | `string \| RegExp \| { methods?: readonly HttpMethod[]; url?: string \| RegExp; host?: string \| RegExp } \| ((context: HttpRequestContext) => boolean)` |
| `HttpRequestContext` | `url`, `method`, `headers`, `body?`, `correlationId`, `idempotencyKey?`, `timeoutMs`, `attempt`, `startedAt: Temporal.Instant`, `meta` |
| `HttpResponse<T>` | `status`, `statusText`, `ok`, `url`, `headers`, `data: T`, `correlationId`, `durationMs`, `attempts` |
| `HttpErrorInterceptorResult<T>` | `retry?: boolean`, `replaceError?: unknown`, `fallbackResponse?: HttpResponse<T>` |
| `HttpLogger` | `debug?(message, meta?)`, `info?(message, meta?)`, `warn?(message, meta?)`, `error?(message, meta?)` |

## Ejemplos

### Inicio rápido: autenticación, encabezados por defecto y logging redactado

```ts
import { createHttpClient } from "@co-company/http";
import {
    createBearerAuthInterceptor,
    createDefaultHeadersInterceptor,
    createLoggingInterceptor,
} from "@co-company/http/interceptors";

const client = createHttpClient({
    baseUrl: "https://api.example.org",
    interceptors: [
        createDefaultHeadersInterceptor({
            "X-Client-App": "billing-web",
            "Accept-Language": "es-CO",
        }),
        createBearerAuthInterceptor(async () => sessionStore.getAccessToken()),
        createLoggingInterceptor(console, {
            logHeaders: true,
            redactedHeaders: ["x-tenant-secret"],
        }),
    ],
});

const invoice = await client.get<{ id: string; totalCents: number }>("/v1/invoices/inv_42");
console.log(invoice.id, invoice.totalCents);
```

### Variante 1: interceptores con alcance (`match`) y medición con `Temporal`

```ts
import { createHttpClient } from "@co-company/http";
import {
    createApiKeyInterceptor,
    createRequestInterceptor,
    createResponseInterceptor,
    matchesInterceptor,
} from "@co-company/http/interceptors";

const partnerKey = {
    ...createApiKeyInterceptor(() => process.env.PARTNER_API_KEY ?? "", "X-Partner-Key"),
    match: {
        host: "partner.example.net", // Coincide con partner.example.net y *.partner.example.net
        methods: ["POST", "PUT", "PATCH"],
    },
};

const stampRequestTime = createRequestInterceptor(
    (ctx) => {
        ctx.meta.customStartedAt = Temporal.Now.instant();
        ctx.headers["X-Request-Timestamp"] = ctx.startedAt.toString();
    },
    { name: "request-timestamp", match: "/v2/" },
);

const logSlowResponses = createResponseInterceptor(
    (res, ctx) => {
        const started = ctx.meta.customStartedAt as Temporal.Instant | undefined;
        if (started) {
            const elapsedMs = started.until(Temporal.Now.instant()).total("milliseconds");
            if (elapsedMs > 500) {
                console.warn(`Llamada lenta (${elapsedMs.toFixed(1)}ms): ${ctx.method} ${ctx.url} [${res.status}]`);
            }
        }
    },
    { name: "slow-response-monitor" },
);

const client = createHttpClient({
    interceptors: [partnerKey, stampRequestTime, logSlowResponses],
});

// Opcional: validar en pruebas si un matcher coincide con un contexto sintético
const shouldAttachKey = matchesInterceptor(partnerKey, {
    url: "https://sandbox.partner.example.net/orders",
    method: "POST",
    headers: {},
    correlationId: "corr-101",
    timeoutMs: 5000,
    attempt: 0,
    startedAt: Temporal.Now.instant(),
    meta: {},
});
console.log("Se adjunta clave de socio:", shouldAttachKey); // true
```

### Variante 2: transformación de errores y recuperación con `fallbackResponse`

```ts
import { isHttpError } from "@co-company/http/errors";
import { createErrorInterceptor, createInterceptor } from "@co-company/http/interceptors";

class BillingServiceError extends Error {
    constructor(
        public readonly status: number,
        public readonly correlationId: string,
        message: string,
    ) {
        super(message);
        this.name = "BillingServiceError";
    }
}

const mapDomainErrors = createErrorInterceptor(
    (error, ctx) => {
        if (isHttpError(error) && error.status === 422) {
            return {
                replaceError: new BillingServiceError(
                    error.status,
                    ctx.correlationId,
                    `Error de validación en ${ctx.method} ${ctx.url}`,
                ),
            };
        }
        return undefined;
    },
    { name: "billing-error-mapper", match: "/billing/" },
);

const cachedFeatureFlagsFallback = createInterceptor({
    name: "feature-flags-fallback",
    match: { methods: ["GET"], url: /\/feature-flags$/ },
    onError(_error, ctx) {
        return {
            fallbackResponse: {
                status: 200,
                statusText: "OK (Fallback)",
                ok: true,
                url: ctx.url,
                headers: new Headers({ "X-Fallback": "true" }),
                data: { darkMode: true, checkoutV2: false },
                correlationId: ctx.correlationId,
                durationMs: 0,
                attempts: ctx.attempt + 1,
            },
        };
    },
});
```

### Variante 3: composición reutilizable entre archivos

```ts
// shared/http-pipeline.ts
import {
    composeInterceptors,
    createBearerAuthInterceptor,
    createDefaultHeadersInterceptor,
    createErrorInterceptor,
    createLoggingInterceptor,
} from "@co-company/http/interceptors";

export function createInternalApiPipeline(
    getAccessToken: () => Promise<string>,
    logger: { debug?(m: string, meta?: Record<string, unknown>): void; info?(m: string, meta?: Record<string, unknown>): void; warn?(m: string, meta?: Record<string, unknown>): void },
) {
    return composeInterceptors(
        "internal-api-pipeline",
        [
            createDefaultHeadersInterceptor({ "X-Service-Mesh": "co-platform" }),
            createBearerAuthInterceptor(getAccessToken),
            createLoggingInterceptor(logger),
            createErrorInterceptor((error, ctx) => {
                if (error instanceof Error && error.message.includes("ECONNRESET")) {
                    // Indica a HttpClient que ejecute un reintento disparado por interceptor
                    if (!ctx.meta.resetRetried) {
                        ctx.meta.resetRetried = true;
                        return { retry: true };
                    }
                }
                return undefined;
            }),
        ],
        { match: { host: "internal.company.local" } },
    );
}
```

```ts
// services/orders.ts
import { createHttpClient } from "@co-company/http";
import { createInternalApiPipeline } from "./shared/http-pipeline.js";

const pipeline = createInternalApiPipeline(
    async () => tokenVault.read("orders-svc"),
    console,
);

const ordersClient = createHttpClient({
    baseUrl: "https://orders.internal.company.local",
    interceptors: [pipeline],
});

// Elimina todo el pipeline compuesto de forma limpia cuando ya no se necesite
ordersClient.removeInterceptor("internal-api-pipeline");
```
