import type { HttpClient } from "../client/index.js";
import { isHttpClientConfigured } from "../client/default.js";
import type { HttpClientOptions } from "../types/index.js";
import {
    createExpressHttpMiddleware,
    type ExpressHttpAdapterOptions,
} from "./express.js";
import { createLazyClientResolver, createLazyHttpClientProxy } from "./shared.js";

/**
 * NestJS DI injection token for `@co-company/http`.
 */
export const CO_HTTP_CLIENT_TOKEN = Symbol.for("@co-company/http/client");

export interface NestValueProvider<T> {
    readonly provide: symbol;
    readonly useValue: T;
}

export interface NestDynamicModuleLike {
    readonly module: unknown;
    readonly global?: boolean;
    readonly providers: readonly NestValueProvider<HttpClient>[];
    readonly exports: readonly symbol[];
}

export interface NestHttpModuleOptions extends HttpClientOptions {
    /** Reuse an existing `HttpClient` instance instead of creating a new one. */
    readonly client?: HttpClient;
    /** Register module globally in NestJS (default: true). */
    readonly isGlobal?: boolean;
}

function resolveNestClient(options: NestHttpModuleOptions): HttpClient {
    const resolveClient = createLazyClientResolver(options);
    if (options.client || isHttpClientConfigured()) {
        return resolveClient();
    }
    return createLazyHttpClientProxy(resolveClient);
}

/**
 * Dynamic NestJS module helper compatible with `@nestjs/common` (`>=10 <12`)
 * without requiring `@nestjs/common` as a runtime dependency.
 */
export class CoHttpNestModule {
    static forRoot(options: NestHttpModuleOptions = {}): NestDynamicModuleLike {
        const client = resolveNestClient(options);
        return {
            module: CoHttpNestModule,
            global: options.isGlobal ?? true,
            providers: [{ provide: CO_HTTP_CLIENT_TOKEN, useValue: client }],
            exports: [CO_HTTP_CLIENT_TOKEN],
        };
    }
}

/**
 * Creates a standalone NestJS value provider for `CO_HTTP_CLIENT_TOKEN`.
 */
export function createNestHttpProvider(
    options: NestHttpModuleOptions = {},
): NestValueProvider<HttpClient> {
    return {
        provide: CO_HTTP_CLIENT_TOKEN,
        useValue: resolveNestClient(options),
    };
}

/**
 * Creates a NestJS HTTP middleware (Express-compatible) attaching correlation-scoped `req.http`.
 */
export function createNestHttpMiddleware(options: ExpressHttpAdapterOptions = {}) {
    return createExpressHttpMiddleware(options);
}
