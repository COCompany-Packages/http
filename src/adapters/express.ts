import type { HttpClient } from "../client/index.js";
import {
    extractHttpClientOptions,
    getHttpClient,
    resolveAdapterHttpClient,
} from "../client/default.js";
import type { HttpClientOptions } from "../types/index.js";

export interface ExpressLikeRequest {
    readonly headers: Readonly<Record<string, string | string[] | undefined>>;
    http?: HttpClient;
    correlationId?: string;
}

export interface ExpressLikeResponse {
    setHeader?(name: string, value: string): unknown;
}

export type ExpressNextFn = (err?: unknown) => void;

export interface ExpressHttpAdapterOptions extends HttpClientOptions {
    /** Existing `HttpClient` instance to derive per-request clients from. */
    readonly client?: HttpClient;
    /** Incoming/outgoing correlation ID header name (default: `"x-correlation-id"`). */
    readonly correlationHeader?: string;
}

function readHeader(
    headers: Readonly<Record<string, string | string[] | undefined>>,
    name: string,
): string | undefined {
    const raw = headers[name.toLowerCase()];
    if (typeof raw === "string" && raw.trim()) return raw.trim();
    if (Array.isArray(raw) && typeof raw[0] === "string" && raw[0].trim()) return raw[0].trim();
    return undefined;
}

/**
 * Express middleware that propagates `X-Correlation-Id` and attaches a request-scoped
 * `req.http` (`HttpClient`) instance sharing circuit breakers and configuration.
 */
export function createExpressHttpMiddleware(
    options: ExpressHttpAdapterOptions = {},
): (req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void {
    const { hasOverrides } = extractHttpClientOptions(options);
    const fixedBaseClient =
        options.client || hasOverrides ? resolveAdapterHttpClient(options) : null;
    const headerName = (options.correlationHeader ?? "x-correlation-id").toLowerCase();

    return (req, res, next) => {
        const baseClient = fixedBaseClient ?? getHttpClient();
        const correlationId =
            readHeader(req.headers, headerName) ??
            (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `req-${Temporal.Now.instant().epochNanoseconds.toString(36)}`);
        req.correlationId = correlationId;
        res.setHeader?.("X-Correlation-Id", correlationId);
        req.http = baseClient.extend({
            generateCorrelationId: () => correlationId,
            circuitBreaker: baseClient.getCircuitBreaker() ?? undefined,
        });
        next();
    };
}
