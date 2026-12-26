import type { CircuitBreaker } from "../circuit-breaker/index.js";
import type { CustomInterceptorOptions } from "../interceptors/index.js";
import type {
    HttpClientOptions,
    HttpErrorInterceptorResult,
    HttpInterceptor,
    HttpInterceptorDisposer,
    HttpRequestContext,
    HttpRequestOptions,
    HttpResponse,
} from "../types/index.js";
import { createHttpClient, HttpClient } from "./index.js";

const HTTP_CLIENT_OPTION_KEYS: readonly (keyof HttpClientOptions)[] = [
    "baseUrl",
    "timeoutMs",
    "defaultHeaders",
    "retry",
    "circuitBreaker",
    "correlationIdHeader",
    "generateCorrelationId",
    "interceptors",
    "logger",
    "fetchImpl",
];

let defaultHttpClientInstance: HttpClient | null = null;
let defaultHttpClientConfigured = false;

/**
 * Configures or replaces the process-wide global `HttpClient` instance.
 * Call once at application startup (e.g. `root.ts` / `main.ts`) with `baseUrl`,
 * `defaultHeaders`, `interceptors`, `retry`, `circuitBreaker`, `logger`, etc.
 *
 * Independent clients created via `createHttpClient(...)` or `new HttpClient(...)`
 * do NOT inherit this global configuration unless derived via `http.extend(...)`.
 */
export function configureHttpClient(config: HttpClientOptions | HttpClient): HttpClient {
    defaultHttpClientInstance =
        config instanceof HttpClient ? config : createHttpClient(config);
    defaultHttpClientConfigured = true;
    return defaultHttpClientInstance;
}

/**
 * Returns the process-wide global `HttpClient` instance (lazily initialized if unconfigured).
 */
export function getHttpClient(): HttpClient {
    if (defaultHttpClientInstance === null) {
        defaultHttpClientInstance = createHttpClient();
    }
    return defaultHttpClientInstance;
}

/**
 * Returns `true` when `configureHttpClient(...)` has been called and not reset.
 */
export function isHttpClientConfigured(): boolean {
    return defaultHttpClientConfigured;
}

/**
 * Clears the global `HttpClient` instance (useful for isolated unit tests).
 */
export function resetHttpClient(): void {
    defaultHttpClientInstance = null;
    defaultHttpClientConfigured = false;
}

/**
 * Extracts explicit `HttpClientOptions` keys from an adapter options object.
 */
export function extractHttpClientOptions(
    options: HttpClientOptions,
): { readonly overrides: HttpClientOptions; readonly hasOverrides: boolean } {
    const overrides: Record<string, unknown> = {};
    let hasOverrides = false;
    for (const key of HTTP_CLIENT_OPTION_KEYS) {
        const value = options[key];
        if (value !== undefined) {
            overrides[key] = value;
            hasOverrides = true;
        }
    }
    return { overrides: overrides as HttpClientOptions, hasOverrides };
}

/**
 * Resolves the base `HttpClient` for framework adapters:
 * - Uses `options.client` when explicitly provided.
 * - Reuses/extends the global configured `HttpClient` when `configureHttpClient(...)` was called.
 * - Otherwise creates a fresh client with `options`.
 */
export function resolveAdapterHttpClient(
    options: HttpClientOptions & { readonly client?: HttpClient | undefined } = {},
): HttpClient {
    if (options.client) {
        return options.client;
    }
    const { overrides, hasOverrides } = extractHttpClientOptions(options);
    if (isHttpClientConfigured()) {
        return hasOverrides ? getHttpClient().extend(overrides) : getHttpClient();
    }
    return createHttpClient(overrides);
}

/**
 * Public interface of the global `http` singleton facade (mirrors `HttpClient`).
 */
export interface GlobalHttpClient {
    getCircuitBreaker(): CircuitBreaker | null;
    use(interceptor: HttpInterceptor): HttpInterceptorDisposer;
    useRequest(
        onRequest: (context: HttpRequestContext) => void | Promise<void>,
        options?: CustomInterceptorOptions,
    ): HttpInterceptorDisposer;
    useResponse(
        onResponse: <T>(
            response: HttpResponse<T>,
            context: HttpRequestContext,
        ) => void | HttpResponse<T> | Promise<void | HttpResponse<T>>,
        options?: CustomInterceptorOptions,
    ): HttpInterceptorDisposer;
    useError(
        onError: (
            error: unknown,
            context: HttpRequestContext,
        ) => void | HttpErrorInterceptorResult | Promise<void | HttpErrorInterceptorResult>,
        options?: CustomInterceptorOptions,
    ): HttpInterceptorDisposer;
    removeInterceptor(target: HttpInterceptor | string): boolean;
    getInterceptors(): readonly HttpInterceptor[];
    extend(overrides: HttpClientOptions): HttpClient;
    requestWithMeta<T = unknown>(req: HttpRequestOptions<T>): Promise<HttpResponse<T>>;
    request<T = unknown>(req: HttpRequestOptions<T>): Promise<T>;
    get<T = unknown>(
        path: string,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ): Promise<T>;
    post<T = unknown>(
        path: string,
        body?: unknown,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ): Promise<T>;
    put<T = unknown>(
        path: string,
        body?: unknown,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ): Promise<T>;
    patch<T = unknown>(
        path: string,
        body?: unknown,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ): Promise<T>;
    delete<T = unknown>(
        path: string,
        options?: Omit<HttpRequestOptions<T>, "method" | "path">,
    ): Promise<T>;
    head(
        path: string,
        options?: Omit<HttpRequestOptions<void>, "method" | "path" | "body" | "responseType">,
    ): Promise<HttpResponse<void>>;
}

/**
 * Stable global `HttpClient` singleton facade.
 *
 * Safe to import at the top of any module even before `configureHttpClient(...)` runs
 * in `root.ts`: every method dynamically delegates to the active global `HttpClient`.
 */
export const http: GlobalHttpClient = {
    getCircuitBreaker: () => getHttpClient().getCircuitBreaker(),
    use: (interceptor) => getHttpClient().use(interceptor),
    useRequest: (onRequest, options) => getHttpClient().useRequest(onRequest, options),
    useResponse: (onResponse, options) => getHttpClient().useResponse(onResponse, options),
    useError: (onError, options) => getHttpClient().useError(onError, options),
    removeInterceptor: (target) => getHttpClient().removeInterceptor(target),
    getInterceptors: () => getHttpClient().getInterceptors(),
    extend: (overrides) => getHttpClient().extend(overrides),
    requestWithMeta: <T = unknown>(req: HttpRequestOptions<T>) =>
        getHttpClient().requestWithMeta<T>(req),
    request: <T = unknown>(req: HttpRequestOptions<T>) => getHttpClient().request<T>(req),
    get: <T = unknown>(
        path: string,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ) => getHttpClient().get<T>(path, options),
    post: <T = unknown>(
        path: string,
        body?: unknown,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ) => getHttpClient().post<T>(path, body, options),
    put: <T = unknown>(
        path: string,
        body?: unknown,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ) => getHttpClient().put<T>(path, body, options),
    patch: <T = unknown>(
        path: string,
        body?: unknown,
        options?: Omit<HttpRequestOptions<T>, "method" | "path" | "body">,
    ) => getHttpClient().patch<T>(path, body, options),
    delete: <T = unknown>(
        path: string,
        options?: Omit<HttpRequestOptions<T>, "method" | "path">,
    ) => getHttpClient().delete<T>(path, options),
    head: (
        path: string,
        options?: Omit<HttpRequestOptions<void>, "method" | "path" | "body" | "responseType">,
    ) => getHttpClient().head(path, options),
};
