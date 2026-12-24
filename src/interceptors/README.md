# Interceptores (`src/interceptors`)

Subpath de importación: `@co-company/http/interceptors` (también re-exportado desde `@co-company/http`).

Este módulo provee utilidades para crear, filtrar y componer interceptores HTTP personalizados (`onRequest`, `onResponse`, `onError`), además de interceptores listos para producción (autenticación Bearer, API Key, cabeceras por defecto y logging estructurado con redacción automática de credenciales).

---

## Tipos e interfaces exportados

### `CustomInterceptorOptions`

Opciones de identificación y filtrado compartidas por las fábricas `createRequestInterceptor`, `createResponseInterceptor` y `createErrorInterceptor`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `name` | `string \| undefined` | `undefined` | Nombre único o descriptivo del interceptor (permite removerlo luego con `client.removeInterceptor(name)`). |
| `match` | `HttpInterceptorMatcher \| undefined` | `undefined` (aplica a todas las peticiones) | Filtro opcional por subcadena de URL, `RegExp`, regla `{ methods, url, host }` o predicado `(ctx) => boolean`. |

### `LoggingInterceptorOptions`

Configuración del interceptor de logging estructurado creado por `createLoggingInterceptor`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `logHeaders` | `boolean \| undefined` | `false` | Cuando es `true`, incluye las cabeceras de la petición (con valores sensibles redactados como `"[REDACTED]"`) en el log `debug`. |
| `redactedHeaders` | `readonly string[] \| undefined` | `[]` (se suman a la lista por defecto) | Nombres adicionales de cabeceras (insensibles a mayúsculas) que deben redactarse además de las predeterminadas: `authorization`, `proxy-authorization`, `cookie`, `set-cookie`, `x-api-key`. |

---

## Funciones exportadas

### `matchesInterceptor(interceptor, ctx)`

Evalúa si un `HttpInterceptor` debe ejecutarse para el `HttpRequestContext` actual según su propiedad `match`.
- Sin `match`: devuelve `true`.
- `function`: devuelve `matcher(ctx)`.
- `string`: devuelve `ctx.url.includes(matcher)`.
- `RegExp`: devuelve `matcher.test(ctx.url)`.
- Objeto `{ methods?, url?, host? }`: exige todas las condiciones definidas; en `host` tipo `string`, coincide tanto con coincidencia exacta (`host === matcher.host`) como con subdominios (`host.endsWith("." + matcher.host)`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `interceptor` | `HttpInterceptor` | *(requerido)* | Interceptor cuya regla `match` se desea evaluar. |
| `ctx` | `HttpRequestContext` | *(requerido)* | Contexto actual de la petición (`url`, `method`, `headers`, etc.). |

**Retorno:** `boolean`.

---

### `createInterceptor(definition)`

Crea una copia superficial tipada de un `HttpInterceptor` completo (puede combinar `onRequest`, `onResponse`, `onError`, `name` y `match`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `definition` | `HttpInterceptor` | *(requerido)* | Definición completa del interceptor personalizado. |

**Retorno:** `HttpInterceptor`.

---

### `createRequestInterceptor(onRequest, options?)`

Crea un `HttpInterceptor` especializado únicamente en la fase `onRequest`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `onRequest` | `(context: HttpRequestContext) => void \| Promise<void>` | *(requerido)* | Función síncrona o asíncrona que puede inspeccionar o mutar `context.headers`, `context.url`, `context.body` o `context.meta`. |
| `options` | `CustomInterceptorOptions` | `{}` | Configuración opcional de `name` y `match`. |

**Retorno:** `HttpInterceptor`.

---

### `createResponseInterceptor(onResponse, options?)`

Crea un `HttpInterceptor` especializado únicamente en la fase `onResponse`, capaz de inspeccionar o devolver una versión transformada de `HttpResponse<T>`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `onResponse` | `<T>(response: HttpResponse<T>, context: HttpRequestContext) => void \| HttpResponse<T> \| Promise<void \| HttpResponse<T>>` | *(requerido)* | Hook ejecutado tras una respuesta `2xx`. Si retorna un nuevo `HttpResponse<T>`, reemplaza la respuesta actual. |
| `options` | `CustomInterceptorOptions` | `{}` | Configuración opcional de `name` y `match`. |

**Retorno:** `HttpInterceptor`.

---

### `createErrorInterceptor(onError, options?)`

Crea un `HttpInterceptor` especializado únicamente en la fase `onError`, capaz de ordenar un reintento (`{ retry: true }`), reemplazar el error (`{ replaceError }`) o recuperarse devolviendo una respuesta alternativa (`{ fallbackResponse }`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `onError` | `(error: unknown, context: HttpRequestContext) => void \| HttpErrorInterceptorResult \| Promise<void \| HttpErrorInterceptorResult>` | *(requerido)* | Hook ejecutado cuando ocurre un error HTTP, de red, de timeout o de circuit breaker. |
| `options` | `CustomInterceptorOptions` | `{}` | Configuración opcional de `name` y `match`. |

**Retorno:** `HttpInterceptor`.

---

### `composeInterceptors(name, interceptors, options?)`

Compone múltiples interceptores en un único `HttpInterceptor` reutilizable que los ejecuta en orden respetando el `match` individual de cada interceptor y el `match` externo de la composición.
- En `onRequest`: ejecuta secuencialmente todos los interceptores coincidentes.
- En `onResponse`: encadena las transformaciones de `HttpResponse<T>`.
- En `onError`: si algún interceptor devuelve `fallbackResponse`, retorna inmediatamente ese resultado; si reemplaza el error (`replaceError`), pasa el error reemplazado a los siguientes interceptores; si alguno solicita `retry: true`, combina la decisión final.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `name` | `string` | *(requerido)* | Nombre asignado al interceptor compuesto resultante. |
| `interceptors` | `readonly HttpInterceptor[]` | *(requerido)* | Arreglo ordenado de interceptores a componer. |
| `options` | `{ readonly match?: HttpInterceptorMatcher \| undefined }` | `{}` | Filtro `match` global aplicado antes de evaluar la cadena interna. |

**Retorno:** `HttpInterceptor`.

---

### `createBearerAuthInterceptor(getToken, options?)`

Interceptor integrado (`name: "bearer-auth"`) que obtiene dinámicamente un token y lo inyecta en la cabecera de autorización (`"${scheme} ${token}"`) si el token no está vacío tras aplicar `.trim()`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `getToken` | `() => string \| Promise<string>` | *(requerido)* | Función síncrona o asíncrona que devuelve el token vigente. |
| `options` | `{ readonly headerName?: string; readonly scheme?: string }` | `{}` | Configuración del nombre de cabecera y esquema de autenticación. |
| `options.headerName` | `string \| undefined` | `"Authorization"` | Nombre de la cabecera HTTP donde se escribe el token. |
| `options.scheme` | `string \| undefined` | `"Bearer"` | Prefijo de esquema antepuesto al token (ej. `"Bearer"`, `"Token"`). |

**Retorno:** `HttpInterceptor`.

---

### `createApiKeyInterceptor(apiKey, headerName?)`

Interceptor integrado (`name: "api-key"`) que inyecta una clave API estática o resuelta dinámicamente en la cabecera indicada (si el valor recortado no está vacío).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `apiKey` | `string \| (() => string \| Promise<string>)` | *(requerido)* | Valor estático de la API Key o función síncrona/asíncrona que la resuelve en cada petición. |
| `headerName` | `string` | `"X-API-Key"` | Nombre de la cabecera donde se inserta la clave API. |

**Retorno:** `HttpInterceptor`.

---

### `createDefaultHeadersInterceptor(headers)`

Interceptor integrado (`name: "default-headers"`) que inyecta cabeceras estáticas solo cuando la clave exacta todavía no está definida en `ctx.headers`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `headers` | `Readonly<Record<string, string>>` | *(requerido)* | Mapa de cabeceras por defecto a aplicar sin sobrescribir cabeceras ya existentes. |

**Retorno:** `HttpInterceptor`.

---

### `createLoggingInterceptor(logger, options?)`

Interceptor integrado (`name: "logging"`) compatible con `@co-company/logger`, Pino, Winston o `console`.
- `onRequest`: llama a `logger.debug?.("HTTP request started", { method, url, correlationId, attempt, headers? })`.
- `onResponse`: llama a `logger.info?.("HTTP request completed", { method, url, status, durationMs, attempts, correlationId })`.
- `onError`: llama a `logger.warn?.("HTTP request failed", { method, url, correlationId, attempt, error })`.

Redacta automáticamente `authorization`, `proxy-authorization`, `cookie`, `set-cookie` y `x-api-key` (más los indicados en `options.redactedHeaders`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `logger` | `HttpLogger` | *(requerido)* | Instancia de logger estructurado con métodos opcionales `debug`, `info`, `warn`, `error`. |
| `options` | `LoggingInterceptorOptions` | `{}` | Controla `logHeaders` (por defecto `false`) y cabeceras extra a redactar en `redactedHeaders`. |

**Retorno:** `HttpInterceptor`.

---

## Ejemplo práctico completo

```ts
import { createHttpClient } from "@co-company/http/client";
import { isHttpError } from "@co-company/http/errors";
import {
    composeInterceptors,
    createApiKeyInterceptor,
    createBearerAuthInterceptor,
    createDefaultHeadersInterceptor,
    createErrorInterceptor,
    createInterceptor,
    createLoggingInterceptor,
    createRequestInterceptor,
    createResponseInterceptor,
} from "@co-company/http/interceptors";

// 1. Interceptor personalizado de petición con filtro match por host y métodos
const signatureInterceptor = createRequestInterceptor(
    (ctx) => {
        // Añade marca de tiempo Temporal en la cabecera de auditoría
        ctx.headers["X-Request-Timestamp"] = Temporal.Now.instant().toString();
        ctx.meta.signed = true;
    },
    {
        name: "request-signature", // Permite identificar o remover el interceptor luego
        match: {
            host: "cocompany.com", // Coincide con cocompany.com y *.cocompany.com
            methods: ["POST", "PUT", "PATCH"], // Solo operaciones de escritura
        },
    },
);

// 2. Interceptor personalizado de respuesta para registrar métricas de latencia
const metricsInterceptor = createResponseInterceptor(
    (res, ctx) => {
        const elapsedMs =
            Temporal.Now.instant().epochMilliseconds - ctx.startedAt.epochMilliseconds;
        console.info(`[METRICS] ${ctx.method} ${res.url} -> ${res.status} (${elapsedMs}ms)`);
        return res;
    },
    { name: "response-metrics" },
);

// 3. Interceptor personalizado de error con fallback para degradación controlada
const catalogFallbackInterceptor = createErrorInterceptor(
    (error, ctx) => {
        if (isHttpError(error) && error.status === 503) {
            // Devuelve una respuesta de respaldo en lugar de propagar la excepción
            return {
                fallbackResponse: {
                    status: 200,
                    statusText: "OK (Fallback)",
                    ok: true,
                    url: ctx.url,
                    headers: new Headers({ "X-Fallback": "true" }),
                    data: { items: [], degraded: true },
                    correlationId: ctx.correlationId,
                    durationMs: 0,
                    attempts: ctx.attempt + 1,
                },
            };
        }
        return undefined;
    },
    {
        name: "catalog-fallback",
        match: "/catalog", // Solo aplica cuando la URL contiene "/catalog"
    },
);

// 4. Interceptor completo con múltiples fases (onRequest + onError)
const domainErrorMapper = createInterceptor({
    name: "domain-error-mapper",
    match: (ctx) => ctx.url.includes("/v1/"),
    onError(error) {
        if (isHttpError(error) && error.status === 404) {
            return { replaceError: new Error(`Recurso no encontrado (${error.url})`) };
        }
        return undefined;
    },
});

// 5. Composición de interceptores de seguridad y trazabilidad en un solo bloque
const securityStack = composeInterceptors(
    "security-stack",
    [
        createDefaultHeadersInterceptor({ "X-Region": "us-east-1" }),
        createBearerAuthInterceptor(async () => "eyJhbGciOi...", {
            headerName: "Authorization",
            scheme: "Bearer",
        }),
        createApiKeyInterceptor(() => process.env.PARTNER_API_KEY ?? "", "X-Partner-Key"),
        signatureInterceptor,
    ],
    { match: { host: "cocompany.com" } },
);

// 6. Logging estructurado redactando cabeceras sensibles y personalizadas
const safeLogger = createLoggingInterceptor(console, {
    logHeaders: true, // Registra cabeceras redactadas en debug
    redactedHeaders: ["x-partner-key", "x-session-secret"], // Se suman a las 5 cabeceras por defecto
});

const client = createHttpClient({
    baseUrl: "https://api.cocompany.com/v1",
    interceptors: [
        securityStack,
        metricsInterceptor,
        catalogFallbackInterceptor,
        domainErrorMapper,
        safeLogger,
    ],
});
```
