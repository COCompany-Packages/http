import { setHeader, setHeaderIfAbsent } from "../client/headers.js";
import { testRegexSafely } from "../internal/guards.js";
import type {
    HttpErrorInterceptorResult,
    HttpInterceptor,
    HttpInterceptorMatcher,
    HttpLogger,
    HttpRequestContext,
    HttpResponse,
} from "../types/index.js";

/**
 * Evaluates whether an `HttpInterceptor` should execute for the given request context.
 */
export function matchesInterceptor(
    interceptor: HttpInterceptor,
    ctx: HttpRequestContext,
): boolean {
    const matcher = interceptor.match;
    if (!matcher) {
        return true;
    }
    if (typeof matcher === "function") {
        return matcher(ctx);
    }
    if (typeof matcher === "string") {
        return ctx.url.includes(matcher);
    }
    if (matcher instanceof RegExp) {
        return testRegexSafely(matcher, ctx.url);
    }
    if (matcher.methods && matcher.methods.length > 0 && !matcher.methods.includes(ctx.method)) {
        return false;
    }
    if (matcher.url !== undefined) {
        const urlOk =
            typeof matcher.url === "string"
                ? ctx.url.includes(matcher.url)
                : testRegexSafely(matcher.url, ctx.url);
        if (!urlOk) {
            return false;
        }
    }
    if (matcher.host !== undefined) {
        let host: string;
        try {
            host = new URL(ctx.url).host;
        } catch {
            host = "";
        }
        const hostOk =
            typeof matcher.host === "string"
                ? host === matcher.host || host.endsWith(`.${matcher.host}`)
                : testRegexSafely(matcher.host, host);
        if (!hostOk) {
            return false;
        }
    }
    return true;
}

/**
 * Creates a reusable, typed custom `HttpInterceptor` with optional request/response/error hooks
 * and optional route/method/host `match` filtering.
 */
export function createInterceptor(definition: HttpInterceptor): HttpInterceptor {
    return { ...definition };
}

export interface CustomInterceptorOptions {
    readonly name?: string | undefined;
    readonly match?: HttpInterceptorMatcher | undefined;
}

/**
 * Creates a custom request-only `HttpInterceptor`.
 */
export function createRequestInterceptor(
    onRequest: (context: HttpRequestContext) => void | Promise<void>,
    options: CustomInterceptorOptions = {},
): HttpInterceptor {
    return {
        ...(options.name !== undefined ? { name: options.name } : {}),
        ...(options.match !== undefined ? { match: options.match } : {}),
        onRequest,
    };
}

/**
 * Creates a custom response-only `HttpInterceptor` capable of inspecting or transforming responses.
 */
export function createResponseInterceptor(
    onResponse: <T>(
        response: HttpResponse<T>,
        context: HttpRequestContext,
    ) => void | HttpResponse<T> | Promise<void | HttpResponse<T>>,
    options: CustomInterceptorOptions = {},
): HttpInterceptor {
    return {
        ...(options.name !== undefined ? { name: options.name } : {}),
        ...(options.match !== undefined ? { match: options.match } : {}),
        onResponse,
    };
}

/**
 * Creates a custom error-only `HttpInterceptor` capable of retrying, replacing errors,
 * or returning a fallback response.
 */
export function createErrorInterceptor(
    onError: (
        error: unknown,
        context: HttpRequestContext,
    ) => void | HttpErrorInterceptorResult | Promise<void | HttpErrorInterceptorResult>,
    options: CustomInterceptorOptions = {},
): HttpInterceptor {
    return {
        ...(options.name !== undefined ? { name: options.name } : {}),
        ...(options.match !== undefined ? { match: options.match } : {}),
        onError,
    };
}

/**
 * Composes multiple interceptors into a single reusable `HttpInterceptor` executing in order.
 */
export function composeInterceptors(
    name: string,
    interceptors: readonly HttpInterceptor[],
    options: { readonly match?: HttpInterceptorMatcher | undefined } = {},
): HttpInterceptor {
    const list = [...interceptors];
    return {
        name,
        ...(options.match !== undefined ? { match: options.match } : {}),
        async onRequest(ctx): Promise<void> {
            for (const item of list) {
                if (item.onRequest && matchesInterceptor(item, ctx)) {
                    await item.onRequest(ctx);
                }
            }
        },
        async onResponse<T>(res: HttpResponse<T>, ctx: HttpRequestContext): Promise<HttpResponse<T>> {
            let current = res;
            for (const item of list) {
                if (item.onResponse && matchesInterceptor(item, ctx)) {
                    const updated = await item.onResponse(current, ctx);
                    if (updated !== undefined) {
                        current = updated;
                    }
                }
            }
            return current;
        },
        async onError(err, ctx): Promise<HttpErrorInterceptorResult | undefined> {
            let mergedRetry = false;
            let activeError: unknown = err;
            let hasReplacedError = false;

            for (const item of list) {
                if (item.onError && matchesInterceptor(item, ctx)) {
                    const decision = await item.onError(activeError, ctx);
                    if (!decision) continue;
                    if (decision.fallbackResponse !== undefined) {
                        return decision;
                    }
                    if (decision.replaceError !== undefined) {
                        activeError = decision.replaceError;
                        hasReplacedError = true;
                    }
                    if (decision.retry) {
                        mergedRetry = true;
                    }
                }
            }

            if (mergedRetry || hasReplacedError) {
                return {
                    ...(mergedRetry ? { retry: true } : {}),
                    ...(hasReplacedError ? { replaceError: activeError } : {}),
                };
            }
            return undefined;
        },
    };
}

const DEFAULT_REDACTED_HEADERS: ReadonlySet<string> = new Set([
    "authorization",
    "proxy-authorization",
    "cookie",
    "set-cookie",
    "x-api-key",
]);

function redactHeaders(
    headers: Readonly<Record<string, string>>,
    redacted: ReadonlySet<string>,
): Record<string, string> {
    const safe: Record<string, string> = {};
    for (const [key, value] of Object.entries(headers)) {
        safe[key] = redacted.has(key.toLowerCase()) ? "[REDACTED]" : value;
    }
    return safe;
}

/**
 * Injects a `Bearer` token into the `Authorization` header on every request.
 */
export function createBearerAuthInterceptor(
    getToken: () => string | Promise<string>,
    options: { readonly headerName?: string; readonly scheme?: string } = {},
): HttpInterceptor {
    const headerName = options.headerName ?? "Authorization";
    const scheme = options.scheme ?? "Bearer";
    return {
        name: "bearer-auth",
        async onRequest(ctx: HttpRequestContext): Promise<void> {
            const token = (await getToken()).trim();
            if (token) {
                setHeader(ctx.headers, headerName, `${scheme} ${token}`);
            }
        },
    };
}

/**
 * Injects an API key header (default: `X-API-Key`) on every request.
 */
export function createApiKeyInterceptor(
    apiKey: string | (() => string | Promise<string>),
    headerName = "X-API-Key",
): HttpInterceptor {
    return {
        name: "api-key",
        async onRequest(ctx: HttpRequestContext): Promise<void> {
            const resolved = typeof apiKey === "function" ? await apiKey() : apiKey;
            if (resolved.trim()) {
                setHeader(ctx.headers, headerName, resolved.trim());
            }
        },
    };
}

/**
 * Injects static default headers when not already set on the request.
 */
export function createDefaultHeadersInterceptor(
    headers: Readonly<Record<string, string>>,
): HttpInterceptor {
    return {
        name: "default-headers",
        onRequest(ctx: HttpRequestContext): void {
            for (const [key, value] of Object.entries(headers)) {
                setHeaderIfAbsent(ctx.headers, key, value);
            }
        },
    };
}

export interface LoggingInterceptorOptions {
    /** Include redacted request headers in debug logs (default: false). */
    readonly logHeaders?: boolean | undefined;
    /** Additional header names (case-insensitive) to redact. */
    readonly redactedHeaders?: readonly string[] | undefined;
}

/**
 * Structured request/response/error logging interceptor compatible with `@co-company/logger`.
 * Automatically redacts sensitive headers (`Authorization`, `Cookie`, `X-API-Key`).
 */
export function createLoggingInterceptor(
    logger: HttpLogger,
    options: LoggingInterceptorOptions = {},
): HttpInterceptor {
    const redacted = new Set(DEFAULT_REDACTED_HEADERS);
    for (const h of options.redactedHeaders ?? []) {
        redacted.add(h.toLowerCase());
    }

    return {
        name: "logging",
        onRequest(ctx): void {
            logger.debug?.("HTTP request started", {
                method: ctx.method,
                url: ctx.url,
                correlationId: ctx.correlationId,
                attempt: ctx.attempt,
                ...(options.logHeaders ? { headers: redactHeaders(ctx.headers, redacted) } : {}),
            });
        },
        onResponse(res, ctx): void {
            logger.info?.("HTTP request completed", {
                method: ctx.method,
                url: ctx.url,
                status: res.status,
                durationMs: res.durationMs,
                attempts: res.attempts,
                correlationId: res.correlationId,
            });
        },
        onError(error, ctx): void {
            logger.warn?.("HTTP request failed", {
                method: ctx.method,
                url: ctx.url,
                correlationId: ctx.correlationId,
                attempt: ctx.attempt,
                error: error instanceof Error ? error.message : String(error),
            });
        },
    };
}
