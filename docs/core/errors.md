> **Language:** **English** | [Español](./errors.es.md) · [Package README](../../README.md)

# Typed Errors (`@co-company/http/errors`)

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

## Overview & When to Use It

`@co-company/http/errors` provides a structured error hierarchy rooted at `HttpClientError` (which extends `Error`). Every error carries request metadata (`code`, `method`, `url`, `correlationId`, `attempt`), optional ES `cause`, and a TC39 `Temporal.Instant` timestamp recorded via `Temporal.Now.instant()`.

Use the exported classes when throwing/mapping errors in interceptors or tests, and prefer the type guard functions (`isHttpError`, `isHttpTimeoutError`, etc.) when narrowing `unknown` values in `catch` blocks, logging pipelines, or framework error handlers.

---

## API Reference

### Types & Interfaces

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

| Property | Type | Description |
| --- | --- | --- |
| `code` | `HttpClientErrorCode` | Machine-readable error discriminator. |
| `method` | `HttpMethod` | HTTP method of the failing request. |
| `url` | `string` | Resolved URL of the failing request. |
| `correlationId` | `string` | Correlation ID associated with the request. |
| `attempt` | `number` | Zero-based attempt index on which the failure occurred. |
| `cause` | `unknown` | Optional underlying error passed to `super(message, { cause })` when defined. |

#### `HttpErrorDetails<TBody = unknown>`

Extends `Omit<HttpClientErrorDetails, "code">` with HTTP response fields:

| Property | Type | Description |
| --- | --- | --- |
| `status` | `number` | Non-2xx HTTP status code. |
| `statusText` | `string` | HTTP status text from the Fetch `Response`. |
| `headers` | `Headers` | Response `Headers` instance. |
| `responseBody` | `TBody` | Parsed error response body (per request `responseType`). |

### Error Classes

| Class | Extends | `name` | `code` | Extra Properties | Constructor Parameter |
| --- | --- | --- | --- | --- | --- |
| `HttpClientError` | `Error` | `"HttpClientError"` | `details.code` | `method`, `url`, `correlationId`, `attempt`, `timestamp: Temporal.Instant` | `(message: string, details: HttpClientErrorDetails)` |
| `HttpError<TBody = unknown>` | `HttpClientError` | `"HttpError"` | `"HTTP_ERROR"` | `status: number`, `statusText: string`, `headers: Headers`, `responseBody: TBody` | `(details: HttpErrorDetails<TBody>)` |
| `HttpTimeoutError` | `HttpClientError` | `"HttpTimeoutError"` | `"HTTP_TIMEOUT"` | `timeoutMs: number` | `(details: Omit<HttpClientErrorDetails, "code"> & { readonly timeoutMs: number })` |
| `HttpAbortError` | `HttpClientError` | `"HttpAbortError"` | `"HTTP_ABORTED"` | — | `(details: Omit<HttpClientErrorDetails, "code">)` |
| `HttpNetworkError` | `HttpClientError` | `"HttpNetworkError"` | `"HTTP_NETWORK_ERROR"` | — | `(details: Omit<HttpClientErrorDetails, "code">)` |
| `CircuitBreakerOpenError` | `HttpClientError` | `"CircuitBreakerOpenError"` | `"HTTP_CIRCUIT_OPEN"` | `circuitKey: string`, `retryAfterMs: number` | `(details: Omit<HttpClientErrorDetails, "code"> & { readonly circuitKey: string; readonly retryAfterMs: number })` |

### Exact Error Message Formats

| Class | Formatted `message` |
| --- | --- |
| `HttpClientError` | Caller-supplied `message` |
| `HttpError` | ``HTTP ${status} ${statusText} for ${method} ${url} (correlationId=${correlationId})`` |
| `HttpTimeoutError` | ``HTTP request timed out after ${timeoutMs}ms for ${method} ${url} (correlationId=${correlationId})`` |
| `HttpAbortError` | ``HTTP request aborted for ${method} ${url} (correlationId=${correlationId})`` |
| `HttpNetworkError` | ``HTTP network error for ${method} ${url}${reason} (correlationId=${correlationId})`` (`reason` is `: ${cause.message}` when `cause instanceof Error`, otherwise `""`) |
| `CircuitBreakerOpenError` | ``Circuit breaker "${circuitKey}" is OPEN for ${method} ${url} (retryAfterMs=${retryAfterMs}, correlationId=${correlationId})`` |

### Type Guards

| Function | Signature | Behavior |
| --- | --- | --- |
| `isHttpClientError` | `(value: unknown) => value is HttpClientError` | Checks `value instanceof HttpClientError`. |
| `isHttpError` | `<TBody = unknown>(value: unknown) => value is HttpError<TBody>` | Checks `value instanceof HttpError`. |
| `isHttpTimeoutError` | `(value: unknown) => value is HttpTimeoutError` | Checks `value instanceof HttpTimeoutError`. |
| `isHttpAbortError` | `(value: unknown) => value is HttpAbortError` | Checks `value instanceof HttpAbortError`. |
| `isHttpNetworkError` | `(value: unknown) => value is HttpNetworkError` | Checks `value instanceof HttpNetworkError`. |
| `isCircuitBreakerOpenError` | `(value: unknown) => value is CircuitBreakerOpenError` | Checks `value instanceof CircuitBreakerOpenError`. |

---

## Examples

### 1. Narrowing All Error Subclasses in a `catch` Block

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
            `Server returned ${error.status} (${error.responseBody?.title})`,
            { correlationId: error.correlationId, at: error.timestamp.toString() },
        );
    } else if (isHttpTimeoutError(error)) {
        console.error(`Timed out after ${error.timeoutMs}ms on attempt ${error.attempt}`);
    } else if (isHttpAbortError(error)) {
        console.info("Aborted by caller");
    } else if (isCircuitBreakerOpenError(error)) {
        console.warn(`Circuit ${error.circuitKey} open; wait ${error.retryAfterMs}ms`);
    } else if (isHttpNetworkError(error)) {
        console.error("Network transport failure:", error.cause);
    } else if (isHttpClientError(error)) {
        console.error(`Unhandled HTTP client error [${error.code}]`);
    } else {
        throw error;
    }
}
```

### 2. Exhaustive Switching on `error.code`

```ts
import { isHttpClientError, type HttpClientErrorCode } from "@co-company/http/errors";

function mapToUserMessage(error: unknown): string {
    if (!isHttpClientError(error)) {
        return "An unexpected error occurred.";
    }

    const code: HttpClientErrorCode = error.code;
    switch (code) {
        case "HTTP_ERROR":
            return `The server rejected the request (ref: ${error.correlationId}).`;
        case "HTTP_TIMEOUT":
            return "The request took too long to respond. Please try again.";
        case "HTTP_ABORTED":
            return "The request was canceled.";
        case "HTTP_NETWORK_ERROR":
            return "Unable to reach the server. Check your network connection.";
        case "HTTP_CIRCUIT_OPEN":
            return "Service is temporarily unavailable due to high error rates.";
    }
}
```

### 3. Replacing Errors Inside an Error Interceptor & Constructing Errors in Tests

```ts
import { createHttpClient } from "@co-company/http/client";
import { HttpError, isHttpError } from "@co-company/http/errors";

class UnauthorizedDomainError extends Error {
    constructor(readonly correlationId: string, readonly occurredAt: Temporal.Instant) {
        super(`Session expired (correlationId=${correlationId})`);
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

// Synthesizing an HttpError directly inside a unit test
const synthetic404 = new HttpError({
    method: "GET",
    url: "https://api.example.com/users/999",
    correlationId: "test-corr-1",
    attempt: 0,
    status: 404,
    statusText: "Not Found",
    headers: new Headers({ "content-type": "application/json" }),
    responseBody: { message: "User not found" },
});
console.log(api.getInterceptors().length, synthetic404.message);
```
