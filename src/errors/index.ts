import type { HttpMethod } from "../types/index.js";

export type HttpClientErrorCode =
    | "HTTP_ERROR"
    | "HTTP_TIMEOUT"
    | "HTTP_ABORTED"
    | "HTTP_NETWORK_ERROR"
    | "HTTP_CIRCUIT_OPEN";

export interface HttpClientErrorDetails {
    readonly code: HttpClientErrorCode;
    readonly method: HttpMethod;
    readonly url: string;
    readonly correlationId: string;
    readonly attempt: number;
    readonly cause?: unknown;
}

/**
 * Base class for all structured errors raised by `@co-company/http`.
 * Timestamps are recorded with TC39 `Temporal.Now.instant()`.
 */
export class HttpClientError extends Error {
    readonly code: HttpClientErrorCode;
    readonly method: HttpMethod;
    readonly url: string;
    readonly correlationId: string;
    readonly attempt: number;
    readonly timestamp: Temporal.Instant;

    constructor(message: string, details: HttpClientErrorDetails) {
        super(message, details.cause !== undefined ? { cause: details.cause } : undefined);
        this.name = "HttpClientError";
        this.code = details.code;
        this.method = details.method;
        this.url = details.url;
        this.correlationId = details.correlationId;
        this.attempt = details.attempt;
        this.timestamp = Temporal.Now.instant();
    }
}

export interface HttpErrorDetails<TBody = unknown>
    extends Omit<HttpClientErrorDetails, "code"> {
    readonly status: number;
    readonly statusText: string;
    readonly headers: Headers;
    readonly responseBody: TBody;
}

/**
 * Raised when the remote HTTP server returns a non-2xx status code.
 */
export class HttpError<TBody = unknown> extends HttpClientError {
    readonly status: number;
    readonly statusText: string;
    readonly headers: Headers;
    readonly responseBody: TBody;

    constructor(details: HttpErrorDetails<TBody>) {
        super(
            `HTTP ${details.status} ${details.statusText} for ${details.method} ${details.url} (correlationId=${details.correlationId})`,
            {
                code: "HTTP_ERROR",
                method: details.method,
                url: details.url,
                correlationId: details.correlationId,
                attempt: details.attempt,
                cause: details.cause,
            },
        );
        this.name = "HttpError";
        this.status = details.status;
        this.statusText = details.statusText;
        this.headers = details.headers;
        this.responseBody = details.responseBody;
    }
}

/**
 * Raised when a request exceeds its configured timeout duration.
 */
export class HttpTimeoutError extends HttpClientError {
    readonly timeoutMs: number;

    constructor(
        details: Omit<HttpClientErrorDetails, "code"> & { readonly timeoutMs: number },
    ) {
        super(
            `HTTP request timed out after ${details.timeoutMs}ms for ${details.method} ${details.url} (correlationId=${details.correlationId})`,
            {
                code: "HTTP_TIMEOUT",
                method: details.method,
                url: details.url,
                correlationId: details.correlationId,
                attempt: details.attempt,
                cause: details.cause,
            },
        );
        this.name = "HttpTimeoutError";
        this.timeoutMs = details.timeoutMs;
    }
}

/**
 * Raised when a request is cancelled by an external `AbortSignal`.
 */
export class HttpAbortError extends HttpClientError {
    constructor(details: Omit<HttpClientErrorDetails, "code">) {
        super(
            `HTTP request aborted for ${details.method} ${details.url} (correlationId=${details.correlationId})`,
            {
                code: "HTTP_ABORTED",
                method: details.method,
                url: details.url,
                correlationId: details.correlationId,
                attempt: details.attempt,
                cause: details.cause,
            },
        );
        this.name = "HttpAbortError";
    }
}

/**
 * Raised when the underlying transport fails before receiving an HTTP response
 * (DNS resolution failure, connection reset, TLS error, etc.).
 */
export class HttpNetworkError extends HttpClientError {
    constructor(details: Omit<HttpClientErrorDetails, "code">) {
        const reason =
            details.cause instanceof Error ? `: ${details.cause.message}` : "";
        super(
            `HTTP network error for ${details.method} ${details.url}${reason} (correlationId=${details.correlationId})`,
            {
                code: "HTTP_NETWORK_ERROR",
                method: details.method,
                url: details.url,
                correlationId: details.correlationId,
                attempt: details.attempt,
                cause: details.cause,
            },
        );
        this.name = "HttpNetworkError";
    }
}

/**
 * Raised when a Circuit Breaker rejects a request because the target host or route is open.
 */
export class CircuitBreakerOpenError extends HttpClientError {
    readonly circuitKey: string;
    readonly retryAfterMs: number;

    constructor(
        details: Omit<HttpClientErrorDetails, "code"> & {
            readonly circuitKey: string;
            readonly retryAfterMs: number;
        },
    ) {
        super(
            `Circuit breaker "${details.circuitKey}" is OPEN for ${details.method} ${details.url} (retryAfterMs=${details.retryAfterMs}, correlationId=${details.correlationId})`,
            {
                code: "HTTP_CIRCUIT_OPEN",
                method: details.method,
                url: details.url,
                correlationId: details.correlationId,
                attempt: details.attempt,
                cause: details.cause,
            },
        );
        this.name = "CircuitBreakerOpenError";
        this.circuitKey = details.circuitKey;
        this.retryAfterMs = details.retryAfterMs;
    }
}

export function isHttpClientError(value: unknown): value is HttpClientError {
    return value instanceof HttpClientError;
}

export function isCircuitBreakerOpenError(value: unknown): value is CircuitBreakerOpenError {
    return value instanceof CircuitBreakerOpenError;
}

export function isHttpError<TBody = unknown>(value: unknown): value is HttpError<TBody> {
    return value instanceof HttpError;
}

export function isHttpTimeoutError(value: unknown): value is HttpTimeoutError {
    return value instanceof HttpTimeoutError;
}

export function isHttpAbortError(value: unknown): value is HttpAbortError {
    return value instanceof HttpAbortError;
}

export function isHttpNetworkError(value: unknown): value is HttpNetworkError {
    return value instanceof HttpNetworkError;
}
