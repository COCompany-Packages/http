# Cliente HTTP (`src/client`)

Subpath de importación: `@co-company/http/client` (también re-exportado desde `@co-company/http`).

Este módulo expone `HttpClient` y la función fábrica `createHttpClient`, implementando un cliente HTTP basado en Fetch sin dependencias externas, nativo en TC39 `Temporal` y con:

- **Reintentos conscientes de idempotencia** con backoff exponencial, jitter y soporte de `Retry-After`.
- **Circuit Breaker integrado** (`CircuitBreaker` o configuración declarativa) compuesto con timeouts y reintentos.
- **Interceptores dinámicos y estáticos** (`onRequest`, `onResponse`, `onError`) con filtrado por ruta/método/host y soporte de reintento único (por ejemplo, renovación de token OAuth2 ante `401`), reemplazo de errores y respuesta de fallback.
- **Trazabilidad automática** mediante `X-Correlation-Id` (configurable) e `Idempotency-Key`.
- **Serialización y parseo inteligente**: serializa automáticamente objetos planos a JSON añadiendo `Content-Type: application/json`, y parsea la respuesta según `responseType` (`json`, `text`, `arrayBuffer`, `blob`, `raw`) con validación opcional en tiempo de ejecución (`parse`).
- **Errores tipados** (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`).

---

## Ciclo de ejecución de una petición (`requestWithMeta`)

1. **Construcción de URL y cabeceras:** Resuelve `baseUrl + path + query` (si `path` comienza con `http://` o `https://`, ignora `baseUrl`). Aplica `Accept: application/json` (cuando `responseType === "json"`), la cabecera de correlación (`correlationIdHeader`), `defaultHeaders`, `Idempotency-Key` (si `req.idempotencyKey` existe) y las cabeceras de `req.headers`.
2. **Interceptores `onRequest`:** Ejecuta en orden los interceptores cuyo `match` coincida con el `HttpRequestContext`.
3. **Serialización del cuerpo:** Para métodos distintos de `GET` y `HEAD`, si `ctx.body` es un objeto plano (no `ArrayBuffer`, `ArrayBufferView`, `URLSearchParams`, `FormData`, `Blob` ni `ReadableStream`), lo serializa con `JSON.stringify` y añade `Content-Type: application/json` si no existe esa cabecera.
4. **Control del Circuit Breaker:** Si existe un `CircuitBreaker`, llama a `beforeRequest(ctx.url, ctx.method)`. Si está abierto, ejecuta los interceptores `onError` y lanza `CircuitBreakerOpenError`.
5. **Ejecución con `fetchImpl` y señal combinada:** Combina `AbortSignal.timeout(timeoutMs)` con `req.signal` mediante `AbortSignal.any(...)` y registra el resultado en el `CircuitBreaker`.
6. **Reintentos automáticos:** Si la respuesta no es `ok` o falla por red/timeout (nunca en aborto del usuario ni `HttpError` no reintentable), consulta `shouldRetryAttempt(...)`, espera `Retry-After` (acotado por `maxDelayMs`) o `computeBackoffDelayMs(...)` y reintenta.
7. **Parseo, validación y `onResponse`:** Si la respuesta no es `ok`, lanza `HttpError`. Si es `ok`, parsea el cuerpo (`204`/`205` devuelven `undefined`), ejecuta `req.parse(parsedBody)` si se configuró, construye `HttpResponse<T>` con `durationMs` calculado con `Temporal.Now.instant()` y ejecuta los interceptores `onResponse`.
8. **Normalización de errores y `onError`:** Normaliza errores desconocidos a `HttpAbortError`, `HttpTimeoutError` o `HttpNetworkError` y ejecuta los interceptores `onError`. Un interceptor puede devolver `fallbackResponse`, `replaceError` o `retry: true` (permitido como máximo 1 reintento de interceptor por petición).

---

## Exportaciones

### `createHttpClient(options?)`

Función fábrica recomendada que devuelve `new HttpClient(options)` (instancia independiente que **no** hereda el contexto global).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `HttpClientOptions \| undefined` | `{}` | Configuración base del cliente HTTP (ver tabla de `HttpClientOptions` más abajo). |

**Retorno:** `HttpClient`.

---

### Singleton global (`http`, `configureHttpClient`, `getHttpClient`, `isHttpClientConfigured`, `resetHttpClient`)

Permite configurar un único `HttpClient` general una sola vez en `root.ts` / `main.ts` (incluidos `interceptors`, `baseUrl`, `defaultHeaders`, `retry`, `circuitBreaker`, `logger`) e importar `http` desde cualquier archivo del proyecto:

| Símbolo | Firma | Qué hace |
| --- | --- | --- |
| `configureHttpClient(config)` | `(config: HttpClientOptions \| HttpClient) => HttpClient` | Configura o reemplaza la instancia global del proceso. |
| `http` | `GlobalHttpClient` | Fachada singleton estable (delega dinámicamente al cliente global activo; segura para importar antes de ejecutar `configureHttpClient`). |
| `getHttpClient()` | `() => HttpClient` | Devuelve la instancia global configurada (inicializada con defaults si aún no se configuró). |
| `isHttpClientConfigured()` | `() => boolean` | Indica si `configureHttpClient(...)` fue ejecutado y no reseteado. |
| `resetHttpClient()` | `() => void` | Limpia la instancia global (útil para pruebas unitarias aisladas). |

```ts
// 1. En el arranque de la aplicación (root.ts / main.ts)
import {
    configureHttpClient,
    createBearerAuthInterceptor,
    createRequestInterceptor,
} from "@co-company/http";
import { logger } from "@co-company/logger";

configureHttpClient({
    baseUrl: "https://api.cocompany.com/v1",
    timeoutMs: 8_000,
    defaultHeaders: { "X-Service": "orders-api" },
    logger,
    retry: { maxRetries: 2, baseDelayMs: 200 },
    circuitBreaker: { failureThreshold: 5, openTimeoutMs: 30_000 },
    interceptors: [
        createBearerAuthInterceptor(() => process.env.SERVICE_TOKEN ?? ""),
        createRequestInterceptor((ctx) => {
            ctx.headers["X-Region"] = "us-central1";
        }, { name: "region-header" }),
    ],
});

// 2. En cualquier servicio o módulo (sin volver a configurar nada)
import { createHttpClient, http } from "@co-company/http";

export async function listUsers() {
    // Usa automáticamente baseUrl, headers, interceptores, retry, circuitBreaker y logger globales
    return http.get<Array<{ id: string; name: string }>>("/users");
}

// También puedes registrar interceptores dinámicos o derivar con overrides:
const billingHttp = http.extend({ baseUrl: "https://billing.cocompany.com" });

// Mientras que `createHttpClient(...)` sigue siendo 100 % aislado (sin contexto global):
const externalHttp = createHttpClient({ baseUrl: "https://api.externa.com" });
```

---

### Clase `HttpClient`

#### Constructor `new HttpClient(options?)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `HttpClientOptions` | `{}` | Configuración inicial del cliente. Ver propiedades de `HttpClientOptions` en la tabla siguiente. |

#### Propiedades de `HttpClientOptions`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `baseUrl` | `string \| undefined` | `undefined` | URL base antepuesta a rutas relativas (las barras finales sobrantes se limpian automáticamente). |
| `timeoutMs` | `number \| undefined` | `10000` (mínimo `1`) | Tiempo máximo de espera por intento en milisegundos. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Cabeceras por defecto combinadas en todas las peticiones (pueden sobrescribirse por petición). |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Política por defecto (`maxRetries: 2`, `baseDelayMs: 200`, `maxDelayMs: 5000`, `jitter: true`) | Configuración de reintentos o `false` para desactivarlos por completo. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` (desactivado) | Instancia compartida de `CircuitBreaker`, objeto de opciones para crear uno internamente (heredando `logger` si existe), o `false`. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Nombre de la cabecera HTTP usada para propagar el identificador de correlación. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` (fallback con `Temporal.Now.instant()`) | Función generadora del `correlationId` cuando la petición no especifica uno. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `[]` | Lista ordenada de interceptores iniciales de petición, respuesta y error. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Logger estructurado: al proporcionarse, adjunta automáticamente `createLoggingInterceptor(logger)` y se propaga al `CircuitBreaker` si se creó por opciones. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Implementación personalizada de Fetch (útil para pruebas unitarias o adaptadores de transporte). |

---

#### Métodos de configuración e interceptores de `HttpClient`

##### `getCircuitBreaker()`

Devuelve la instancia activa de `CircuitBreaker` configurada en este cliente, o `null` si no tiene circuit breaker habilitado.

- **Parámetros:** ninguno.
- **Retorno:** `CircuitBreaker | null`.

##### `use(interceptor)`

Registra dinámicamente un `HttpInterceptor` (personalizado o integrado) al final de la cadena del cliente y devuelve una función `eject()` para removerlo.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `interceptor` | `HttpInterceptor` | *(requerido)* | Interceptor con hooks `onRequest`, `onResponse` y/o `onError` y filtro `match` opcional. |

**Retorno:** `HttpInterceptorDisposer` (`() => void`).

##### `useRequest(onRequest, options?)`

Atajo para registrar dinámicamente un interceptor solo de petición (`createRequestInterceptor`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `onRequest` | `(context: HttpRequestContext) => void \| Promise<void>` | *(requerido)* | Hook ejecutado antes de enviar cada petición que coincida con `options.match`. |
| `options` | `CustomInterceptorOptions \| undefined` | `{}` | Metadatos opcionales del interceptor (`name` y `match`). |

**Retorno:** `HttpInterceptorDisposer`.

##### `useResponse(onResponse, options?)`

Atajo para registrar dinámicamente un interceptor solo de respuesta (`createResponseInterceptor`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `onResponse` | `<T>(response: HttpResponse<T>, context: HttpRequestContext) => void \| HttpResponse<T> \| Promise<void \| HttpResponse<T>>` | *(requerido)* | Hook que inspecciona o transforma la respuesta antes de devolverla al llamador. |
| `options` | `CustomInterceptorOptions \| undefined` | `{}` | Metadatos opcionales del interceptor (`name` y `match`). |

**Retorno:** `HttpInterceptorDisposer`.

##### `useError(onError, options?)`

Atajo para registrar dinámicamente un interceptor solo de error (`createErrorInterceptor`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `onError` | `(error: unknown, context: HttpRequestContext) => void \| HttpErrorInterceptorResult \| Promise<void \| HttpErrorInterceptorResult>` | *(requerido)* | Hook capaz de registrar errores, ordenar un reintento (`{ retry: true }`), reemplazar el error (`{ replaceError }`) o devolver un fallback (`{ fallbackResponse }`). |
| `options` | `CustomInterceptorOptions \| undefined` | `{}` | Metadatos opcionales del interceptor (`name` y `match`). |

**Retorno:** `HttpInterceptorDisposer`.

##### `removeInterceptor(target)`

Elimina un interceptor previamente registrado por referencia de objeto o por su propiedad `name`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `target` | `HttpInterceptor \| string` | *(requerido)* | Instancia exacta del interceptor o nombre (`interceptor.name`) a eliminar. |

**Retorno:** `boolean` (`true` si se encontró y eliminó, `false` si no existía).

##### `getInterceptors()`

Devuelve una copia inmutable de los interceptores actualmente activos en el cliente.

- **Parámetros:** ninguno.
- **Retorno:** `readonly HttpInterceptor[]`.

##### `extend(overrides)`

Crea un nuevo `HttpClient` heredando configuración base, `defaultHeaders` (combinados) e interceptores activos (evitando duplicar el interceptor `"logging"` si `logger` ya estaba configurado).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `overrides` | `HttpClientOptions` | *(requerido)* | Opciones que sobrescriben o amplían la configuración del cliente padre. |

**Retorno:** `HttpClient`.

---

#### Métodos de ejecución de peticiones de `HttpClient`

##### Propiedades de `HttpRequestOptions<T>`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `method` | `HttpMethod \| undefined` | `"GET"` | Verbo HTTP de la petición. |
| `path` | `string` | *(requerido)* | Ruta relativa respecto a `baseUrl` o URL absoluta (`http://` / `https://`). |
| `query` | `QueryParams \| undefined` | `undefined` | Parámetros de query string; ignora `null`/`undefined` y soporta arrays repitiendo la clave. |
| `headers` | `Readonly<Record<string, string \| undefined>> \| undefined` | `undefined` | Cabeceras adicionales por petición (valores `undefined` se omiten). |
| `body` | `unknown` | `undefined` | Cuerpo de la petición; objetos planos se serializan a JSON automáticamente en métodos con cuerpo. |
| `responseType` | `HttpResponseType \| undefined` | `"json"` | Formato de parseo de la respuesta (`"json"`, `"text"`, `"arrayBuffer"`, `"blob"`, `"raw"`). |
| `timeoutMs` | `number \| undefined` | `this.timeoutMs` (`10000`) | Timeout específico para esta petición (mínimo `1` ms). |
| `signal` | `AbortSignal \| undefined` | `undefined` | Señal externa de cancelación combinada con el timeout interno. |
| `correlationId` | `string \| undefined` | `generateCorrelationId()` | Sobrescribe el identificador de correlación para esta petición. |
| `idempotencyKey` | `string \| undefined` | `undefined` | Valor enviado en la cabecera `Idempotency-Key`; habilita reintentos seguros incluso en `POST`/`PATCH`. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | `options.retry` del cliente | Sobrescribe o desactiva (`false`) la política de reintentos solo para esta petición. |
| `meta` | `Record<string, unknown> \| undefined` | `{}` | Bolsa mutable de metadatos compartida entre interceptores durante todos los intentos de la petición. |
| `parse` | `((data: unknown) => T) \| undefined` | `undefined` | Validador o transformador en tiempo de ejecución aplicado al cuerpo exitoso (por ejemplo, Zod). |

##### `requestWithMeta<T = unknown>(req)`

Ejecuta la petición completa y devuelve el sobre `HttpResponse<T>` con estado, cabeceras, datos, `correlationId`, `durationMs` y `attempts`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `req` | `HttpRequestOptions<T>` | *(requerido)* | Definición completa de la petición. |

**Retorno:** `Promise<HttpResponse<T>>`.

##### `request<T = unknown>(req)`

Ejecuta `requestWithMeta<T>(req)` y devuelve únicamente `response.data`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `req` | `HttpRequestOptions<T>` | *(requerido)* | Definición completa de la petición. |

**Retorno:** `Promise<T>`.

##### Métodos de conveniencia (`get`, `post`, `put`, `patch`, `delete`, `head`)

| Método | Parámetros | Por defecto | Qué hace | Retorno |
| --- | --- | --- | --- | --- |
| `get<T>(path, options?)` | `path: string`, `options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">` | `options = undefined` | Ejecuta una petición `GET` y devuelve el cuerpo tipado. | `Promise<T>` |
| `post<T>(path, body?, options?)` | `path: string`, `body?: unknown`, `options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">` | `body = undefined`, `options = undefined` | Ejecuta una petición `POST` con cuerpo opcional y devuelve el cuerpo tipado. | `Promise<T>` |
| `put<T>(path, body?, options?)` | `path: string`, `body?: unknown`, `options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">` | `body = undefined`, `options = undefined` | Ejecuta una petición `PUT` con cuerpo opcional y devuelve el cuerpo tipado. | `Promise<T>` |
| `patch<T>(path, body?, options?)` | `path: string`, `body?: unknown`, `options?: Omit<HttpRequestOptions<T>, "method" \| "path" \| "body">` | `body = undefined`, `options = undefined` | Ejecuta una petición `PATCH` con cuerpo opcional y devuelve el cuerpo tipado. | `Promise<T>` |
| `delete<T>(path, options?)` | `path: string`, `options?: Omit<HttpRequestOptions<T>, "method" \| "path">` | `options = undefined` | Ejecuta una petición `DELETE` (admite `body` dentro de `options`) y devuelve el cuerpo tipado. | `Promise<T>` |
| `head(path, options?)` | `path: string`, `options?: Omit<HttpRequestOptions<void>, "method" \| "path" \| "body" \| "responseType">` | `options = undefined` | Ejecuta una petición `HEAD` con `responseType: "text"` y devuelve los metadatos completos. | `Promise<HttpResponse<void>>` |

---

## Ejemplo práctico completo

```ts
import { createHttpClient } from "@co-company/http/client";

interface OrderResponse {
    id: string;
    total: number;
    status: "created" | "paid";
}

// 1. Crear el cliente base con todas las capacidades clave
const api = createHttpClient({
    // URL base para todas las rutas relativas
    baseUrl: "https://api.cocompany.com/v1",
    // Timeout por intento (8 segundos)
    timeoutMs: 8_000,
    // Cabeceras aplicadas en todas las peticiones
    defaultHeaders: {
        "X-Client-Name": "orders-worker",
    },
    // Nombre personalizado para propagar trazabilidad distribuida
    correlationIdHeader: "X-Correlation-Id",
    // Generador propio basado en Temporal (alternativo a crypto.randomUUID)
    generateCorrelationId: () => `ord-${Temporal.Now.instant().epochNanoseconds.toString(36)}`,
    // Política de reintentos con backoff exponencial, jitter y Retry-After
    retry: {
        maxRetries: 3, // Hasta 3 reintentos adicionales al intento inicial
        baseDelayMs: 200, // Retardo base de 200ms
        maxDelayMs: 4_000, // Tope máximo entre intentos
        jitter: true, // Evita thundering herd
        respectRetryAfter: true, // Respeta la cabecera Retry-After del servidor
    },
    // Circuit Breaker declarativo gestionado por el cliente
    circuitBreaker: {
        failureThreshold: 5,
        windowMs: 30_000,
        cooldownMs: 15_000,
        halfOpenMaxProbes: 2,
    },
    // Adjunta automáticamente el interceptor de logging seguro
    logger: console,
});

// 2. Registrar un interceptor dinámico con posibilidad de removerlo
const ejectTiming = api.useRequest(
    (ctx) => {
        ctx.meta.customStartedAt = Temporal.Now.instant();
        ctx.headers["X-Tenant-Id"] = "co-latam";
    },
    { name: "tenant-and-timing", match: { methods: ["POST", "GET"] } },
);

// 3. Crear un cliente especializado heredando configuración e interceptores
const billingApi = api.extend({
    defaultHeaders: { "X-Domain": "billing" },
    timeoutMs: 12_000,
});

// 4. Petición POST con Idempotency-Key (habilita reintentos seguros en POST) y validador parse
const createdOrder = await billingApi.post<OrderResponse>(
    "/orders",
    { customerId: "cus_123", total: 2500 },
    {
        idempotencyKey: "order-cus_123-0001", // Habilita reintentos seguros ante 5xx/red
        query: { dryRun: false }, // Se serializa como ?dryRun=false
        parse: (raw): OrderResponse => {
            const obj = raw as Record<string, unknown>;
            if (typeof obj?.id !== "string" || typeof obj?.total !== "number") {
                throw new Error("Respuesta de pedido inválida");
            }
            return {
                id: obj.id,
                total: obj.total,
                status: obj.status === "paid" ? "paid" : "created",
            };
        },
    },
);

// 5. Petición con metadatos completos (status, headers, durationMs, attempts)
const metaResponse = await billingApi.requestWithMeta<OrderResponse>({
    method: "GET",
    path: `/orders/${createdOrder.id}`,
});

console.info(
    `Pedido ${metaResponse.data.id} obtenido en ${metaResponse.durationMs}ms (intentos: ${metaResponse.attempts})`,
);

// 6. Desregistrar interceptor dinámico cuando ya no sea necesario
ejectTiming();
```
