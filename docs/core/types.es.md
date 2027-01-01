> **Idioma:** [English](./types.md) | **Español** · [README del paquete](../../README.es.md)

# Tipos Principales (`@co-company/http/types`)

```ts
import type {
    HttpMethod,
    QueryParamPrimitive,
    QueryParamValue,
    QueryParams,
    HttpResponseType,
    HttpLogger,
    RetryPolicyOptions,
    HttpRequestContext,
    HttpResponse,
    HttpErrorInterceptorResult,
    HttpInterceptorMatcher,
    HttpInterceptorDisposer,
    HttpInterceptor,
    HttpClientOptions,
    HttpRequestOptions,
} from "@co-company/http/types";
```

## Descripción General y Cuándo Usarlo

`@co-company/http/types` no contiene **código en tiempo de ejecución**: únicamente alias de tipos e interfaces de TypeScript compartidos entre el cliente HTTP, interceptores, políticas de reintento, disyuntor (*circuit breaker*), utilidades OAuth2 y adaptadores de framework.

Usa este subpath cuando necesites tipar objetos de configuración, interceptores personalizados, adaptadores de logger, envoltorios de respuesta o servicios reutilizables sin importar módulos de ejecución.

---

## Referencia de API

### Alias de Tipos Exportados

| Símbolo | Definición | Descripción |
| --- | --- | --- |
| `HttpMethod` | `"GET" \| "POST" \| "PUT" \| "PATCH" \| "DELETE" \| "HEAD" \| "OPTIONS"` | Verbos HTTP soportados. |
| `QueryParamPrimitive` | `string \| number \| boolean` | Valores primitivos serializados en parámetros de consulta. |
| `QueryParamValue` | `QueryParamPrimitive \| readonly QueryParamPrimitive[] \| null \| undefined` | Valor permitido para parámetros de consulta (`null`/`undefined` se omiten; los arreglos repiten la clave). |
| `QueryParams` | `Readonly<Record<string, QueryParamValue>>` | Mapa de solo lectura con parámetros de consulta. |
| `HttpResponseType` | `"json" \| "text" \| "arrayBuffer" \| "blob" \| "raw"` | Controla cómo `HttpClient` lee y parsea el cuerpo de `Response`. |
| `HttpInterceptorMatcher` | `string \| RegExp \| { readonly methods?: readonly HttpMethod[] \| undefined; readonly url?: string \| RegExp \| undefined; readonly host?: string \| RegExp \| undefined } \| ((context: HttpRequestContext) => boolean)` | Filtro que restringe qué peticiones disparan un interceptor. |
| `HttpInterceptorDisposer` | `() => void` | Función de limpieza devuelta por `client.use(...)` (y atajos) para dar de baja un interceptor. |

### `HttpLogger`

Interfaz estructural de logger compatible con `@co-company/logger`, Pino, Winston o `console`.

| Método | Firma | Requerido |
| --- | --- | --- |
| `debug` | `debug?(message: string, meta?: Record<string, unknown>): void` | No |
| `info` | `info?(message: string, meta?: Record<string, unknown>): void` | No |
| `warn` | `warn?(message: string, meta?: Record<string, unknown>): void` | No |
| `error` | `error?(message: string, meta?: Record<string, unknown>): void` | No |

### `RetryPolicyOptions`

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `maxRetries` | `number \| undefined` | `2` | Máximo de intentos de reintento tras la petición inicial. |
| `baseDelayMs` | `number \| undefined` | `200` | Retardo inicial del *backoff* exponencial en milisegundos. |
| `maxDelayMs` | `number \| undefined` | `5000` | Límite máximo del *backoff* en milisegundos. |
| `jitter` | `boolean \| undefined` | `true` | Aplica *jitter* igual (50%–100% del retardo) para evitar tormentas de reintentos. |
| `retryableStatusCodes` | `readonly number[] \| undefined` | `[408, 425, 429, 500, 502, 503, 504]` | Códigos de estado HTTP elegibles para reintento automático. |
| `respectRetryAfter` | `boolean \| undefined` | `true` | Respeta las cabeceras HTTP `Retry-After` cuando están presentes. |
| `retryNonIdempotent` | `boolean \| undefined` | `false` | Permite reintentar métodos no idempotentes incluso sin `Idempotency-Key`. |
| `shouldRetry` | `((context: { readonly method: HttpMethod; readonly attempt: number; readonly maxRetries: number; readonly response?: Response \| undefined; readonly error?: unknown; readonly idempotencyKey?: string \| undefined }) => boolean) \| undefined` | `undefined` | Predicado personalizado que reemplaza la lógica por defecto de idempotencia y códigos de estado. |

### `HttpRequestContext`

Contexto pasado a los hooks de interceptores (`onRequest`, `onResponse`, `onError`) y a los predicados de filtrado.

| Propiedad | Tipo | Mutabilidad | Descripción |
| --- | --- | --- | --- |
| `url` | `string` | Mutable | URL resuelta completamente para el intento actual. |
| `method` | `HttpMethod` | Mutable | Método HTTP para el intento actual. |
| `headers` | `Record<string, string>` | Mutable | Mapa de cabeceras normalizadas que se enviarán en `fetch`. |
| `body` | `unknown` | Mutable (opcional) | Cuerpo sin serializar antes de la conversión a JSON. |
| `correlationId` | `string` | Solo lectura | Correlation ID propagado mediante `correlationIdHeader`. |
| `idempotencyKey` | `string \| undefined` | Solo lectura | Clave opcional `Idempotency-Key` suministrada en la petición. |
| `timeoutMs` | `number` | Solo lectura | Timeout efectivo por intento en milisegundos. |
| `attempt` | `number` | Solo lectura | Índice de intento en base 0 (`0` en el primer intento). |
| `startedAt` | `Temporal.Instant` | Solo lectura | Marca `Temporal.Instant` registrada al iniciar el intento actual. |
| `meta` | `Record<string, unknown>` | Contenido mutable | Contenedor de metadatos por petición compartido entre intentos e interceptores. |

### `HttpResponse<T = unknown>`

Respuesta completa devuelta por `requestWithMeta<T>()` y `head()`.

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `status` | `number` | Código de estado HTTP. |
| `statusText` | `string` | Texto de estado HTTP de la `Response` de Fetch. |
| `ok` | `boolean` | `true` para códigos de estado 2xx. |
| `url` | `string` | URL final de la respuesta (`rawResponse.url` o `ctx.url`). |
| `headers` | `Headers` | Instancia estándar `Headers` de Fetch. |
| `data` | `T` | Cuerpo parseado (y opcionalmente validado con `parse`). |
| `correlationId` | `string` | Correlation ID asociado a la petición. |
| `durationMs` | `number` | Milisegundos totales transcurridos entre todos los intentos, medidos con `Temporal.Now.instant()`. |
| `attempts` | `number` | Número total de intentos ejecutados en base 1. |

### `HttpErrorInterceptorResult<T = unknown>`

Valor devuelto por el hook `HttpInterceptor.onError`.

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `retry` | `boolean \| undefined` | Solicita a `HttpClient` volver a ejecutar la petición una vez (p. ej., tras renovar un token OAuth2). Se ignora con cuerpos `ReadableStream` no repetibles. |
| `replaceError` | `unknown` | Reemplaza el error activo por un error de dominio personalizado antes de pasarlo a los siguientes interceptores o relanzarlo. |
| `fallbackResponse` | `HttpResponse<T> \| undefined` | Se recupera del fallo devolviendo una `HttpResponse<T>` sintética en lugar de lanzar error. |

### `HttpInterceptor`

| Propiedad / Hook | Tipo | Requerido | Descripción |
| --- | --- | --- | --- |
| `name` | `string \| undefined` | No | Identificador opcional para habilitar `removeInterceptor(name)`. |
| `match` | `HttpInterceptorMatcher \| undefined` | No | Restringe qué peticiones invocan este interceptor. |
| `onRequest` | `onRequest?(context: HttpRequestContext): void \| Promise<void>` | No | Se ejecuta antes del `fetch` de cada intento (puede mutar `url`, `method`, `headers`, `body`, `meta`). |
| `onResponse` | `onResponse?<T>(response: HttpResponse<T>, context: HttpRequestContext): void \| HttpResponse<T> \| Promise<void \| HttpResponse<T>>` | No | Se ejecuta tras el parseo y `req.parse`; puede devolver una `HttpResponse<T>` de reemplazo. |
| `onError` | `onError?(error: unknown, context: HttpRequestContext): void \| HttpErrorInterceptorResult \| Promise<void \| HttpErrorInterceptorResult>` | No | Se ejecuta cuando un error no se reintenta automáticamente; puede reintentar una vez, reemplazar el error o devolver una respuesta alternativa. |

### `HttpClientOptions`

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `baseUrl` | `string \| undefined` | `undefined` | URL base opcional antepuesta a las rutas relativas. |
| `timeoutMs` | `number \| undefined` | `10000` | Timeout por intento en milisegundos. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Cabeceras por defecto fusionadas sin distinción de mayúsculas/minúsculas. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Política por defecto | Configuración de reintentos o `false` para deshabilitarlos. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Instancia de disyuntor, objeto de opciones o `false` para deshabilitar. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Nombre de cabecera para propagar el correlation ID. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` (+ respaldos) | Función generadora personalizada de correlation ID. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Lista ordenada de interceptores ejecutados por petición. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Logger opcional; adjunta automáticamente un interceptor de logging. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Implementación personalizada de la API Fetch. |

### `HttpRequestOptions<T = unknown>`

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `method` | `HttpMethod \| undefined` | `"GET"` | Método HTTP de la petición. |
| `path` | `string` | Requerido | Ruta relativa (unida con `baseUrl`) o URL absoluta `http(s)://`. |
| `query` | `QueryParams \| undefined` | `undefined` | Parámetros de consulta añadidos a la URL. |
| `headers` | `Readonly<Record<string, string \| undefined>> \| undefined` | `undefined` | Cabeceras por petición (`undefined` elimina una cabecera heredada). |
| `body` | `unknown` | `undefined` | Cuerpo de la petición (los objetos planos se serializan a JSON fuera de `GET`/`HEAD`). |
| `responseType` | `HttpResponseType \| undefined` | `"json"` | Estrategia de parseo del cuerpo. |
| `timeoutMs` | `number \| undefined` | `timeoutMs` del cliente | Sobrescritura de timeout en milisegundos para esta petición. |
| `signal` | `AbortSignal \| undefined` | `undefined` | Señal externa de cancelación combinada con la señal de timeout. |
| `correlationId` | `string \| undefined` | Generado | Sobrescritura explícita del correlation ID. |
| `idempotencyKey` | `string \| undefined` | `undefined` | Valor enviado en `Idempotency-Key`; habilita reintentos seguros en métodos no idempotentes. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | `retry` del cliente | Sobrescritura de la política de reintentos o `false` para deshabilitar. |
| `meta` | `Record<string, unknown> \| undefined` | `{}` | Metadatos iniciales copiados a `HttpRequestContext.meta`. |
| `parse` | `((data: unknown) => T) \| undefined` | `undefined` | Validador/parseador en tiempo de ejecución (p. ej., `(d) => schema.parse(d)` con Zod). |

---

## Ejemplos

### 1. Tipado de Configuración Reutilizable de Servicio

```ts
import type { HttpClientOptions, HttpLogger } from "@co-company/http/types";

const structuredLogger: HttpLogger = {
    info: (message, meta) => console.info(message, meta),
    warn: (message, meta) => console.warn(message, meta),
    error: (message, meta) => console.error(message, meta),
};

export const partnerClientConfig: HttpClientOptions = {
    baseUrl: "https://partner.example.com/api",
    timeoutMs: 6_000,
    correlationIdHeader: "X-Trace-Id",
    logger: structuredLogger,
    retry: {
        maxRetries: 3,
        baseDelayMs: 250,
        maxDelayMs: 4_000,
        jitter: true,
        respectRetryAfter: true,
    },
};
```

### 2. Creación de un `HttpInterceptor` Tipado con Matcher Estructurado

```ts
import type {
    HttpInterceptor,
    HttpInterceptorMatcher,
    HttpRequestContext,
    HttpResponse,
} from "@co-company/http/types";

const writeMatcher: HttpInterceptorMatcher = {
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    host: "api.example.com",
    url: /^https:\/\/api\.example\.com\/v\d+\//,
};

export const auditInterceptor: HttpInterceptor = {
    name: "audit-header",
    match: writeMatcher,
    onRequest(context: HttpRequestContext) {
        context.headers["X-Audit-At"] = Temporal.Now.instant().toString();
        context.meta["audited"] = true;
    },
    onResponse<T>(response: HttpResponse<T>, context: HttpRequestContext) {
        if (context.meta["audited"]) {
            console.info(
                `[${context.correlationId}] ${context.method} ${response.status} en ${response.durationMs}ms`,
            );
        }
    },
};
```

### 3. Tipado de Filtros de Consulta y Predicado `shouldRetry`

```ts
import type {
    HttpRequestOptions,
    QueryParams,
    RetryPolicyOptions,
} from "@co-company/http/types";

interface ReportSummary {
    readonly total: number;
    readonly generatedAt: string;
}

const filters: QueryParams = {
    region: ["us-east", "eu-west"],
    includeArchived: false,
    since: Temporal.PlainDate.from("2026-01-01").toString(),
    cursor: null, // omitido por HttpClient
};

const customRetry: RetryPolicyOptions = {
    maxRetries: 2,
    shouldRetry: ({ method, response, attempt, maxRetries }) => {
        if (attempt >= maxRetries) return false;
        return method === "GET" && response?.status === 503;
    },
};

export const reportRequest: HttpRequestOptions<ReportSummary> = {
    method: "GET",
    path: "/reports/summary",
    query: filters,
    retry: customRetry,
    responseType: "json",
    parse: (raw) => raw as ReportSummary,
};
```
