import type { HttpClient } from "../client/index.js";
import {
    extractHttpClientOptions,
    getHttpClient,
    resolveAdapterHttpClient,
} from "../client/default.js";
import type { HttpClientOptions } from "../types/index.js";

export interface FastifyLikeRequest {
    readonly headers: Readonly<Record<string, string | string[] | undefined>>;
    http?: HttpClient;
    correlationId?: string;
}

export interface FastifyLikeReply {
    header(name: string, value: string): unknown;
}

export interface FastifyLikeInstance {
    decorate?(name: string, value: unknown): unknown;
    decorateRequest?(name: string, value: unknown): unknown;
    addHook(
        name: "onRequest",
        hook: (request: FastifyLikeRequest, reply: FastifyLikeReply) => Promise<void> | void,
    ): unknown;
}

export interface FastifyHttpAdapterOptions extends HttpClientOptions {
    readonly client?: HttpClient;
    readonly correlationHeader?: string;
}

/**
 * Registers `@co-company/http` on a Fastify instance, decorating `fastify.http`
 * and attaching a correlation-scoped `request.http` on every incoming request.
 */
export function registerFastifyHttp(
    fastify: FastifyLikeInstance,
    options: FastifyHttpAdapterOptions = {},
): HttpClient {
    const { hasOverrides } = extractHttpClientOptions(options);
    const fixedBaseClient =
        options.client || hasOverrides ? resolveAdapterHttpClient(options) : null;
    const initialClient = fixedBaseClient ?? getHttpClient();
    const headerName = (options.correlationHeader ?? "x-correlation-id").toLowerCase();

    fastify.decorate?.("http", initialClient);
    fastify.decorateRequest?.("http", null);

    fastify.addHook("onRequest", async (request, reply) => {
        const baseClient = fixedBaseClient ?? getHttpClient();
        const raw = request.headers[headerName];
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
        request.correlationId = correlationId;
        reply.header("X-Correlation-Id", correlationId);
        request.http = baseClient.extend({
            generateCorrelationId: () => correlationId,
            circuitBreaker: baseClient.getCircuitBreaker() ?? undefined,
        });
    });

    return initialClient;
}
