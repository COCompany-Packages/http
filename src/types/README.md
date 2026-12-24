# Tipos e Interfaces Core (`src/types`)

Subpath de importación: `@co-company/http/types` (también re-exportado desde `@co-company/http`).

Este módulo centraliza todos los tipos e interfaces públicos compartidos por el cliente HTTP, interceptores, políticas de reintentos, errores, circuit breaker y adaptadores de frameworks. No emite código en tiempo de ejecución (*type-only*).

---

## Tipos primitivos y utilitarios

### `HttpMethod`

Unión literal con los métodos HTTP soportados por `@co-company/http`:

```ts
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
```

### `QueryParamPrimitive`, `QueryParamValue` y `QueryParams`

Tipos usados en `HttpRequestOptions.query` para construir query strings de forma segura:

| Nombre | Definición | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `QueryParamPrimitive` | `string \| number \| boolean` | *(tipo)* | Valores primitivos serializables a cadena en `URLSearchParams`. |
| `QueryParamValue` | `QueryParamPrimitive \| readonly QueryParamPrimitive[] \| null \| undefined` | *(tipo)* | Valor individual, lista repetible (`?tag=a&tag=b`) o `null`/`undefined` (omitidos automáticamente). |
| `QueryParams` | `Readonly<Record<string, QueryParamValue>>` | *(tipo)* | Diccionario de parámetros de consulta anexados a la URL. |

### `HttpResponseType`

Define cómo `HttpClient` parsea el cuerpo de la respuesta HTTP:

```ts
export type HttpResponseType = "json" | "text" | "arrayBuffer" | "blob" | "raw";
```

| Valor | Qué hace |
| --- | --- |
| `"json"` | Valor por defecto. Añade `Accept: application/json`, lee el texto e intenta `JSON.parse` (si el cuerpo no es JSON válido devuelve el texto plano; en `204`/`205` devuelve `undefined`). |
| `"text"` | Devuelve el cuerpo como `string` (`response.text()`). |
| `"arrayBuffer"` | Devuelve el cuerpo binario como `ArrayBuffer`. |
| `"blob"` | Devuelve el cuerpo como `Blob`. |
| `"raw"` | Devuelve la instancia nativa `Response` de Fetch sin consumir el stream del cuerpo. |

### `HttpInterceptorDisposer`

Función devuelta por `client.use(...)`, `client.useRequest(...)`, `client.useResponse(...)` y `client.useError(...)` para desregistrar dinámicamente el interceptor:

```ts
export type HttpInterceptorDisposer = () => void;
```

### `HttpInterceptorMatcher`

Filtro que determina si un `HttpInterceptor` aplica sobre una petición específica:

```ts
export type HttpInterceptorMatcher =
    | string
    | RegExp
    | {
          readonly methods?: readonly HttpMethod[] | undefined;
          readonly url?: string | RegExp | undefined;
          readonly host?: string | RegExp | undefined;
      }
    | ((context: HttpRequestContext) => boolean);
```

| Variante / Propiedad | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `string` | `string` | *(opcional)* | Coincide cuando `context.url.includes(matcher)`. |
| `RegExp` | `RegExp` | *(opcional)* | Coincide cuando `matcher.test(context.url)`. |
| `object.methods` | `readonly HttpMethod[] \| undefined` | Todos los métodos | Limita el interceptor a los verbos HTTP indicados. |
| `object.url` | `string \| RegExp \| undefined` | Cualquier URL | Filtra por subcadena o expresión regular contra `context.url`. |
| `object.host` | `string \| RegExp \| undefined` | Cualquier host | Filtra por coincidencia exacta o subdominio (`host.endsWith("." + matcher.host)`) o por `RegExp`. |
| `(context) => boolean` | `(context: HttpRequestContext) => boolean` | *(opcional)* | Predicado libre con acceso al `HttpRequestContext` completo. |

---

## Interfaces de configuración y ejecución

### `HttpLogger`

Interfaz estructural de logger compatible con `@co-company/logger`, Pino, Winston o `console`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `debug` | `((message: string, meta?: Record<string, unknown>) => void) \| undefined` | `undefined` | Registra el inicio de cada petición HTTP (y cabeceras redactadas si `logHeaders: true`). |
| `info` | `((message: string, meta?: Record<string, unknown>) => void) \| undefined` | `undefined` | Registra peticiones exitosas y transiciones de recuperación del `CircuitBreaker`. |
| `warn` | `((message: string, meta?: Record<string, unknown>) => void) \| undefined` | `undefined` | Registra errores de peticiones, aperturas del `CircuitBreaker` y rechazos. |
| `error` | `((message: string, meta?: Record<string, unknown>) => void) \| undefined` | `undefined` | Canal opcional para errores severos en integraciones personalizadas. |

---

### `RetryPolicyOptions`

Configuración de la política de reintentos usada en `HttpClientOptions.retry`, `HttpRequestOptions.retry` y `normalizeRetryPolicy`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `maxRetries` | `number \| undefined` | `2` | Número máximo de reintentos tras la petición inicial. |
| `baseDelayMs` | `number \| undefined` | `200` | Retardo base inicial en milisegundos del backoff exponencial. |
| `maxDelayMs` | `number \| undefined` | `5000` | Tope máximo en milisegundos entre reintentos (también acota `Retry-After`). |
| `jitter` | `boolean \| undefined` | `true` | Aplica jitter (`50%–100%`) al backoff exponencial para evitar tormentas de reintentos. |
| `retryableStatusCodes` | `readonly number[] \| undefined` | `[408, 425, 429, 500, 502, 503, 504]` | Códigos HTTP que activan un reintento automático. |
| `respectRetryAfter` | `boolean \| undefined` | `true` | Respeta la cabecera `Retry-After` (segundos o IMF-fixdate vía `Temporal`) cuando está presente. |
| `retryNonIdempotent` | `boolean \| undefined` | `false` | Permite reintentar `POST`/`PATCH` sin necesidad de `Idempotency-Key`. |
| `shouldRetry` | `((context: { readonly method: HttpMethod; readonly attempt: number; readonly maxRetries: number; readonly response?: Response \| undefined; readonly error?: unknown; readonly idempotencyKey?: string \| undefined }) => boolean) \| undefined` | `undefined` | Predicado personalizado que reemplaza la lógica estándar de decisión de reintento. |

---

### `HttpRequestContext`

Contexto mutable/observable pasado a los interceptores (`onRequest`, `onResponse`, `onError`) en cada intento de la petición.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `url` | `string` | Resuelta por `buildUrl` | URL completa del intento; los interceptores `onRequest` pueden modificarla. |
| `method` | `HttpMethod` | `req.method ?? "GET"` | Método HTTP del intento; modificable en `onRequest`. |
| `headers` | `Record<string, string>` | Cabeceras combinadas | Diccionario mutable de cabeceras del intento actual. |
| `body` | `unknown` | `req.body` | Cuerpo crudo antes de serialización JSON; modificable en `onRequest`. |
| `correlationId` | `string` | `req.correlationId ?? generateCorrelationId()` | Identificador de correlación inmutable para toda la petición. |
| `idempotencyKey` | `string \| undefined` | `req.idempotencyKey` | Clave de idempotencia asociada a la petición, si se proporcionó. |
| `timeoutMs` | `number` | `req.timeoutMs ?? client.timeoutMs` | Timeout efectivo en milisegundos para el intento. |
| `attempt` | `number` | `0` (incrementa en cada reintento) | Índice base-0 del intento actual. |
| `startedAt` | `Temporal.Instant` | `Temporal.Now.instant()` | Marca de tiempo exacta de inicio del intento actual (TC39 `Temporal`). |
| `meta` | `Record<string, unknown>` | Copia de `req.meta ?? {}` | Bolsa de estado mutable compartida entre todos los interceptores e intentos de una misma petición. |

---

### `HttpResponse<T = unknown>`

Objeto de respuesta enriquecido devuelto por `requestWithMeta<T>`, `head` y pasado a los interceptores `onResponse`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `status` | `number` | Código HTTP real | Código de estado HTTP de la respuesta (ej. `200`, `201`, `204`). |
| `statusText` | `string` | Texto HTTP real | Descripción textual del estado HTTP. |
| `ok` | `boolean` | `rawResponse.ok` | Indica si el código está en el rango `200–299`. |
| `url` | `string` | `rawResponse.url \|\| ctx.url` | URL final de la respuesta (incluyendo redirecciones si ocurrieron). |
| `headers` | `Headers` | `rawResponse.headers` | Instancia estándar `Headers` de la respuesta HTTP. |
| `data` | `T` | Cuerpo parseado (y validado con `parse`) | Datos útiles devueltos al consumidor. |
| `correlationId` | `string` | `ctx.correlationId` | ID de correlación utilizado en la petición. |
| `durationMs` | `number` | Calculado con `Temporal.Now.instant()` | Duración total acumulada de la petición (incluyendo reintentos) en milisegundos. |
| `attempts` | `number` | `attempt + 1` | Número total de intentos realizados (`1` si funcionó al primer intento). |

---

### `HttpErrorInterceptorResult<T = unknown>`

Valor de retorno opcional de un hook `onError` para controlar la recuperación tras un fallo.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `retry` | `boolean \| undefined` | `undefined` | Solicita a `HttpClient` reejecutar la petición una vez adicional (máximo 1 reintento por interceptor, ideal para renovar tokens ante `401`). |
| `replaceError` | `unknown` | `undefined` | Sustituye el error original por un error personalizado de dominio antes de relanzarlo. |
| `fallbackResponse` | `HttpResponse<T> \| undefined` | `undefined` | Recupera la petición devolviendo esta respuesta alternativa en lugar de lanzar una excepción. |

---

### `HttpInterceptor`

Contrato de un interceptor registrable en `HttpClientOptions.interceptors` o mediante `client.use(...)`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `name` | `string \| undefined` | `undefined` | Nombre identificador del interceptor (útil para depuración y `removeInterceptor(name)`). |
| `match` | `HttpInterceptorMatcher \| undefined` | `undefined` (todas las peticiones) | Filtro que restringe qué peticiones activan este interceptor. |
| `onRequest` | `((context: HttpRequestContext) => void \| Promise<void>) \| undefined` | `undefined` | Hook ejecutado antes de invocar `fetch`. |
| `onResponse` | `(<T>(response: HttpResponse<T>, context: HttpRequestContext) => void \| HttpResponse<T> \| Promise<void \| HttpResponse<T>>) \| undefined` | `undefined` | Hook ejecutado al recibir una respuesta exitosa; puede devolver una respuesta transformada. |
| `onError` | `((error: unknown, context: HttpRequestContext) => void \| HttpErrorInterceptorResult \| Promise<void \| HttpErrorInterceptorResult>) \| undefined` | `undefined` | Hook ejecutado ante cualquier fallo; puede reintentar, reemplazar el error o retornar un fallback. |

---

### `HttpClientOptions`

Opciones de inicialización para `new HttpClient(options)`, `createHttpClient(options)`, `client.extend(overrides)` y todos los adaptadores de frameworks.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `baseUrl` | `string \| undefined` | `undefined` | URL base antepuesta a rutas relativas. |
| `timeoutMs` | `number \| undefined` | `10000` | Timeout por defecto en milisegundos por intento. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Cabeceras base combinadas en todas las peticiones. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Política estándar (`maxRetries: 2`) | Configuración de reintentos o `false` para desactivarlos. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` (desactivado) | Instancia o configuración del circuit breaker compuesto con timeouts y reintentos. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Nombre de cabecera para propagar el ID de correlación. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` | Función generadora de IDs de correlación. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `[]` | Lista ordenada de interceptores del cliente. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Logger estructurado (adjunta automáticamente el interceptor de logging seguro). |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Implementación personalizada de Fetch. |

---

### `HttpRequestOptions<T = unknown>`

Opciones de una petición individual pasadas a `request`, `requestWithMeta` y (parcialmente) a `get`/`post`/`put`/`patch`/`delete`/`head`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `method` | `HttpMethod \| undefined` | `"GET"` | Método HTTP de la solicitud. |
| `path` | `string` | *(requerido)* | Ruta relativa respecto a `baseUrl` o URL absoluta. |
| `query` | `QueryParams \| undefined` | `undefined` | Parámetros de consulta serializados en la URL. |
| `headers` | `Readonly<Record<string, string \| undefined>> \| undefined` | `undefined` | Cabeceras específicas de esta petición. |
| `body` | `unknown` | `undefined` | Cuerpo de la petición (objetos planos se serializan a JSON automáticamente). |
| `responseType` | `HttpResponseType \| undefined` | `"json"` | Modo de interpretación del cuerpo de la respuesta. |
| `timeoutMs` | `number \| undefined` | `client.timeoutMs` (`10000`) | Timeout específico para esta petición en milisegundos. |
| `signal` | `AbortSignal \| undefined` | `undefined` | Señal externa de cancelación manual. |
| `correlationId` | `string \| undefined` | `generateCorrelationId()` | ID de correlación explícito para esta solicitud. |
| `idempotencyKey` | `string \| undefined` | `undefined` | Cabecera `Idempotency-Key` que habilita reintentos seguros en `POST`/`PATCH`. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | `client.options.retry` | Sobreescritura de política de reintentos o `false` para desactivarlos en esta petición. |
| `meta` | `Record<string, unknown> \| undefined` | `{}` | Metadatos iniciales compartidos con los interceptores durante toda la petición. |
| `parse` | `((data: unknown) => T) \| undefined` | `undefined` | Validador/transformador en tiempo de ejecución para garantizar el tipo `T` de la respuesta. |

---

## Ejemplo práctico completo

```ts
import { createHttpClient } from "@co-company/http/client";
import type {
    HttpClientOptions,
    HttpInterceptor,
    HttpLogger,
    HttpRequestOptions,
    HttpResponse,
    QueryParams,
} from "@co-company/http/types";

// 1. Implementar HttpLogger tipado con marcas temporales TC39 Temporal
const structuredLogger: HttpLogger = {
    debug: (msg, meta) => console.debug(Temporal.Now.instant().toString(), msg, meta),
    info: (msg, meta) => console.info(Temporal.Now.instant().toString(), msg, meta),
    warn: (msg, meta) => console.warn(Temporal.Now.instant().toString(), msg, meta),
    error: (msg, meta) => console.error(Temporal.Now.instant().toString(), msg, meta),
};

// 2. Definir un HttpInterceptor fuertemente tipado con matcher por objeto
const auditInterceptor: HttpInterceptor = {
    name: "audit-trail",
    match: {
        methods: ["POST", "PUT", "DELETE"], // Solo operaciones mutantes
        host: "api.cocompany.com", // Solo hacia el host oficial
    },
    onRequest(ctx) {
        ctx.headers["X-Audit-Started-At"] = ctx.startedAt.toString();
        ctx.meta.audited = true;
    },
    onResponse<T>(res: HttpResponse<T>) {
        return res;
    },
};

// 3. Declarar HttpClientOptions reutilizable
const clientConfig: HttpClientOptions = {
    baseUrl: "https://api.cocompany.com/v1", // URL base de la API
    timeoutMs: 8_000, // Timeout por defecto de 8s
    defaultHeaders: { "X-App": "inventory-cli" }, // Cabeceras base
    correlationIdHeader: "X-Correlation-Id", // Cabecera de trazabilidad
    retry: {
        maxRetries: 2, // Máximo 2 reintentos
        baseDelayMs: 200, // Backoff base 200ms
        maxDelayMs: 3_000, // Tope 3s
        jitter: true, // Con jitter
        respectRetryAfter: true, // Respeta Retry-After
    },
    circuitBreaker: {
        failureThreshold: 5,
        windowMs: 30_000,
        cooldownMs: 15_000,
    },
    interceptors: [auditInterceptor],
    logger: structuredLogger,
};

const client = createHttpClient(clientConfig);

// 4. Tipar QueryParams y HttpRequestOptions<T> con validador parse
interface Product {
    id: string;
    name: string;
}

const query: QueryParams = {
    category: "hardware",
    tags: ["featured", "in-stock"], // Se serializa como ?tags=featured&tags=in-stock
    archived: undefined, // Se omite automáticamente
};

const requestOptions: HttpRequestOptions<Product[]> = {
    method: "GET",
    path: "/products",
    query,
    responseType: "json",
    timeoutMs: 5_000,
    meta: { source: "catalog-sync" },
    parse: (raw) => (Array.isArray(raw) ? (raw as Product[]) : []),
};

const response: HttpResponse<Product[]> = await client.requestWithMeta(requestOptions);
console.info(`Productos cargados: ${response.data.length} en ${response.durationMs}ms`);
```
