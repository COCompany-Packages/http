> **Idioma:** [English](./errors.md) | **Español** · [README del paquete](../../README.es.md)

# Errores Tipados (`@co-company/http/errors`)

```ts
import {
    HttpClientError,
    HttpError,
    HttpTimeoutError,
    HttpAbortError,
    HttpNetworkError,
    CircuitBreakerOpenError,
    isHttpClientError,
    isHttpError,
    isHttpTimeoutError,
    isHttpAbortError,
    isHttpNetworkError,
    isCircuitBreakerOpenError,
    type HttpClientErrorCode,
    type HttpClientErrorDetails,
    type HttpErrorDetails,
} from "@co-company/http/errors";
```

## Descripción General y Cuándo Usarlo

`@co-company/http/errors` ofrece una jerarquía estructurada de errores basada en `HttpClientError` (que extiende `Error`). Cada error incluye metadatos de la petición (`code`, `method`, `url`, `correlationId`, `attempt`), una causa estándar opcional (`cause`) y una marca de tiempo TC39 `Temporal.Instant` registrada con `Temporal.Now.instant()`.

Usa las clases exportadas cuando necesites construir o mapear errores en interceptores o pruebas, y prefiere los *type guards* (`isHttpError`, `isHttpTimeoutError`, etc.) para refinar valores `unknown` en bloques `catch`, pipelines de logging o manejadores de errores de frameworks.

---

## Referencia de API

### Tipos e Interfaces

#### `HttpClientErrorCode`

```ts
export type HttpClientErrorCode =
    | "HTTP_ERROR"
    | "HTTP_TIMEOUT"
    | "HTTP_ABORTED"
    | "HTTP_NETWORK_ERROR"
    | "HTTP_CIRCUIT_OPEN";
```

#### `HttpClientErrorDetails`

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `code` | `HttpClientErrorCode` | Discriminador legible por máquina. |
| `method` | `HttpMethod` | Método HTTP de la petición fallida. |
| `url` | `string` | URL resuelta de la petición fallida. |
| `correlationId` | `string` | Correlation ID asociado a la petición. |
| `attempt` | `number` | Índice de intento en base 0 donde ocurrió el fallo. |
| `cause` | `unknown` | Error subyacente opcional pasado a `super(message, { cause })` cuando está definido. |

#### `HttpErrorDetails<TBody = unknown>`

Extiende `Omit<HttpClientErrorDetails, "code">` con campos de la respuesta HTTP:

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `status` | `number` | Código de estado HTTP no-2xx. |
| `statusText` | `string` | Texto de estado HTTP de la `Response` de Fetch. |
| `headers` | `Headers` | Instancia `Headers` de la respuesta. |
| `responseBody` | `TBody` | Cuerpo de error parseado (según `responseType` de la petición). |

### Clases de Error

| Clase | Extiende | `name` | `code` | Propiedades Extra | Parámetro del Constructor |
| --- | --- | --- | --- | --- | --- |
| `HttpClientError` | `Error` | `"HttpClientError"` | `details.code` | `method`, `url`, `correlationId`, `attempt`, `timestamp: Temporal.Instant` | `(message: string, details: HttpClientErrorDetails)` |
| `HttpError<TBody = unknown>` | `HttpClientError` | `"HttpError"` | `"HTTP_ERROR"` | `status: number`, `statusText: string`, `headers: Headers`, `responseBody: TBody` | `(details: HttpErrorDetails<TBody>)` |
| `HttpTimeoutError` | `HttpClientError` | `"HttpTimeoutError"` | `"HTTP_TIMEOUT"` | `timeoutMs: number` | `(details: Omit<HttpClientErrorDetails, "code"> & { readonly timeoutMs: number })` |
| `HttpAbortError` | `HttpClientError` | `"HttpAbortError"` | `"HTTP_ABORTED"` | — | `(details: Omit<HttpClientErrorDetails, "code">)` |
| `HttpNetworkError` | `HttpClientError` | `"HttpNetworkError"` | `"HTTP_NETWORK_ERROR"` | — | `(details: Omit<HttpClientErrorDetails, "code">)` |
| `CircuitBreakerOpenError` | `HttpClientError` | `"CircuitBreakerOpenError"` | `"HTTP_CIRCUIT_OPEN"` | `circuitKey: string`, `retryAfterMs: number` | `(details: Omit<HttpClientErrorDetails, "code"> & { readonly circuitKey: string; readonly retryAfterMs: number })` |

### Formato Exacto de los Mensajes de Error

| Clase | `message` Formateado |
| --- | --- |
| `HttpClientError` | El `message` suministrado por el llamador |
| `HttpError` | ``HTTP ${status} ${statusText} for ${method} ${url} (correlationId=${correlationId})`` |
| `HttpTimeoutError` | ``HTTP request timed out after ${timeoutMs}ms for ${method} ${url} (correlationId=${correlationId})`` |
| `HttpAbortError` | ``HTTP request aborted for ${method} ${url} (correlationId=${correlationId})`` |
| `HttpNetworkError` | ``HTTP network error for ${method} ${url}${reason} (correlationId=${correlationId})`` (`reason` es `: ${cause.message}` si `cause instanceof Error`; de lo contrario `""`) |
| `CircuitBreakerOpenError` | ``Circuit breaker "${circuitKey}" is OPEN for ${method} ${url} (retryAfterMs=${retryAfterMs}, correlationId=${correlationId})`` |

### Guardas de Tipo (*Type Guards*)

| Función | Firma | Comportamiento |
| --- | --- | --- |
| `isHttpClientError` | `(value: unknown) => value is HttpClientError` | Evalúa `value instanceof HttpClientError`. |
| `isHttpError` | `<TBody = unknown>(value: unknown) => value is HttpError<TBody>` | Evalúa `value instanceof HttpError`. |
| `isHttpTimeoutError` | `(value: unknown) => value is HttpTimeoutError` | Evalúa `value instanceof HttpTimeoutError`. |
| `isHttpAbortError` | `(value: unknown) => value is HttpAbortError` | Evalúa `value instanceof HttpAbortError`. |
| `isHttpNetworkError` | `(value: unknown) => value is HttpNetworkError` | Evalúa `value instanceof HttpNetworkError`. |
| `isCircuitBreakerOpenError` | `(value: unknown) => value is CircuitBreakerOpenError` | Evalúa `value instanceof CircuitBreakerOpenError`. |

---

## Ejemplos

### 1. Refinamiento de Todas las Subclases en un Bloque `catch`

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

interface ApiProblem {
    readonly title: string;
    readonly detail?: string;
}

const api = createHttpClient({ baseUrl: "https://api.example.com" });

try {
    await api.get("/accounts/42");
} catch (error) {
    if (isHttpError<ApiProblem>(error)) {
        console.error(
            `El servidor respondió ${error.status} (${error.responseBody?.title})`,
            { correlationId: error.correlationId, at: error.timestamp.toString() },
        );
    } else if (isHttpTimeoutError(error)) {
        console.error(`Timeout tras ${error.timeoutMs}ms en el intento ${error.attempt}`);
    } else if (isHttpAbortError(error)) {
        console.info("Abortado por el llamador");
    } else if (isCircuitBreakerOpenError(error)) {
        console.warn(`Circuito ${error.circuitKey} abierto; esperar ${error.retryAfterMs}ms`);
    } else if (isHttpNetworkError(error)) {
        console.error("Fallo de red de transporte:", error.cause);
    } else if (isHttpClientError(error)) {
        console.error(`Error no controlado del cliente HTTP [${error.code}]`);
    } else {
        throw error;
    }
}
```

### 2. Evaluación Exhaustiva sobre `error.code`

```ts
import { isHttpClientError, type HttpClientErrorCode } from "@co-company/http/errors";

function mapToUserMessage(error: unknown): string {
    if (!isHttpClientError(error)) {
        return "Ocurrió un error inesperado.";
    }

    const code: HttpClientErrorCode = error.code;
    switch (code) {
        case "HTTP_ERROR":
            return `El servidor rechazó la solicitud (ref: ${error.correlationId}).`;
        case "HTTP_TIMEOUT":
            return "La solicitud tardó demasiado en responder. Inténtalo de nuevo.";
        case "HTTP_ABORTED":
            return "La solicitud fue cancelada.";
        case "HTTP_NETWORK_ERROR":
            return "No fue posible conectar con el servidor. Revisa tu red.";
        case "HTTP_CIRCUIT_OPEN":
            return "El servicio no está disponible temporalmente debido a una alta tasa de errores.";
    }
}
```

### 3. Reemplazo de Errores en un Interceptor y Construcción en Pruebas

```ts
import { createHttpClient } from "@co-company/http/client";
import { HttpError, isHttpError } from "@co-company/http/errors";

class UnauthorizedDomainError extends Error {
    constructor(readonly correlationId: string, readonly occurredAt: Temporal.Instant) {
        super(`Sesión expirada (correlationId=${correlationId})`);
        this.name = "UnauthorizedDomainError";
    }
}

const api = createHttpClient({
    baseUrl: "https://api.example.com",
    interceptors: [
        {
            name: "map-401",
            onError(error) {
                if (isHttpError(error) && error.status === 401) {
                    return {
                        replaceError: new UnauthorizedDomainError(
                            error.correlationId,
                            error.timestamp,
                        ),
                    };
                }
                return undefined;
            },
        },
    ],
});

// Síntesis directa de un HttpError dentro de una prueba unitaria
const synthetic404 = new HttpError({
    method: "GET",
    url: "https://api.example.com/users/999",
    correlationId: "test-corr-1",
    attempt: 0,
    status: 404,
    statusText: "Not Found",
    headers: new Headers({ "content-type": "application/json" }),
    responseBody: { message: "Usuario no encontrado" },
});
console.log(api.getInterceptors().length, synthetic404.message);
```
