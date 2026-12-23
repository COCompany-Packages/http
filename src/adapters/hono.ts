import { createHttpClient, type HttpClient } from "../client/index.js";
import type { HttpClientOptions } from "../types/index.js";

export interface HonoLikeContext {
    req: {
        header(name: string): string | undefined;
    };
    header(name: string, value: string): void;
    set(key: string, value: unknown): void;
}

export type HonoNextFn = () => Promise<void>;

export interface HonoHttpAdapterOptions extends HttpClientOptions {
    readonly client?: HttpClient;
    readonly correlationHeader?: string;
    /** Context key under which the scoped `HttpClient` is stored (default: `"http"`). */
    readonly contextKey?: string;
}

/**
 * Hono middleware that propagates `X-Correlation-Id` and stores a request-scoped
 * `HttpClient` in `c.get("http")`.
 */
export function createHonoHttpMiddleware(
    options: HonoHttpAdapterOptions = {},
): (c: HonoLikeContext, next: HonoNextFn) => Promise<void> {
    const baseClient = options.client ?? createHttpClient(options);
    const headerName = options.correlationHeader ?? "x-correlation-id";
    const contextKey = options.contextKey ?? "http";

    return async (c, next) => {
        const correlationId =
            c.req.header(headerName)?.trim() ||
            (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `req-${Temporal.Now.instant().epochNanoseconds.toString(36)}`);
        c.header("X-Correlation-Id", correlationId);
        c.set("correlationId", correlationId);
        c.set(
            contextKey,
            baseClient.extend({
                generateCorrelationId: () => correlationId,
                circuitBreaker: baseClient.getCircuitBreaker() ?? undefined,
            }),
        );
        await next();
    };
}
