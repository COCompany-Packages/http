import type { HttpClient } from "../client/index.js";
import type { HttpClientOptions } from "../types/index.js";
import {
    createLazyClientResolver,
    createScopedRequestClient,
    resolveCorrelationHeaderName,
    resolveCorrelationId,
    type AdapterCorrelationOptions,
} from "./shared.js";

export interface HonoLikeContext {
    req: {
        header(name: string): string | undefined;
    };
    header(name: string, value: string): void;
    set(key: string, value: unknown): void;
}

export type HonoNextFn = () => Promise<void>;

export interface HonoHttpAdapterOptions
    extends HttpClientOptions,
        AdapterCorrelationOptions {
    readonly client?: HttpClient;
    /** Context key under which the scoped `HttpClient` is stored (default: `"http"`). */
    readonly contextKey?: string;
}

/**
 * Hono middleware that propagates the configured correlation header (default `X-Correlation-Id`)
 * and stores a request-scoped `HttpClient` in `c.get("http")`.
 */
export function createHonoHttpMiddleware(
    options: HonoHttpAdapterOptions = {},
): (c: HonoLikeContext, next: HonoNextFn) => Promise<void> {
    const resolveBaseClient = createLazyClientResolver(options);
    const headerName = resolveCorrelationHeaderName(options.correlationHeader);
    const validateUuid = options.validateUuid ?? false;
    const contextKey = options.contextKey ?? "http";

    return async (c, next) => {
        const baseClient = resolveBaseClient();
        const correlationId = resolveCorrelationId(c.req.header(headerName), validateUuid);
        c.header(headerName, correlationId);
        c.set("correlationId", correlationId);
        c.set(contextKey, createScopedRequestClient(baseClient, correlationId, headerName));
        await next();
    };
}
