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
import { generateCorrelationId, toFinitePositive } from "../internal/guards.js";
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
import {
    deleteHeader,
    hasHeader,
    mergeHeadersCaseInsensitive,
    setHeader,
} from "./headers.js";

const RELATIVE_URL_BASE = "http://__co_http_relative__.invalid";

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (ms <= 0) {
        if (signal?.aborted) {
            return Promise.reject(signal.reason ?? new Error("Aborted"));
        }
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

function isReplayableBody(body: unknown): boolean {
    return !(typeof ReadableStream !== "undefined" && body instanceof ReadableStream);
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

    const isAbsolute = /^https?:\/\//i.test(target);
    const url = isAbsolute ? new URL(target) : new URL(target, RELATIVE_URL_BASE);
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

    if (isAbsolute) {
        return url.toString();
    }

    if (target.startsWith("?") || target.startsWith("#")) {
        return `${url.search}${url.hash}`;
    }
    const pathPart =
        !target.startsWith("/") && url.pathname.startsWith("/")
            ? url.pathname.slice(1)
            : url.pathname;
    return `${pathPart}${url.search}${url.hash}`;
}

async function parseResponseBody(
    response: Response,
    responseType: HttpResponseType,
    method: HttpMethod,
): Promise<unknown> {
    if (responseType === "raw") {
        return response;
    }
    if (
        method === "HEAD" ||
        response.status === 204 ||
        response.status === 205 ||
        response.status === 304
    ) {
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

type ErrorInterceptorOutcome<T> =
    | { readonly fallbackResponse: HttpResponse<T> }
    | { readonly error: unknown; readonly retry: boolean };

/**
 * Production-grade, zero-dependency, Temporal-native HTTP client built on the Fetch standard.
 *
 * Features:
 * - Idempotency-aware exponential backoff retries with equal jitter & `Retry-After` support
 * - Composable request, response, and error interceptors (including OAuth2 `401` retry)
 * - Automatic `X-Correlation-Id` propagation & `Idempotency-Key` support
 * - Structured error hierarchy (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`)
 * - Runtime response parsing/validation hook (`parse`) compatible with Zod or custom validators
 */
export class HttpClient {
    private readonly options: HttpClientOptions;
    private readonly timeoutMs: number;
    private readonly correlationIdHeader: string;
    private readonly generateCorrelationIdFn: () => string;
    private readonly fetchFn: typeof fetch;
    private readonly interceptors: HttpInterceptor[];
    private readonly autoLoggingInterceptor: HttpInterceptor | null;
    private readonly circuitBreaker: CircuitBreaker | null;

    constructor(options: HttpClientOptions = {}) {
        this.options = options;
        this.timeoutMs = toFinitePositive(options.timeoutMs, 10_000, 1);
        this.correlationIdHeader = options.correlationIdHeader ?? "X-Correlation-Id";
        this.generateCorrelationIdFn = options.generateCorrelationId ?? generateCorrelationId;
        this.fetchFn = options.fetchImpl ?? globalThis.fetch;

        const baseInterceptors = [...(options.interceptors ?? [])];
        if (options.logger) {
            this.autoLoggingInterceptor = createLoggingInterceptor(options.logger);
            baseInterceptors.push(this.autoLoggingInterceptor);
        } else {
            this.autoLoggingInterceptor = null;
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
     * Creates a new `HttpClient` inheriting base configuration, circuit breaker, and active interceptors.
     */
    extend(overrides: HttpClientOptions): HttpClient {
        const inheritedInterceptors = this.autoLoggingInterceptor
            ? this.interceptors.filter((i) => i !== this.autoLoggingInterceptor)
            : [...this.interceptors];

        const hasExplicitLogger = Object.prototype.hasOwnProperty.call(overrides, "logger");
        const effectiveLogger = hasExplicitLogger ? overrides.logger : this.options.logger;
        const effectiveCircuitBreaker =
            overrides.circuitBreaker !== undefined
                ? overrides.circuitBreaker
                : (this.circuitBreaker ?? undefined);

        return new HttpClient({
            ...this.options,
            ...overrides,
            logger: effectiveLogger,
            circuitBreaker: effectiveCircuitBreaker,
            defaultHeaders: mergeHeadersCaseInsensitive(
                this.options.defaultHeaders,
                overrides.defaultHeaders,
            ),
            interceptors: [
                ...inheritedInterceptors,
                ...(overrides.interceptors ?? []),
            ],
        });
    }

    private async runErrorInterceptors<T>(
        initialError: unknown,
        ctx: HttpRequestContext,
        allowRetry: boolean,
    ): Promise<ErrorInterceptorOutcome<T>> {
        let activeError = initialError;
        let shouldRetry = false;
        const snapshot = [...this.interceptors];

        for (const interceptor of snapshot) {
            if (interceptor.onError && matchesInterceptor(interceptor, ctx)) {
                const decision = await interceptor.onError(activeError, ctx);
                if (!decision) {
                    continue;
                }
                if (decision.fallbackResponse !== undefined) {
                    return { fallbackResponse: decision.fallbackResponse as HttpResponse<T> };
                }
                if (decision.replaceError !== undefined) {
                    activeError = decision.replaceError;
                }
                if (decision.retry && allowRetry) {
                    shouldRetry = true;
                }
            }
        }

        return { error: activeError, retry: shouldRetry };
    }

    private async sleepForBackoff<T>(
        delayMs: number,
        signal: AbortSignal | undefined,
        ctx: HttpRequestContext,
        attempt: number,
    ): Promise<HttpResponse<T> | undefined> {
        try {
            await sleep(delayMs, signal);
            return undefined;
        } catch (sleepErr) {
            const abortErr = new HttpAbortError({
                method: ctx.method,
                url: ctx.url,
                correlationId: ctx.correlationId,
                attempt,
                cause: sleepErr,
            });
            const outcome = await this.runErrorInterceptors<T>(abortErr, ctx, false);
            if ("fallbackResponse" in outcome) {
                return outcome.fallbackResponse;
            }
            throw outcome.error;
        }
    }

    async requestWithMeta<T = unknown>(
        req: HttpRequestOptions<T>,
    ): Promise<HttpResponse<T>> {
        const method: HttpMethod = req.method ?? "GET";
        const timeoutMs = toFinitePositive(req.timeoutMs, this.timeoutMs, 1);
        const responseType: HttpResponseType = req.responseType ?? "json";
        const correlationId = req.correlationId ?? this.generateCorrelationIdFn();
        const policy = normalizeRetryPolicy(
            req.retry !== undefined ? req.retry : this.options.retry,
        );
        const meta: Record<string, unknown> = { ...(req.meta ?? {}) };
        const overallStart = Temporal.Now.instant();

        let attempt = 0;
        let interceptorRetriesUsed = 0;

        while (true) {
            const url = buildUrl(this.options.baseUrl, req.path, req.query);
            const headers: Record<string, string> = {};
            if (responseType === "json") {
                setHeader(headers, "Accept", "application/json");
            }
            if (this.options.defaultHeaders) {
                for (const [k, v] of Object.entries(this.options.defaultHeaders)) {
                    if (v !== undefined) {
                        setHeader(headers, k, v);
                    }
                }
            }
            // Apply correlation ID after defaultHeaders so it always takes precedence over defaults.
            setHeader(headers, this.correlationIdHeader, correlationId);
            if (req.idempotencyKey) {
                setHeader(headers, "Idempotency-Key", req.idempotencyKey);
            }
            if (req.headers) {
                for (const [k, v] of Object.entries(req.headers)) {
                    if (v === undefined) {
                        deleteHeader(headers, k);
                    } else {
                        setHeader(headers, k, v);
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

            for (const interceptor of [...this.interceptors]) {
                if (interceptor.onRequest && matchesInterceptor(interceptor, ctx)) {
                    await interceptor.onRequest(ctx);
                }
            }

            let serializedBody: BodyInit | undefined;
            if (ctx.body !== undefined && method !== "GET" && method !== "HEAD") {
                if (isPlainBodyObject(ctx.body)) {
                    if (!hasHeader(ctx.headers, "content-type")) {
                        setHeader(ctx.headers, "Content-Type", "application/json");
                    }
                    serializedBody = JSON.stringify(ctx.body);
                } else {
                    serializedBody = ctx.body as BodyInit;
                }
            }

            const canReplayBody =
                isReplayableBody(ctx.body) && isReplayableBody(serializedBody);

            // Check circuit breaker before allocating timeout timers/signals.
            let circuitGeneration: number | undefined;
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
                    const outcome = await this.runErrorInterceptors<T>(openErr, ctx, false);
                    if ("fallbackResponse" in outcome) {
                        return outcome.fallbackResponse;
                    }
                    throw outcome.error;
                }
                circuitGeneration = decision.generation;
            }

            const { signal, isTimeout } = createCombinedSignal(timeoutMs, req.signal);
            let rawResponse: Response;

            try {
                rawResponse = await this.fetchFn(ctx.url, {
                    method: ctx.method,
                    headers: ctx.headers,
                    ...(serializedBody !== undefined ? { body: serializedBody } : {}),
                    signal,
                });
            } catch (err) {
                let normalizedError: unknown;
                if (req.signal?.aborted) {
                    normalizedError = new HttpAbortError({
                        method: ctx.method,
                        url: ctx.url,
                        correlationId,
                        attempt,
                        cause: err,
                    });
                    this.circuitBreaker?.releaseProbe(ctx.url, ctx.method, circuitGeneration);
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
                    this.circuitBreaker?.recordOutcome(
                        ctx.url,
                        ctx.method,
                        { error: normalizedError },
                        circuitGeneration,
                    );
                } else {
                    normalizedError = new HttpNetworkError({
                        method: ctx.method,
                        url: ctx.url,
                        correlationId,
                        attempt,
                        cause: err,
                    });
                    this.circuitBreaker?.recordOutcome(
                        ctx.url,
                        ctx.method,
                        { error: normalizedError },
                        circuitGeneration,
                    );
                }

                // Network/timeout retry path (never retry user-aborted or non-replayable bodies)
                if (
                    !(normalizedError instanceof HttpAbortError) &&
                    canReplayBody &&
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
                    const fallback = await this.sleepForBackoff<T>(
                        delayMs,
                        req.signal,
                        ctx,
                        attempt,
                    );
                    if (fallback !== undefined) {
                        return fallback;
                    }
                    continue;
                }

                const outcome = await this.runErrorInterceptors<T>(
                    normalizedError,
                    ctx,
                    canReplayBody,
                );
                if ("fallbackResponse" in outcome) {
                    return outcome.fallbackResponse;
                }
                if (outcome.retry && interceptorRetriesUsed < 1 && canReplayBody) {
                    interceptorRetriesUsed += 1;
                    attempt += 1;
                    continue;
                }
                throw outcome.error;
            }

            if (!rawResponse.ok) {
                this.circuitBreaker?.recordOutcome(
                    ctx.url,
                    ctx.method,
                    { status: rawResponse.status },
                    circuitGeneration,
                );

                if (
                    canReplayBody &&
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
                    await rawResponse.body?.cancel().catch(() => {});
                    attempt += 1;
                    const fallback = await this.sleepForBackoff<T>(
                        delayMs,
                        req.signal,
                        ctx,
                        attempt,
                    );
                    if (fallback !== undefined) {
                        return fallback;
                    }
                    continue;
                }

                let parsedErrorBody: unknown;
                let bodyReadError: unknown;
                try {
                    parsedErrorBody = await parseResponseBody(
                        rawResponse,
                        responseType,
                        ctx.method,
                    );
                } catch (err) {
                    bodyReadError = err;
                }

                const httpErr = new HttpError({
                    method: ctx.method,
                    url: ctx.url,
                    correlationId,
                    attempt,
                    status: rawResponse.status,
                    statusText: rawResponse.statusText,
                    headers: rawResponse.headers,
                    responseBody: parsedErrorBody,
                    ...(bodyReadError !== undefined ? { cause: bodyReadError } : {}),
                });

                const outcome = await this.runErrorInterceptors<T>(
                    httpErr,
                    ctx,
                    canReplayBody,
                );
                if ("fallbackResponse" in outcome) {
                    return outcome.fallbackResponse;
                }
                if (outcome.retry && interceptorRetriesUsed < 1 && canReplayBody) {
                    interceptorRetriesUsed += 1;
                    attempt += 1;
                    continue;
                }
                throw outcome.error;
            }

            let parsedBody: unknown;
            try {
                parsedBody = await parseResponseBody(rawResponse, responseType, ctx.method);
            } catch (bodyErr) {
                let errToHandle: unknown = bodyErr;
                if (req.signal?.aborted) {
                    errToHandle = new HttpAbortError({
                        method: ctx.method,
                        url: ctx.url,
                        correlationId,
                        attempt,
                        cause: bodyErr,
                    });
                    this.circuitBreaker?.releaseProbe(ctx.url, ctx.method, circuitGeneration);
                } else if (
                    isTimeout() ||
                    (bodyErr instanceof DOMException && bodyErr.name === "TimeoutError")
                ) {
                    errToHandle = new HttpTimeoutError({
                        method: ctx.method,
                        url: ctx.url,
                        correlationId,
                        attempt,
                        timeoutMs,
                        cause: bodyErr,
                    });
                    this.circuitBreaker?.recordOutcome(
                        ctx.url,
                        ctx.method,
                        { error: errToHandle },
                        circuitGeneration,
                    );
                } else {
                    this.circuitBreaker?.releaseProbe(ctx.url, ctx.method, circuitGeneration);
                }

                const outcome = await this.runErrorInterceptors<T>(errToHandle, ctx, false);
                if ("fallbackResponse" in outcome) {
                    return outcome.fallbackResponse;
                }
                throw outcome.error;
            }

            this.circuitBreaker?.recordOutcome(
                ctx.url,
                ctx.method,
                { status: rawResponse.status },
                circuitGeneration,
            );

            // req.parse and onResponse execute outside transport error handling so failures
            // are never misclassified as HttpNetworkError, double-recorded, or retried.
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

            for (const interceptor of [...this.interceptors]) {
                if (interceptor.onResponse && matchesInterceptor(interceptor, ctx)) {
                    const modified = await interceptor.onResponse(result, ctx);
                    if (modified !== undefined) {
                        result = modified;
                    }
                }
            }

            return result;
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
