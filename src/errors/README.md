# Errores Tipados (`src/errors`)

Subpath de importación: `@co-company/http/errors` (también re-exportado desde `@co-company/http`).

Este módulo define la jerarquía estructurada de errores de `@co-company/http` y sus guardas de tipo (*type guards*). Todos los errores heredan de `HttpClientError` (que a su vez hereda de `Error`), preservan la causa original (`cause`), adjuntan el contexto de trazabilidad (`method`, `url`, `correlationId`, `attempt`) y registran la marca de tiempo con `Temporal.Now.instant()` (sin uso de `Date`).

## Jerarquía de errores

```text
Error
└── HttpClientError (base — code: HttpClientErrorCode)
    ├── HttpError<TBody>         (code: "HTTP_ERROR")
    ├── HttpTimeoutError         (code: "HTTP_TIMEOUT")
    ├── HttpAbortError           (code: "HTTP_ABORTED")
    ├── HttpNetworkError         (code: "HTTP_NETWORK_ERROR")
    └── CircuitBreakerOpenError  (code: "HTTP_CIRCUIT_OPEN")
```

---

## Tipos e interfaces exportados

### `HttpClientErrorCode`

Código discriminante asignado a cada clase de error:

```ts
export type HttpClientErrorCode =
    | "HTTP_ERROR"
    | "HTTP_TIMEOUT"
    | "HTTP_ABORTED"
    | "HTTP_NETWORK_ERROR"
    | "HTTP_CIRCUIT_OPEN";
```

### `HttpClientErrorDetails`

Objeto de configuración requerido por el constructor de `HttpClientError`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `code` | `HttpClientErrorCode` | *(requerido)* | Código estructurado que identifica la categoría del error. |
| `method` | `HttpMethod` | *(requerido)* | Método HTTP de la petición que falló. |
| `url` | `string` | *(requerido)* | URL completa a la que se envió la petición. |
| `correlationId` | `string` | *(requerido)* | Identificador de correlación asociado a la petición. |
| `attempt` | `number` | *(requerido)* | Índice base-0 del intento en el que ocurrió el fallo (`0` = primer intento). |
| `cause` | `unknown` | `undefined` | Error subyacente original propagado a `super(message, { cause })`. |

### `HttpErrorDetails<TBody = unknown>`

Objeto de configuración para `HttpError`. Extiende `Omit<HttpClientErrorDetails, "code">`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `method` | `HttpMethod` | *(requerido)* | Método HTTP de la petición. |
| `url` | `string` | *(requerido)* | URL de la petición. |
| `correlationId` | `string` | *(requerido)* | ID de correlación de la petición. |
| `attempt` | `number` | *(requerido)* | Número de intento (base 0). |
| `cause` | `unknown` | `undefined` | Causa opcional encadenada. |
| `status` | `number` | *(requerido)* | Código de estado HTTP no-2xx devuelto por el servidor (ej. `400`, `401`, `404`, `503`). |
| `statusText` | `string` | *(requerido)* | Texto descriptivo del estado HTTP (ej. `"Bad Request"`, `"Service Unavailable"`). |
| `headers` | `Headers` | *(requerido)* | Cabeceras de la respuesta HTTP del servidor. |
| `responseBody` | `TBody` | *(requerido)* | Cuerpo parseado de la respuesta de error (JSON, texto, etc.). |

---

## Clases de error exportadas

### `HttpClientError`

Clase base para todos los errores lanzados por `@co-company/http`.

#### Constructor `new HttpClientError(message, details)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `message` | `string` | *(requerido)* | Mensaje descriptivo del error. |
| `details` | `HttpClientErrorDetails` | *(requerido)* | Metadatos estructurados de la petición fallida. |

#### Propiedades de instancia

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `name` | `string` | `"HttpClientError"` | Nombre de la clase de error. |
| `code` | `HttpClientErrorCode` | `details.code` | Código discriminante del error. |
| `method` | `HttpMethod` | `details.method` | Método HTTP de la petición. |
| `url` | `string` | `details.url` | URL destino. |
| `correlationId` | `string` | `details.correlationId` | Identificador de trazabilidad. |
| `attempt` | `number` | `details.attempt` | Índice del intento fallido (base 0). |
| `timestamp` | `Temporal.Instant` | `Temporal.Now.instant()` | Instante exacto en el que se construyó el error. |

---

### `HttpError<TBody = unknown>`

Se lanza cuando el servidor remoto responde con un código de estado HTTP fuera del rango `2xx`. Fija `code = "HTTP_ERROR"` y `name = "HttpError"`.

#### Constructor `new HttpError(details)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `details` | `HttpErrorDetails<TBody>` | *(requerido)* | Detalles de la petición más `status`, `statusText`, `headers` y `responseBody`. |

#### Propiedades adicionales sobre `HttpClientError`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `status` | `number` | `details.status` | Código de estado HTTP devuelto por el servidor. |
| `statusText` | `string` | `details.statusText` | Razón HTTP de la respuesta. |
| `headers` | `Headers` | `details.headers` | Cabeceras HTTP de la respuesta fallida. |
| `responseBody` | `TBody` | `details.responseBody` | Cuerpo parseado de la respuesta de error. |

---

### `HttpTimeoutError`

Se lanza cuando la petición supera `timeoutMs`. Fija `code = "HTTP_TIMEOUT"` y `name = "HttpTimeoutError"`.

#### Constructor `new HttpTimeoutError(details)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `details.method` | `HttpMethod` | *(requerido)* | Método HTTP de la petición. |
| `details.url` | `string` | *(requerido)* | URL de la petición. |
| `details.correlationId` | `string` | *(requerido)* | ID de correlación. |
| `details.attempt` | `number` | *(requerido)* | Número de intento (base 0). |
| `details.timeoutMs` | `number` | *(requerido)* | Umbral de timeout en milisegundos que fue excedido. |
| `details.cause` | `unknown` | `undefined` | Error interno de `AbortSignal.timeout` (si existe). |

#### Propiedades adicionales sobre `HttpClientError`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `timeoutMs` | `number` | `details.timeoutMs` | Duración en milisegundos configurada que causó el vencimiento. |

---

### `HttpAbortError`

Se lanza cuando la petición es cancelada por un `AbortSignal` externo proporcionado por el llamador. Fija `code = "HTTP_ABORTED"` y `name = "HttpAbortError"`. Nunca se reintenta automáticamente.

#### Constructor `new HttpAbortError(details)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `details` | `Omit<HttpClientErrorDetails, "code">` | *(requerido)* | Metadatos de la petición (`method`, `url`, `correlationId`, `attempt`, `cause?`). |

---

### `HttpNetworkError`

Se lanza cuando falla la capa de transporte antes de recibir una respuesta HTTP (error DNS, conexión rechazada/reiniciada, fallo TLS, etc.). Fija `code = "HTTP_NETWORK_ERROR"` y `name = "HttpNetworkError"`.

#### Constructor `new HttpNetworkError(details)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `details` | `Omit<HttpClientErrorDetails, "code">` | *(requerido)* | Metadatos de la petición (`method`, `url`, `correlationId`, `attempt`, `cause?`). Si `cause` es `Error`, añade su `message` al mensaje final. |

---

### `CircuitBreakerOpenError`

Se lanza cuando el `CircuitBreaker` rechaza una petición porque el circuito para el host o ruta está abierto (o saturado de sondas en `half-open`). Fija `code = "HTTP_CIRCUIT_OPEN"` y `name = "CircuitBreakerOpenError"`.

#### Constructor `new CircuitBreakerOpenError(details)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `details.method` | `HttpMethod` | *(requerido)* | Método HTTP de la petición rechazada. |
| `details.url` | `string` | *(requerido)* | URL destino rechazada. |
| `details.correlationId` | `string` | *(requerido)* | ID de correlación de la petición. |
| `details.attempt` | `number` | *(requerido)* | Número de intento (base 0). |
| `details.circuitKey` | `string` | *(requerido)* | Clave del bucket cuyo circuito rechazó la petición. |
| `details.retryAfterMs` | `number` | *(requerido)* | Milisegundos estimados antes de volver a intentar. |
| `details.cause` | `unknown` | `undefined` | Causa opcional. |

#### Propiedades adicionales sobre `HttpClientError`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `circuitKey` | `string` | `details.circuitKey` | Identificador del bucket de circuit breaker abierto. |
| `retryAfterMs` | `number` | `details.retryAfterMs` | Tiempo sugerido en milisegundos antes del próximo intento. |

---

## Type Guards exportados

Todas las funciones aceptan un único parámetro `value: unknown` sin valor por defecto y devuelven un predicado de tipo TypeScript:

| Nombre | Parámetros | Por defecto | Qué hace | Retorno |
| --- | --- | --- | --- | --- |
| `isHttpClientError(value)` | `value: unknown` | *(requerido)* | Comprueba si `value instanceof HttpClientError` (cualquier error del paquete). | `value is HttpClientError` |
| `isHttpError<TBody = unknown>(value)` | `value: unknown` | *(requerido)* | Comprueba si `value instanceof HttpError` y tipa opcionalmente `responseBody` como `TBody`. | `value is HttpError<TBody>` |
| `isHttpTimeoutError(value)` | `value: unknown` | *(requerido)* | Comprueba si `value instanceof HttpTimeoutError`. | `value is HttpTimeoutError` |
| `isHttpAbortError(value)` | `value: unknown` | *(requerido)* | Comprueba si `value instanceof HttpAbortError`. | `value is HttpAbortError` |
| `isHttpNetworkError(value)` | `value: unknown` | *(requerido)* | Comprueba si `value instanceof HttpNetworkError`. | `value is HttpNetworkError` |
| `isCircuitBreakerOpenError(value)` | `value: unknown` | *(requerido)* | Comprueba si `value instanceof CircuitBreakerOpenError`. | `value is CircuitBreakerOpenError` |

---

## Ejemplo práctico completo

```ts
import { createHttpClient } from "@co-company/http/client";
import {
    isCircuitBreakerOpenError,
    isHttpAbortError,
    isHttpClientError,
    isHttpError,
    isHttpNetworkError,
    isHttpTimeoutError,
} from "@co-company/http/errors";

interface ApiErrorPayload {
    errorCode: string;
    detail: string;
}

const client = createHttpClient({
    baseUrl: "https://api.cocompany.com",
    timeoutMs: 3_000,
    circuitBreaker: { failureThreshold: 3, cooldownMs: 10_000 },
});

const controller = new AbortController();

async function fetchUserProfile(userId: string) {
    try {
        return await client.get(`/users/${userId}`, {
            signal: controller.signal,
        });
    } catch (err) {
        if (isHttpError<ApiErrorPayload>(err)) {
            // Error HTTP 4xx / 5xx con cuerpo tipado y cabeceras del servidor
            console.error(
                `[${err.timestamp.toString()}] HTTP ${err.status} (${err.correlationId}):`,
                err.responseBody.detail,
            );
            return null;
        }

        if (isHttpTimeoutError(err)) {
            // La petición superó timeoutMs
            console.warn(`Timeout tras ${err.timeoutMs}ms en ${err.url} (intento ${err.attempt})`);
            throw err;
        }

        if (isCircuitBreakerOpenError(err)) {
            // El circuito rechazó la petición en fail-fast
            console.warn(
                `Circuito "${err.circuitKey}" abierto. Reintentar en ${err.retryAfterMs}ms.`,
            );
            throw err;
        }

        if (isHttpAbortError(err)) {
            // Cancelación explícita por el llamador vía AbortSignal
            console.info(`Petición cancelada por el usuario (${err.correlationId}).`);
            return null;
        }

        if (isHttpNetworkError(err)) {
            // Fallo de conectividad DNS / TCP / TLS
            console.error(`Error de red hacia ${err.url}:`, err.cause);
            throw err;
        }

        if (isHttpClientError(err)) {
            // Cualquier otro error descendiente de HttpClientError
            console.error(`Error del cliente HTTP [${err.code}]:`, err.message);
        }

        throw err;
    }
}
```
