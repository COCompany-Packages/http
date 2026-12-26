import type { HttpClient } from "../client/index.js";
import {
    extractHttpClientOptions,
    getHttpClient,
    resolveAdapterHttpClient,
} from "../client/default.js";
import type { HttpClientOptions } from "../types/index.js";

export interface KoaLikeContext {
    readonly headers: Readonly<Record<string, string | string[] | undefined>>;
    readonly state: Record<string, unknown>;
    set(field: string, value: string): void;
}

export type KoaNextFn = () => Promise<unknown>;

export interface KoaHttpAdapterOptions extends HttpClientOptions {
    readonly client?: HttpClient;
    readonly correlationHeader?: string;
    /** Key on `ctx.state` storing the scoped `HttpClient` (default: `"http"`). */
    readonly stateKey?: string;
}

/**
 * Koa middleware that propagates `X-Correlation-Id` and attaches a correlation-scoped
 * `HttpClient` to `ctx.state.http`.
 */
export function createKoaHttpMiddleware(
    options: KoaHttpAdapterOptions = {},
): (ctx: KoaLikeContext, next: KoaNextFn) => Promise<void> {
    const { hasOverrides } = extractHttpClientOptions(options);
    const fixedBaseClient =
        options.client || hasOverrides ? resolveAdapterHttpClient(options) : null;
    const headerName = (options.correlationHeader ?? "x-correlation-id").toLowerCase();
    const stateKey = options.stateKey ?? "http";

    return async (ctx, next) => {
        const baseClient = fixedBaseClient ?? getHttpClient();
        const raw = ctx.headers[headerName];
        const incoming =
            typeof raw === "string" && raw.trim()
                ? raw.trim()
                : Array.isArray(raw) && typeof raw[0] === "string" && raw[0].trim()
                  ? raw[0].trim()
                  : undefined;
        const correlationId =
            incoming ??
            (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `req-${Temporal.Now.instant().epochNanoseconds.toString(36)}`);
        ctx.set("X-Correlation-Id", correlationId);
        ctx.state.correlationId = correlationId;
        ctx.state[stateKey] = baseClient.extend({
            generateCorrelationId: () => correlationId,
            circuitBreaker: baseClient.getCircuitBreaker() ?? undefined,
        });
        await next();
    };
}
