> **Idioma:** [English](./client.md) | **Español** · [README del paquete](../../README.es.md)

# Cliente HTTP (`@co-company/http/client`)

```ts
import {
    HttpClient,
    createHttpClient,
    configureHttpClient,
    getHttpClient,
    isHttpClientConfigured,
    resetHttpClient,
    http,
    type GlobalHttpClient,
} from "@co-company/http/client";
```

Todo lo exportado por `@co-company/http/client` también se reexporta desde el punto de entrada raíz `@co-company/http` junto con tipos, errores, utilidades de reintentos, disyuntor (*circuit breaker*), interceptores y utilidades de OAuth2.

## Descripción General y Cuándo Usarlo

`HttpClient` es un cliente HTTP sin dependencias, nativo de TC39 `Temporal` y construido directamente sobre el estándar Fetch (`globalThis.fetch`). Ofrece:

- **Reintentos conscientes de la idempotencia** con *backoff* exponencial, *jitter* igual (50%–100%) y soporte para la cabecera `Retry-After`.
- **Integración nativa con Circuit Breaker** (por host, por ruta o mediante una instancia compartida de `CircuitBreaker`), evaluado antes de reservar temporizadores de *timeout*.
- **Interceptores componibles** (`onRequest`, `onResponse`, `onError`) con registro dinámico (`use`, `useRequest`, `useResponse`, `useError`), funciones de eliminación (*disposers*) y filtrado por ruta, método u host.
- **Propagación automática de correlation ID** (`X-Correlation-Id` por defecto) y soporte de cabecera `Idempotency-Key`.
- **Hook de parseo/validación en tiempo de ejecución** (`parse`) compatible con Zod o validadores propios, ejecutado fuera del manejo de errores de transporte.
- **Jerarquía de errores tipada** (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`).
- **Fachada singleton global (`http`)** para inicialización en `main.ts`/`root.ts` y reutilización limpia entre módulos y adaptadores de framework.

Usa `createHttpClient(...)` / `new HttpClient(...)` para clientes aislados (por ejemplo, microservicios o APIs de terceros independientes), `client.extend(...)` para derivar clientes con configuración, interceptores y disyuntor heredados, y `configureHttpClient(...)` + `http` cuando necesites un único cliente global resuelto de forma diferida.

---

## Flujo de Ejecución y Notas de Comportamiento

En cada intento dentro de `requestWithMeta<T>(req)`:

1. **Construcción de la URL**: Las rutas absolutas `http://` o `https://` omiten `baseUrl`. En caso contrario, se eliminan las barras finales de `baseUrl` y la ruta relativa se une con una sola `/`. Los parámetros de consulta con valor `null` o `undefined` se omiten; los arreglos se añaden con `URLSearchParams.append`.
2. **Precedencia de cabeceras** (fusión insensible a mayúsculas/minúsculas):
   1. `Accept: application/json` (solo cuando `responseType` es `"json"`).
   2. `options.defaultHeaders` (entradas cuyo valor no sea `undefined`).
   3. `correlationIdHeader` (por defecto `"X-Correlation-Id"`) — se aplica *después* de `defaultHeaders` para que siempre prevalezca sobre los valores por defecto.
   4. `Idempotency-Key` (cuando se proporciona `req.idempotencyKey`).
   5. `req.headers` (un valor `undefined` elimina la cabecera de forma insensible a mayúsculas/minúsculas).
   6. Modificaciones realizadas por interceptores `onRequest` en `ctx.headers`.
   7. `Content-Type: application/json` cuando se serializa un objeto plano en peticiones que no sean `GET`/`HEAD` y no exista ya una cabecera `content-type`.
3. **Serialización del cuerpo y repetibilidad**: En peticiones distintas de `GET`/`HEAD`, los objetos planos se serializan con `JSON.stringify`. `ArrayBuffer`, vistas de arreglos tipados (`ArrayBuffer.isView`), `URLSearchParams`, `FormData`, `Blob` y `ReadableStream` se envían sin modificar. Los cuerpos `ReadableStream` se marcan como no repetibles, deshabilitando reintentos automáticos y de interceptores.
4. **Control del Circuit Breaker**: Si está configurado, `circuitBreaker.beforeRequest(ctx.url, ctx.method)` se ejecuta antes de crear señales de *timeout*. Si rechaza la petición, se lanza `CircuitBreakerOpenError` (o pasa por los interceptores `onError`, que pueden devolver `fallbackResponse` o `replaceError`, sin permitir reintentos).
5. **Señal combinada de timeout y cancelación**: Se crea `AbortSignal.timeout(timeoutMs)` en cada intento y, si existe `req.signal`, se combina mediante `AbortSignal.any([userSignal, timeoutSignal])`.
6. **Manejo de errores de transporte y HTTP**:
   - Las peticiones canceladas por el usuario lanzan `HttpAbortError` y llaman a `releaseProbe(...)` (nunca se reintentan).
   - Los errores de *timeout* lanzan `HttpTimeoutError` y registran un fallo en el disyuntor.
   - Otros rechazos de `fetch` lanzan `HttpNetworkError` y registran un fallo en el disyuntor.
   - Las respuestas no-2xx registran un fallo en el disyuntor; si son reintentables, se cancela el cuerpo de la respuesta (`rawResponse.body?.cancel().catch(() => {})`), se espera `Retry-After` (limitado por `maxDelayMs`) o el *backoff* exponencial, y se reintenta.
   - Los interceptores `onError` pueden devolver `{ fallbackResponse }`, `{ replaceError }` o `{ retry: true }`. Los reintentos iniciados por interceptores están limitados a **1 reintento por petición** y se omiten si el cuerpo no es repetible.
7. **Parseo de la respuesta**:
   - `responseType: "raw"` devuelve el objeto `Response` sin procesar (incluso en `HEAD`, `204`, `205`, `304`).
   - `HEAD`, `204`, `205` y `304` devuelven `undefined` para los demás tipos de respuesta.
   - `"arrayBuffer"` devuelve `response.arrayBuffer()`; `"blob"` devuelve `response.blob()`; `"text"` devuelve `response.text()`.
   - `"json"` (por defecto) lee el texto; una cadena vacía devuelve `undefined`; si es JSON válido lo parsea y, de lo contrario, devuelve el texto sin procesar.
8. **Hooks posteriores al transporte**: `req.parse(parsedBody)` y los interceptores `onResponse` se ejecutan *fuera* del manejo de errores de transporte para que los fallos de validación o transformación nunca se clasifiquen erróneamente como `HttpNetworkError`, ni se registren dos veces en el disyuntor ni se reintenten.
9. **Medición temporal**: `durationMs` se calcula con `Temporal.Now.instant().epochMilliseconds - overallStart.epochMilliseconds`, y `attempts` es el conteo total de intentos en base 1.

---

## Referencia de API

### Símbolos Exportados (`@co-company/http/client`)

| Símbolo | Tipo | Firma / Contrato | Descripción |
| --- | --- | --- | --- |
| `HttpClient` | Clase | `new HttpClient(options?: HttpClientOptions)` | Cliente HTTP principal basado en Fetch con reintentos, disyuntor, interceptores y correlation IDs. |
| `createHttpClient` | Función | `(options?: HttpClientOptions) => HttpClient` | Función fábrica que devuelve `new HttpClient(options)`. |
| `configureHttpClient` | Función | `(config: HttpClientOptions \| HttpClient) => HttpClient` | Configura o reemplaza la instancia global de `HttpClient`. Devuelve la instancia activa. |
| `getHttpClient` | Función | `() => HttpClient` | Devuelve la instancia global de `HttpClient` (inicializa una por defecto de forma diferida si no está configurada). |
| `isHttpClientConfigured` | Función | `() => boolean` | Devuelve `true` después de llamar a `configureHttpClient(...)` y antes de `resetHttpClient()`. |
| `resetHttpClient` | Función | `() => void` | Limpia la instancia global de `HttpClient` y restablece el indicador de configuración (útil en pruebas unitarias). |
| `http` | Constante | `GlobalHttpClient` | Fachada singleton global estable cuyos métodos delegan dinámicamente en `getHttpClient()`. |
| `GlobalHttpClient` | Interfaz | Ver [Interfaz GlobalHttpClient](#interfaz-globalhttpclient) | Contrato público de métodos reflejado por `http` y `HttpClient`. |

### Valores por Defecto del Constructor de `HttpClient`

| Opción (`HttpClientOptions`) | Tipo | Por defecto | Notas |
| --- | --- | --- | --- |
| `baseUrl` | `string \| undefined` | `undefined` | Se antepone a rutas relativas; se eliminan las barras finales. |
| `timeoutMs` | `number \| undefined` | `10_000` | Se normaliza a un número finito `>= 1`; los valores no finitos vuelven a `10_000`. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Se fusionan de forma insensible a mayúsculas/minúsculas en cada petición. Prevalecen `correlationIdHeader` y `req.headers`. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Política por defecto (`maxRetries: 2`, `baseDelayMs: 200`, `maxDelayMs: 5000`, `jitter: true`) | Pasa `false` para deshabilitar los reintentos. Ver `@co-company/http/retry`. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `null` | Las instancias se reutilizan; los objetos de opciones crean un `CircuitBreaker` nuevo heredando `options.logger` salvo sobrescritura. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Nombre de cabecera para propagar el correlation ID de la petición. |
| `generateCorrelationId` | `(() => string) \| undefined` | Generador integrado | Usa `crypto.randomUUID()`, luego `crypto.getRandomValues()` UUID v4 y por último una cadena basada en `Temporal.Now.instant().epochNanoseconds`. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `[]` | Se copian a un arreglo mutable interno y se ejecutan en orden de registro. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Añade automáticamente `createLoggingInterceptor(options.logger)` como interceptor interno de logging. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Implementación personalizada de Fetch (útil para pruebas o runtimes específicos). |

### Métodos de `HttpClient`

| Método | Firma | Retorno | Descripción y Errores Lanzados |
| --- | --- | --- | --- |
| `getCircuitBreaker` | `()` | `CircuitBreaker \| null` | Devuelve la instancia activa de `CircuitBreaker` si está configurada, o `null`. |
| `use` | `(interceptor: HttpInterceptor)` | `HttpInterceptorDisposer` | Añade un interceptor y devuelve una función `eject()` para eliminarlo posteriormente. |
| `useRequest` | `(onRequest: (context: HttpRequestContext) => void \| Promise<void>, options?: CustomInterceptorOptions)` | `HttpInterceptorDisposer` | Atajo para registrar un interceptor de petición mediante `createRequestInterceptor`. `options` acepta `{ name?: string; match?: HttpInterceptorMatcher }`. |
| `useResponse` | `(onResponse: <T>(response: HttpResponse<T>, context: HttpRequestContext) => void \| HttpResponse<T> \| Promise<void \| HttpResponse<T>>, options?: CustomInterceptorOptions)` | `HttpInterceptorDisposer` | Atajo para registrar un interceptor de respuesta mediante `createResponseInterceptor`. |
| `useError` | `(onError: (error: unknown, context: HttpRequestContext) => void \| HttpErrorInterceptorResult \| Promise<void \| HttpErrorInterceptorResult>, options?: CustomInterceptorOptions)` | `HttpInterceptorDisposer` | Atajo para registrar un interceptor de error mediante `createErrorInterceptor`. |
| `removeInterceptor` | `(target: HttpInterceptor \| string)` | `boolean` | Elimina el primer interceptor que coincida por referencia o por `name`. Devuelve `true` si se eliminó. |
| `getInterceptors` | `()` | `readonly HttpInterceptor[]` | Devuelve una instantánea superficial de solo lectura con los interceptores activos. |
| `extend` | `(overrides: HttpClientOptions)` | `HttpClient` | Crea un cliente derivado que hereda opciones, disyuntor (salvo `overrides.circuitBreaker !== undefined`), `defaultHeaders` fusionadas sin distinción de mayúsculas/minúsculas e interceptores activos. Elimina el interceptor automático de logging del padre para evitar duplicados al cambiar o limpiar `logger`. |
| `requestWithMeta` | `<T = unknown>(req: HttpRequestOptions<T>)` | `Promise<HttpResponse<T>>` | Ejecuta una petición y devuelve la respuesta completa (`status`, `statusText`, `ok`, `url`, `headers`, `data`, `correlationId`, `durationMs`, `attempts`). Puede lanzar `HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`, errores de `req.parse` o errores de interceptores (`replaceError`). |
| `request` | `<T = unknown>(req: HttpRequestOptions<T>)` | `Promise<T>` | Llama a `requestWithMeta<T>(req)` y resuelve directamente a `res.data`. Lanza los mismos errores que `requestWithMeta`. |
| `get` | `<T = unknown>(path: string, options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">)` | `Promise<T>` | Envía una petición `GET` y devuelve `data`. |
| `post` | `<T = unknown>(path: string, body?: unknown, options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">)` | `Promise<T>` | Envía una petición `POST` con `body` opcional y devuelve `data`. |
| `put` | `<T = unknown>(path: string, body?: unknown, options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">)` | `Promise<T>` | Envía una petición `PUT` con `body` opcional y devuelve `data`. |
| `patch` | `<T = unknown>(path: string, body?: unknown, options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">)` | `Promise<T>` | Envía una petición `PATCH` con `body` opcional y devuelve `data`. |
| `delete` | `<T = unknown>(path: string, options?: Omit<HttpRequestOptions<T>, "method" \| "path">)` | `Promise<T>` | Envía una petición `DELETE` (admite `body` en `options`) y devuelve `data`. |
| `head` | `(path: string, options?: Omit<HttpRequestOptions<void>, "method" \| "path" \| "body" \| "responseType">)` | `Promise<HttpResponse<void>>` | Envía una petición `HEAD` con `responseType: "text"` y devuelve el objeto `HttpResponse<void>` completo (`data` es `undefined`). |

### Interfaz `GlobalHttpClient`

`GlobalHttpClient` refleja todos los métodos públicos de `HttpClient`: `getCircuitBreaker`, `use`, `useRequest`, `useResponse`, `useError`, `removeInterceptor`, `getInterceptors`, `extend`, `requestWithMeta`, `request`, `get`, `post`, `put`, `patch`, `delete` y `head`.

Como `http` delega cada llamada a `getHttpClient()`, es seguro importar `http` al principio de cualquier módulo incluso antes de que se ejecute `configureHttpClient(...)` durante el arranque de la aplicación.

> **Importante:** Los clientes independientes creados con `createHttpClient(...)` o `new HttpClient(...)` **no** heredan la configuración global salvo que se deriven mediante `http.extend(...)`.

### Utilidades Internas / de Adaptadores (`src/client/default.ts`, `src/client/headers.ts`)

Las siguientes utilidades existen en los archivos fuente del módulo y se usan internamente por `HttpClient` y los adaptadores de framework. **No** se reexportan desde `@co-company/http/client`:

| Archivo Fuente | Función | Firma | Propósito |
| --- | --- | --- | --- |
| `src/client/default.ts` | `extractHttpClientOptions` | `(options: HttpClientOptions) => { readonly overrides: HttpClientOptions; readonly hasOverrides: boolean }` | Extrae las claves definidas de `HttpClientOptions` desde un objeto de opciones de adaptador. |
| `src/client/default.ts` | `resolveAdapterHttpClient` | `(options?: HttpClientOptions & { readonly client?: HttpClient \| undefined }) => HttpClient` | Devuelve `options.client` si existe; si no, extiende/reutiliza el cliente global configurado o crea uno nuevo. |
| `src/client/headers.ts` | `findHeaderKey` | `(headers: Readonly<Record<string, string>>, name: string) => string \| undefined` | Busca la clave existente que coincida con `name` ignorando mayúsculas/minúsculas. |
| `src/client/headers.ts` | `hasHeader` | `(headers: Readonly<Record<string, string>>, name: string) => boolean` | Comprueba si existe una cabecera ignorando mayúsculas/minúsculas. |
| `src/client/headers.ts` | `getHeader` | `(headers: Readonly<Record<string, string>>, name: string) => string \| undefined` | Lee el valor de una cabecera ignorando mayúsculas/minúsculas. |
| `src/client/headers.ts` | `deleteHeader` | `(headers: Record<string, string>, name: string) => boolean` | Elimina todas las claves que coincidan con `name` ignorando mayúsculas/minúsculas; devuelve `true` si eliminó alguna. |
| `src/client/headers.ts` | `setHeader` | `(headers: Record<string, string>, name: string, value: string) => void` | Elimina duplicados con distinta capitalización y asigna `headers[name] = value`. |
| `src/client/headers.ts` | `setHeaderIfAbsent` | `(headers: Record<string, string>, name: string, value: string) => void` | Asigna `headers[name] = value` solo si no existe una coincidencia insensible a mayúsculas/minúsculas. |
| `src/client/headers.ts` | `mergeHeadersCaseInsensitive` | `(base?: Readonly<Record<string, string>>, overrides?: Readonly<Record<string, string \| undefined>>) => Record<string, string>` | Fusiona `base` y `overrides` ignorando mayúsculas/minúsculas; los valores `undefined` en `overrides` eliminan la cabecera. |

### Reexportaciones del Barrel Raíz (`@co-company/http`)

`src/index.ts` reexporta todos los símbolos públicos de:

- `./types/index.js` (`@co-company/http/types`)
- `./errors/index.js` (`@co-company/http/errors`)
- `./retry/index.js` (`@co-company/http/retry`)
- `./circuit-breaker/index.js` (`@co-company/http/circuit-breaker`)
- `./interceptors/index.js` (`@co-company/http/interceptors`)
- `./oauth2/index.js` (`@co-company/http/oauth2`)
- `./client/index.js` (`@co-company/http/client`)

---

## Ejemplos

### 1. Inicio Rápido — Cliente Aislado y Operaciones CRUD

```ts
import { createHttpClient } from "@co-company/http/client";

interface Invoice {
    readonly id: string;
    readonly totalCents: number;
    readonly status: "draft" | "issued" | "paid";
}

const billingClient = createHttpClient({
    baseUrl: "https://api.example.com/v1",
    timeoutMs: 8_000,
    defaultHeaders: {
        "X-Client-Name": "billing-web",
    },
});

// GET con parámetros de consulta tipados (incluyendo arreglos)
const invoices = await billingClient.get<Invoice[]>("/invoices", {
    query: { status: ["issued", "paid"], limit: 25, cursor: undefined },
});

// POST con Idempotency-Key para que los reintentos sean seguros en mutaciones
const created = await billingClient.post<Invoice>(
    "/invoices",
    { totalCents: 14_900, issuedAt: Temporal.Now.instant().toString() },
    { idempotencyKey: "inv-2026-12-31-0001" },
);

// HEAD devuelve HttpResponse<void> con cabeceras y metadatos de duración
const probe = await billingClient.head(`/invoices/${created.id}`);
console.log(probe.status, probe.correlationId, probe.durationMs, invoices.length);
```

### 2. Inicialización Global y Uso del Singleton entre Archivos

```ts
// main.ts (arranque de la aplicación)
import { configureHttpClient } from "@co-company/http/client";

configureHttpClient({
    baseUrl: "https://api.example.com",
    timeoutMs: 10_000,
    retry: { maxRetries: 3, baseDelayMs: 150, maxDelayMs: 3_000 },
    circuitBreaker: { failureThreshold: 5, cooldownMs: 15_000 },
    logger: console,
});
```

```ts
// orders.service.ts (seguro de importar antes de configureHttpClient)
import { http } from "@co-company/http/client";

// El cliente derivado hereda baseUrl, circuitBreaker, interceptores y defaultHeaders
const ordersClient = http.extend({
    baseUrl: "https://api.example.com/orders",
    defaultHeaders: { "X-Domain": "orders" },
    // Elimina explícitamente el logger heredado en este cliente
    logger: undefined,
});

export async function fetchOrderMeta(orderId: string) {
    return ordersClient.requestWithMeta<{ id: string; state: string }>({
        method: "GET",
        path: `/${orderId}`,
        parse: (raw) => {
            if (typeof raw !== "object" || raw === null || !("id" in raw)) {
                throw new Error("Carga útil de pedido inválida");
            }
            return raw as { id: string; state: string };
        },
    });
}
```

### 3. Interceptores Dinámicos, Filtrado y Eliminación

```ts
import { createHttpClient } from "@co-company/http/client";
import { isHttpError } from "@co-company/http/errors";

const api = createHttpClient({ baseUrl: "https://api.example.com" });

// Añade una cabecera de marca de tiempo solo en operaciones de escritura
const ejectTiming = api.useRequest(
    (ctx) => {
        ctx.headers["X-Request-Start"] = Temporal.Now.instant().toString();
        ctx.meta["traceTag"] = "checkout";
    },
    { name: "request-timestamp", match: { methods: ["POST", "PUT", "PATCH"] } },
);

// Convierte respuestas 404 en /catalog/ en una respuesta alternativa vacía
const ejectFallback = api.useError(
    (error, ctx) => {
        if (isHttpError(error) && error.status === 404) {
            return {
                fallbackResponse: {
                    status: 200,
                    statusText: "Fallback",
                    ok: true,
                    url: ctx.url,
                    headers: new Headers(),
                    data: [],
                    correlationId: ctx.correlationId,
                    durationMs:
                        Temporal.Now.instant().epochMilliseconds -
                        ctx.startedAt.epochMilliseconds,
                    attempts: ctx.attempt + 1,
                },
            };
        }
        return undefined;
    },
    { name: "catalog-404-fallback", match: "/catalog/" },
);

const items = await api.get<string[]>("/catalog/seasonal");
console.log(items);

// Limpieza de interceptores mediante disposer o por nombre
ejectTiming();
ejectFallback();
api.removeInterceptor("catalog-404-fallback");
```

### 4. Manejo de Errores, Cancelación y `fetchImpl` Personalizado

```ts
import { createHttpClient } from "@co-company/http/client";
import {
    isCircuitBreakerOpenError,
    isHttpAbortError,
    isHttpError,
    isHttpNetworkError,
    isHttpTimeoutError,
} from "@co-company/http/errors";

const controller = new AbortController();
const client = createHttpClient({
    baseUrl: "https://payments.example.com",
    timeoutMs: 5_000,
    circuitBreaker: { failureThreshold: 3, cooldownMs: 10_000 },
    fetchImpl: async (input, init) => {
        return globalThis.fetch(input, init);
    },
});

try {
    const receipt = await client.post<{ id: string }>(
        "/charges",
        { amountCents: 2_500 },
        {
            signal: controller.signal,
            idempotencyKey: "chg-98123",
            headers: { "X-Client-Name": undefined }, // elimina una cabecera heredada
        },
    );
    console.log("Cobrado:", receipt.id);
} catch (error) {
    if (isCircuitBreakerOpenError(error)) {
        console.warn(`Circuito ${error.circuitKey} abierto; reintentar en ${error.retryAfterMs}ms`);
    } else if (isHttpTimeoutError(error)) {
        console.error(`Tiempo agotado tras ${error.timeoutMs}ms (${error.correlationId})`);
    } else if (isHttpAbortError(error)) {
        console.info("La petición fue cancelada por el llamador");
    } else if (isHttpError(error)) {
        console.error(`HTTP ${error.status}: ${JSON.stringify(error.responseBody)}`);
    } else if (isHttpNetworkError(error)) {
        console.error("Fallo de transporte:", error.message);
    } else {
        throw error;
    }
}
```
