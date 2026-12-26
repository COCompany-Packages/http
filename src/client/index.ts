import {
    CircuitBreakerOpenError,
    HttpAbortError,
    HttpError,
    HttpNetworkError,
    HttpTimeoutError,
} from "../errors/index.js";
import { CircuitBreaker } from "../circuit-breaker/index.js";
import {
    createErrorInterceptor,
    createLoggingInterceptor,
    createRequestInterceptor,
    createResponseInterceptor,
    matchesInterceptor,
    type CustomInterceptorOptions,
} from "../interceptors/index.js";
import {
    computeBackoffDelayMs,
    normalizeRetryPolicy,
    parseRetryAfterMs,
    shouldRetryAttempt,
} from "../retry/index.js";
import type {
    HttpClientOptions,
    HttpErrorInterceptorResult,
    HttpInterceptor,
    HttpInterceptorDisposer,
    HttpMethod,
    HttpRequestContext,
    HttpRequestOptions,
    HttpResponse,
    HttpResponseType,
    QueryParams,
} from "../types/index.js";

function defaultCorrelationId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    const ts = Temporal.Now.instant().epochNanoseconds.toString(36);
    const rand = Math.random().toString(36).slice(2, 12);
    return `req-${ts}-${rand}`;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (ms <= 0) {
        return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason ?? new Error("Aborted"));
            return;
        }
        const onAbort = () => {
            clearTimeout(timer);
            reject(signal?.reason ?? new Error("Aborted"));
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

function isPlainBodyObject(value: unknown): boolean {
    if (value === null || typeof value !== "object") {
        return false;
    }
    if (
        value instanceof ArrayBuffer ||
        ArrayBuffer.isView(value) ||
        value instanceof URLSearchParams ||
        (typeof FormData !== "undefined" && value instanceof FormData) ||
        (typeof Blob !== "undefined" && value instanceof Blob) ||
        (typeof ReadableStream !== "undefined" && value instanceof ReadableStream)
    ) {
        return false;
    }
    return true;
}

function buildUrl(baseUrl: string | undefined, path: string, query?: QueryParams): string {
    let target: string;
    if (/^https?:\/\//i.test(path)) {
        target = path;
    } else if (baseUrl) {
        const cleanBase = baseUrl.replace(/\/+$/, "");
        const cleanPath = path.startsWith("/") ? path : `/${path}`;
        target = `${cleanBase}${cleanPath}`;
    } else {
        target = path;
    }

    if (!query) {
        return target;
    }

    const url = new URL(target);
    for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) {
            continue;
        }
        if (Array.isArray(value)) {
            for (const item of value) {
                url.searchParams.append(key, String(item));
            }
        } else {
            url.searchParams.set(key, String(value));
        }
    }
    return url.toString();
}

async function parseResponseBody(
    response: Response,
    responseType: HttpResponseType,
): Promise<unknown> {
    if (responseType === "raw") {
        return response;
    }
    if (response.status === 204 || response.status === 205) {
        return undefined;
    }
    if (responseType === "arrayBuffer") {
        return response.arrayBuffer();
    }
    if (responseType === "blob") {
        return response.blob();
    }
    const text = await response.text();
    if (responseType === "text") {
        return text;
    }
    if (!text) {
        return undefined;
    }
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

function createCombinedSignal(
    timeoutMs: number,
    userSignal?: AbortSignal,
): { readonly signal: AbortSignal; readonly isTimeout: () => boolean } {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    if (!userSignal) {
        return {
            signal: timeoutSignal,
            isTimeout: () => timeoutSignal.aborted,
        };
    }
    return {
        signal: AbortSignal.any([userSignal, timeoutSignal]),
        isTimeout: () => timeoutSignal.aborted && !userSignal.aborted,
    };
}

/**
 * Production-grade, zero-dependency, Temporal-native HTTP client built on the Fetch standard.
 *
 * Features:
 * - Idempotency-aware exponential backoff retries with jitter & `Retry-After` support
 * - Composable request, response, and error interceptors (including OAuth2 `401` retry)
 * - Automatic `X-Correlation-Id` propagation & `Idempotency-Key` support
 * - Structured error hierarchy (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`)
 * - Runtime response parsing/validation hook (`parse`) compatible with Zod or custom validators
 */
export class HttpClient {
    private readonly options: HttpClientOptions;
    private readonly timeoutMs: number;
    private readonly correlationIdHeader: string;
    private readonly generateCorrelationId: () => string;
    private readonly fetchFn: typeof fetch;
    private readonly interceptors: HttpInterceptor[];
    private readonly circuitBreaker: CircuitBreaker | null;

    constructor(options: HttpClientOptions = {}) {
        this.options = options;
        this.timeoutMs = Math.max(1, options.timeoutMs ?? 10_000);
        this.correlationIdHeader = options.correlationIdHeader ?? "X-Correlation-Id";
        this.generateCorrelationId = options.generateCorrelationId ?? defaultCorrelationId;
        this.fetchFn = options.fetchImpl ?? globalThis.fetch;

        const baseInterceptors = [...(options.interceptors ?? [])];
        if (options.logger) {
            baseInterceptors.push(createLoggingInterceptor(options.logger));
        }
        this.interceptors = baseInterceptors;

        if (options.circuitBreaker instanceof CircuitBreaker) {
            this.circuitBreaker = options.circuitBreaker;
        } else if (options.circuitBreaker && typeof options.circuitBreaker === "object") {
            this.circuitBreaker = new CircuitBreaker({
                ...(options.logger ? { logger: options.logger } : {}),
                ...options.circuitBreaker,
            });
        } else {
            this.circuitBreaker = null;
        }
    }

    /** Returns the active `CircuitBreaker` instance if configured on this client. */
    getCircuitBreaker(): CircuitBreaker | null {
        return this.circuitBreaker;
    }

    /**
     * Dynamically registers a custom or built-in `HttpInterceptor` on this client.
     * Returns an `eject()` disposer function to remove it later.
     */
    use(interceptor: HttpInterceptor): HttpInterceptorDisposer {
        this.interceptors.push(interceptor);
        return () => {
            this.removeInterceptor(interceptor);
        };
    }

    /** Shorthand for dynamically registering a custom request interceptor. */
    useRequest(
        onRequest: (context: HttpRequestContext) => void | Promise<void>,
        options?: CustomInterceptorOptions,
    ): HttpInterceptorDisposer {
        return this.use(createRequestInterceptor(onRequest, options));
    }

    /** Shorthand for dynamically registering a custom response interceptor. */
    useResponse(
        onResponse: <T>(
            response: HttpResponse<T>,
            context: HttpRequestContext,
        ) => void | HttpResponse<T> | Promise<void | HttpResponse<T>>,
        options?: CustomInterceptorOptions,
    ): HttpInterceptorDisposer {
        return this.use(createResponseInterceptor(onResponse, options));
    }

    /** Shorthand for dynamically registering a custom error interceptor. */
    useError(
        onError: (
            error: unknown,
            context: HttpRequestContext,
        ) => void | HttpErrorInterceptorResult | Promise<void | HttpErrorInterceptorResult>,
        options?: CustomInterceptorOptions,
    ): HttpInterceptorDisposer {
        return this.use(createErrorInterceptor(onError, options));
    }

    /** Removes a previously registered interceptor by reference or by `name`. */
    removeInterceptor(target: HttpInterceptor | string): boolean {
        const index =
            typeof target === "string"
                ? this.interceptors.findIndex((item) => item.name === target)
                : this.interceptors.indexOf(target);
        if (index === -1) {
            return false;
        }
        this.interceptors.splice(index, 1);
        return true;
    }

    /** Returns a read-only snapshot of all currently active interceptors on this client. */
    getInterceptors(): readonly HttpInterceptor[] {
        return [...this.interceptors];
    }

    /**
     * Creates a new `HttpClient` inheriting base configuration and active interceptors.
     */
    extend(overrides: HttpClientOptions): HttpClient {
        const inheritedInterceptors = this.options.logger
            ? this.interceptors.filter((i) => i.name !== "logging")
            : [...this.interceptors];

        return new HttpClient({
            ...this.options,
            ...overrides,
            defaultHeaders: {
                ...(this.options.defaultHeaders ?? {}),
                ...(overrides.defaultHeaders ?? {}),
            },
            interceptors: [
                ...inheritedInterceptors,
                ...(overrides.interceptors ?? []),
            ],
        });
    }

    async requestWithMeta<T = unknown>(
        req: HttpRequestOptions<T>,
    ): Promise<HttpResponse<T>> {
        const method: HttpMethod = req.method ?? "GET";
        const timeoutMs = Math.max(1, req.timeoutMs ?? this.timeoutMs);
        const responseType: HttpResponseType = req.responseType ?? "json";
        const correlationId = req.correlationId ?? this.generateCorrelationId();
        const policy = normalizeRetryPolicy(
            req.retry !== undefined ? req.retry : this.options.retry,
        );
        const meta: Record<string, unknown> = { ...(req.meta ?? {}) };
        const overallStart = Temporal.Now.instant();

        let attempt = 0;
        let interceptorRetriesUsed = 0;

        while (true) {
            const url = buildUrl(this.options.baseUrl, req.path, req.query);
            const headers: Record<string, string> = {
                ...(responseType === "json" ? { Accept: "application/json" } : {}),
                [this.correlationIdHeader]: correlationId,
                ...(this.options.defaultHeaders ?? {}),
            };
            if (req.idempotencyKey) {
                headers["Idempotency-Key"] = req.idempotencyKey;
            }
            if (req.headers) {
                for (const [k, v] of Object.entries(req.headers)) {
                    if (v !== undefined) {
                        headers[k] = v;
                    }
                }
            }

            const ctx: HttpRequestContext = {
                url,
                method,
                headers,
                body: req.body,
                correlationId,
                idempotencyKey: req.idempotencyKey,
                timeoutMs,
                attempt,
                startedAt: Temporal.Now.instant(),
                meta,
            };

            for (const interceptor of this.interceptors) {
                if (interceptor.onRequest && matchesInterceptor(interceptor, ctx)) {
                    await interceptor.onRequest(ctx);
                }
            }

            let serializedBody: BodyInit | undefined;
            if (ctx.body !== undefined && method !== "GET" && method !== "HEAD") {
                if (isPlainBodyObject(ctx.body)) {
                    if (!Object.keys(ctx.headers).some((k) => k.toLowerCase() === "content-type")) {
                        ctx.headers["Content-Type"] = "application/json";
                    }
                    serializedBody = JSON.stringify(ctx.body);
                } else {
                    serializedBody = ctx.body as BodyInit;
                }
            }

            const { signal, isTimeout } = createCombinedSignal(timeoutMs, req.signal);

            if (this.circuitBreaker) {
                const decision = this.circuitBreaker.beforeRequest(ctx.url, ctx.method);
                if (!decision.allowed) {
                    const openErr = new CircuitBreakerOpenError({
                        method: ctx.method,
                        url: ctx.url,
                        correlationId,
                        attempt,
                        circuitKey: decision.key,
                        retryAfterMs: decision.retryAfterMs,
                    });
                    for (const interceptor of this.interceptors) {
                        if (interceptor.onError && matchesInterceptor(interceptor, ctx)) {
                            await interceptor.onError(openErr, ctx);
                        }
                    }
                    throw openErr;
                }
            }

            try {
                const rawResponse = await this.fetchFn(ctx.url, {
                    method: ctx.method,
                    headers: ctx.headers,
                    ...(serializedBody !== undefined ? { body: serializedBody } : {}),
                    signal,
                });

                this.circuitBreaker?.recordOutcome(ctx.url, ctx.method, {
                    status: rawResponse.status,
                });

                if (
                    !rawResponse.ok &&
                    shouldRetryAttempt({
                        policy,
                        method: ctx.method,
                        attempt,
                        idempotencyKey: ctx.idempotencyKey,
                        response: rawResponse,
                        userAborted: req.signal?.aborted,
                    })
                ) {
                    const retryAfter = policy.respectRetryAfter
                        ? parseRetryAfterMs(rawResponse.headers.get("retry-after"))
                        : null;
                    const delayMs =
                        retryAfter !== null
                            ? Math.min(policy.maxDelayMs, retryAfter)
                            : computeBackoffDelayMs(attempt, policy);
                    attempt += 1;
                    await sleep(delayMs, req.signal);
                    continue;
                }

                const parsedBody = await parseResponseBody(rawResponse, responseType);

                if (!rawResponse.ok) {
                    throw new HttpError({
                        method: ctx.method,
                        url: ctx.url,
                        correlationId,
                        attempt,
                        status: rawResponse.status,
                        statusText: rawResponse.statusText,
                        headers: rawResponse.headers,
                        responseBody: parsedBody,
                    });
                }

                const finalData = req.parse ? req.parse(parsedBody) : (parsedBody as T);
                let result: HttpResponse<T> = {
                    status: rawResponse.status,
                    statusText: rawResponse.statusText,
                    ok: rawResponse.ok,
                    url: rawResponse.url || ctx.url,
                    headers: rawResponse.headers,
                    data: finalData,
                    correlationId,
                    durationMs:
                        Temporal.Now.instant().epochMilliseconds - overallStart.epochMilliseconds,
                    attempts: attempt + 1,
                };

                for (const interceptor of this.interceptors) {
                    if (interceptor.onResponse && matchesInterceptor(interceptor, ctx)) {
                        const modified = await interceptor.onResponse(result, ctx);
                        if (modified !== undefined) {
                            result = modified;
                        }
                    }
                }

                return result;
            } catch (err) {
                let normalizedError: unknown = err;
                if (!(err instanceof HttpError) && !(err instanceof CircuitBreakerOpenError)) {
                    if (req.signal?.aborted) {
                        normalizedError = new HttpAbortError({
                            method: ctx.method,
                            url: ctx.url,
                            correlationId,
                            attempt,
                            cause: err,
                        });
                    } else if (
                        isTimeout() ||
                        (err instanceof DOMException && err.name === "TimeoutError")
                    ) {
                        normalizedError = new HttpTimeoutError({
                            method: ctx.method,
                            url: ctx.url,
                            correlationId,
                            attempt,
                            timeoutMs,
                            cause: err,
                        });
                    } else {
                        normalizedError = new HttpNetworkError({
                            method: ctx.method,
                            url: ctx.url,
                            correlationId,
                            attempt,
                            cause: err,
                        });
                    }
                    if (!(normalizedError instanceof HttpAbortError)) {
                        this.circuitBreaker?.recordOutcome(ctx.url, ctx.method, {
                            error: normalizedError,
                        });
                    }
                }

                // Network/timeout retry path (never retry user-aborted or non-retryable HTTP errors here)
                if (
                    !(normalizedError instanceof HttpError) &&
                    !(normalizedError instanceof HttpAbortError) &&
                    shouldRetryAttempt({
                        policy,
                        method: ctx.method,
                        attempt,
                        idempotencyKey: ctx.idempotencyKey,
                        error: normalizedError,
                        userAborted: req.signal?.aborted,
                    })
                ) {
                    const delayMs = computeBackoffDelayMs(attempt, policy);
                    attempt += 1;
                    await sleep(delayMs, req.signal);
                    continue;
                }

                let shouldInterceptorRetry = false;
                for (const interceptor of this.interceptors) {
                    if (interceptor.onError && matchesInterceptor(interceptor, ctx)) {
                        const decision = await interceptor.onError(normalizedError, ctx);
                        if (!decision) {
                            continue;
                        }
                        if (decision.fallbackResponse !== undefined) {
                            return decision.fallbackResponse as HttpResponse<T>;
                        }
                        if (decision.replaceError !== undefined) {
                            normalizedError = decision.replaceError;
                        }
                        if (decision.retry) {
                            shouldInterceptorRetry = true;
                        }
                    }
                }

                if (shouldInterceptorRetry && interceptorRetriesUsed < 1) {
                    interceptorRetriesUsed += 1;
                    attempt += 1;
                    continue;
                }

                throw normalizedError;
            }
        }
    }

    async request<T = unknown>(req: HttpRequestOptions<T>): Promise<T> {
        const res = await this.requestWithMeta<T>(req);
        return res.data;
    }

    get<T = unknown>(
        path: string,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ): Promise<T> {
        return this.request<T>({ ...options, method: "GET", path });
    }

    post<T = unknown>(
        path: string,
        body?: unknown,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ): Promise<T> {
        return this.request<T>({ ...options, method: "POST", path, body });
    }

    put<T = unknown>(
        path: string,
        body?: unknown,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ): Promise<T> {
        return this.request<T>({ ...options, method: "PUT", path, body });
    }

    patch<T = unknown>(
        path: string,
        body?: unknown,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ): Promise<T> {
        return this.request<T>({ ...options, method: "PATCH", path, body });
    }

    delete<T = unknown>(
        path: string,
        options?: Omit<HttpRequestOptions<T>, "method" | "path">,
    ): Promise<T> {
        return this.request<T>({ ...options, method: "DELETE", path });
    }

    head(
        path: string,
        options?: Omit<HttpRequestOptions<void>, "method" | "path" | "body" | "responseType">,
    ): Promise<HttpResponse<void>> {
        return this.requestWithMeta<void>({
            ...options,
            method: "HEAD",
            path,
            responseType: "text",
        });
    }
}

export function createHttpClient(options?: HttpClientOptions): HttpClient {
    return new HttpClient(options);
}

export {
    configureHttpClient,
    getHttpClient,
    http,
    isHttpClientConfigured,
    resetHttpClient,
    type GlobalHttpClient,
} from "./default.js";
