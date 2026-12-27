import type { HttpClient } from "../client/index.js";
import type { HttpClientOptions } from "../types/index.js";
import {
    createLazyClientResolver,
    createScopedRequestClient,
    readIncomingHeader,
    resolveCorrelationHeaderName,
    resolveCorrelationId,
    type AdapterCorrelationOptions,
} from "./shared.js";

export interface KoaLikeContext {
    readonly headers: Readonly<Record<string, string | string[] | undefined>>;
    readonly state: Record<string, unknown>;
    set(field: string, value: string): void;
}

export type KoaNextFn = () => Promise<unknown>;

export interface KoaHttpAdapterOptions
    extends HttpClientOptions,
        AdapterCorrelationOptions {
    readonly client?: HttpClient;
    /** Key on `ctx.state` storing the scoped `HttpClient` (default: `"http"`). */
    readonly stateKey?: string;
}

/**
 * Koa middleware that propagates the configured correlation header (default `X-Correlation-Id`)
 * and attaches a correlation-scoped `HttpClient` to `ctx.state.http`.
 */
export function createKoaHttpMiddleware(
    options: KoaHttpAdapterOptions = {},
): (ctx: KoaLikeContext, next: KoaNextFn) => Promise<void> {
    const resolveBaseClient = createLazyClientResolver(options);
    const headerName = resolveCorrelationHeaderName(options.correlationHeader);
    const validateUuid = options.validateUuid ?? false;
    const stateKey = options.stateKey ?? "http";

    return async (ctx, next) => {
        const baseClient = resolveBaseClient();
        const correlationId = resolveCorrelationId(
            readIncomingHeader(ctx.headers, headerName),
            validateUuid,
        );
        ctx.set(headerName, correlationId);
        ctx.state.correlationId = correlationId;
        ctx.state[stateKey] = createScopedRequestClient(baseClient, correlationId, headerName);
        await next();
    };
}
