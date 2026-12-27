import type { HttpClient } from "../client/index.js";
import type { HttpClientOptions } from "../types/index.js";
import {
    createLazyClientResolver,
    createLazyHttpClientProxy,
    createScopedRequestClient,
    readIncomingHeader,
    resolveCorrelationHeaderName,
    resolveCorrelationId,
    type AdapterCorrelationOptions,
} from "./shared.js";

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

export interface FastifyHttpAdapterOptions
    extends HttpClientOptions,
        AdapterCorrelationOptions {
    readonly client?: HttpClient;
}

/**
 * Registers `@co-company/http` on a Fastify instance, decorating `fastify.http`
 * and attaching a correlation-scoped `request.http` on every incoming request.
 */
export function registerFastifyHttp(
    fastify: FastifyLikeInstance,
    options: FastifyHttpAdapterOptions = {},
): HttpClient {
    const resolveBaseClient = createLazyClientResolver(options);
    const decoratedClient = options.client ?? createLazyHttpClientProxy(resolveBaseClient);
    const headerName = resolveCorrelationHeaderName(options.correlationHeader);
    const validateUuid = options.validateUuid ?? false;

    fastify.decorate?.("http", decoratedClient);
    fastify.decorateRequest?.("http", null);

    fastify.addHook("onRequest", async (request, reply) => {
        const baseClient = resolveBaseClient();
        const correlationId = resolveCorrelationId(
            readIncomingHeader(request.headers, headerName),
            validateUuid,
        );
        request.correlationId = correlationId;
        reply.header(headerName, correlationId);
        request.http = createScopedRequestClient(baseClient, correlationId, headerName);
    });

    return decoratedClient;
}
