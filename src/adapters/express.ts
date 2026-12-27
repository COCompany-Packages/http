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

export interface ExpressLikeRequest {
    readonly headers: Readonly<Record<string, string | string[] | undefined>>;
    http?: HttpClient;
    correlationId?: string;
}

export interface ExpressLikeResponse {
    setHeader?(name: string, value: string): unknown;
}

export type ExpressNextFn = (err?: unknown) => void;

export interface ExpressHttpAdapterOptions
    extends HttpClientOptions,
        AdapterCorrelationOptions {
    /** Existing `HttpClient` instance to derive per-request clients from. */
    readonly client?: HttpClient;
}

/**
 * Express middleware that propagates the configured correlation header (default `X-Correlation-Id`)
 * and attaches a request-scoped `req.http` (`HttpClient`) instance sharing circuit breakers and configuration.
 */
export function createExpressHttpMiddleware(
    options: ExpressHttpAdapterOptions = {},
): (req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void {
    const resolveBaseClient = createLazyClientResolver(options);
    const headerName = resolveCorrelationHeaderName(options.correlationHeader);
    const validateUuid = options.validateUuid ?? false;

    return (req, res, next) => {
        const baseClient = resolveBaseClient();
        const correlationId = resolveCorrelationId(
            readIncomingHeader(req.headers, headerName),
            validateUuid,
        );
        req.correlationId = correlationId;
        res.setHeader?.(headerName, correlationId);
        req.http = createScopedRequestClient(baseClient, correlationId, headerName);
        next();
    };
}
