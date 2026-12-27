import type { CircuitBreaker, CircuitBreakerOptions } from "../circuit-breaker/index.js";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

export type QueryParamPrimitive = string | number | boolean;
export type QueryParamValue =
    | QueryParamPrimitive
    | readonly QueryParamPrimitive[]
    | null
    | undefined;
export type QueryParams = Readonly<Record<string, QueryParamValue>>;

export type HttpResponseType = "json" | "text" | "arrayBuffer" | "blob" | "raw";

/**
 * Structural logger interface compatible with `@co-company/logger`, Pino, Winston, or console.
 */
export interface HttpLogger {
    debug?(message: string, meta?: Record<string, unknown>): void;
    info?(message: string, meta?: Record<string, unknown>): void;
    warn?(message: string, meta?: Record<string, unknown>): void;
    error?(message: string, meta?: Record<string, unknown>): void;
}

export interface RetryPolicyOptions {
    /** Maximum retry attempts after the initial request (default: 2). */
    readonly maxRetries?: number | undefined;
    /** Initial exponential backoff delay in milliseconds (default: 200). */
    readonly baseDelayMs?: number | undefined;
    /** Maximum backoff cap in milliseconds (default: 5000). */
    readonly maxDelayMs?: number | undefined;
    /** Apply equal jitter (50%–100% of the backoff delay) to avoid thundering herds (default: true). */
    readonly jitter?: boolean | undefined;
    /** HTTP status codes eligible for retry (default: [408, 425, 429, 500, 502, 503, 504]). */
    readonly retryableStatusCodes?: readonly number[] | undefined;
    /** Honor HTTP `Retry-After` headers when present (default: true). */
    readonly respectRetryAfter?: boolean | undefined;
    /** Allow retrying non-idempotent methods even without an `Idempotency-Key` (default: false). */
    readonly retryNonIdempotent?: boolean | undefined;
    /** Custom predicate to override default retry decisions. */
    readonly shouldRetry?:
        | ((context: {
              readonly method: HttpMethod;
              readonly attempt: number;
              readonly maxRetries: number;
              readonly response?: Response | undefined;
              readonly error?: unknown;
              readonly idempotencyKey?: string | undefined;
          }) => boolean)
        | undefined;
}

export interface HttpRequestContext {
    url: string;
    method: HttpMethod;
    headers: Record<string, string>;
    body?: unknown;
    readonly correlationId: string;
    readonly idempotencyKey?: string | undefined;
    readonly timeoutMs: number;
    readonly attempt: number;
    readonly startedAt: Temporal.Instant;
    readonly meta: Record<string, unknown>;
}

export interface HttpResponse<T = unknown> {
    readonly status: number;
    readonly statusText: string;
    readonly ok: boolean;
    readonly url: string;
    readonly headers: Headers;
    readonly data: T;
    readonly correlationId: string;
    readonly durationMs: number;
    readonly attempts: number;
}

export interface HttpErrorInterceptorResult<T = unknown> {
    /** Instructs `HttpClient` to re-run the request once (e.g. after refreshing an expired OAuth2 token). */
    readonly retry?: boolean | undefined;
    /** Replaces the thrown error with a custom domain error before rethrowing. */
    readonly replaceError?: unknown;
    /** Recovers from the failure by returning a fallback `HttpResponse` instead of throwing. */
    readonly fallbackResponse?: HttpResponse<T> | undefined;
}

/**
 * Filter determining whether an `HttpInterceptor` applies to a specific request.
 * Accepts a URL substring, a `RegExp`, a structured `{ methods, url, host }` rule, or a predicate.
 */
export type HttpInterceptorMatcher =
    | string
    | RegExp
    | {
          readonly methods?: readonly HttpMethod[] | undefined;
          readonly url?: string | RegExp | undefined;
          readonly host?: string | RegExp | undefined;
      }
    | ((context: HttpRequestContext) => boolean);

/** Disposer function returned by `client.use(...)` that unregisters the interceptor. */
export type HttpInterceptorDisposer = () => void;

export interface HttpInterceptor {
    readonly name?: string | undefined;
    /** Optional matcher restricting which requests trigger this interceptor. */
    readonly match?: HttpInterceptorMatcher | undefined;
    onRequest?(context: HttpRequestContext): void | Promise<void>;
    onResponse?<T>(
        response: HttpResponse<T>,
        context: HttpRequestContext,
    ): void | HttpResponse<T> | Promise<void | HttpResponse<T>>;
    onError?(
        error: unknown,
        context: HttpRequestContext,
    ): void | HttpErrorInterceptorResult | Promise<void | HttpErrorInterceptorResult>;
}

export interface HttpClientOptions {
    /** Optional base URL prepended to relative request paths. */
    readonly baseUrl?: string | undefined;
    /** Default request timeout in milliseconds (default: 10000). */
    readonly timeoutMs?: number | undefined;
    /** Default headers merged into every request. */
    readonly defaultHeaders?: Readonly<Record<string, string>> | undefined;
    /** Retry configuration or `false` to disable retries completely. */
    readonly retry?: RetryPolicyOptions | false | undefined;
    /** Optional Circuit Breaker instance or configuration composed with timeouts & retries. */
    readonly circuitBreaker?: CircuitBreaker | CircuitBreakerOptions | false | undefined;
    /** Header name used for correlation ID propagation (default: "X-Correlation-Id"). */
    readonly correlationIdHeader?: string | undefined;
    /** Custom correlation ID generator (default: `crypto.randomUUID()`). */
    readonly generateCorrelationId?: (() => string) | undefined;
    /** Ordered list of request/response/error interceptors. */
    readonly interceptors?: readonly HttpInterceptor[] | undefined;
    /** Optional logger instance (automatically attaches a safe logging interceptor). */
    readonly logger?: HttpLogger | undefined;
    /** Custom Fetch API implementation (defaults to `globalThis.fetch`). */
    readonly fetchImpl?: typeof fetch | undefined;
}

export interface HttpRequestOptions<T = unknown> {
    readonly method?: HttpMethod | undefined;
    readonly path: string;
    readonly query?: QueryParams | undefined;
    readonly headers?: Readonly<Record<string, string | undefined>> | undefined;
    readonly body?: unknown;
    readonly responseType?: HttpResponseType | undefined;
    readonly timeoutMs?: number | undefined;
    readonly signal?: AbortSignal | undefined;
    readonly correlationId?: string | undefined;
    readonly idempotencyKey?: string | undefined;
    readonly retry?: RetryPolicyOptions | false | undefined;
    readonly meta?: Record<string, unknown> | undefined;
    /** Optional runtime parser/validator (e.g., `(d) => schema.parse(d)` with Zod). */
    readonly parse?: ((data: unknown) => T) | undefined;
}
