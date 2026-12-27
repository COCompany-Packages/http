/**
 * `@co-company/http/angular` — Angular >= 22 (<24) DI adapter & provider factory
 * (zero `node:*` imports, browser & SSR compatible).
 */
import type { HttpClient } from "../client/index.js";
import { isHttpClientConfigured } from "../client/default.js";
import type { HttpClientOptions } from "../types/index.js";
import { createLazyClientResolver, createLazyHttpClientProxy } from "./shared.js";

/**
 * Injection token key for registering `@co-company/http` in Angular DI (`>=22.0.0 <24.0.0`).
 */
export const CO_HTTP_CLIENT_TOKEN = Symbol.for("@co-company/http/angular");

export interface AngularValueProvider<T> {
    readonly provide: symbol;
    readonly useValue: T;
}

export interface AngularHttpProviderOptions extends HttpClientOptions {
    /** Reuse an existing pre-configured `HttpClient` instance. */
    readonly client?: HttpClient;
}

/**
 * Creates a browser/SSR-compatible `HttpClient` for Angular >= 22 applications.
 * Lazily resolves against the global client when called before `configureHttpClient()`.
 */
export function createAngularHttpClient(options: AngularHttpProviderOptions = {}): HttpClient {
    const resolveClient = createLazyClientResolver(options);
    if (options.client || isHttpClientConfigured()) {
        return resolveClient();
    }
    return createLazyHttpClientProxy(resolveClient);
}

/**
 * Returns Angular DI provider definitions registering `HttpClient` under `CO_HTTP_CLIENT_TOKEN`.
 * Compatible with `bootstrapApplication(App, { providers: [provideCoHttpClient(...)] })`
 * and `Injector.create({ providers: [provideCoHttpClient(...)] })`.
 */
export function provideCoHttpClient(
    options: AngularHttpProviderOptions = {},
): readonly [AngularValueProvider<HttpClient>] {
    return [{ provide: CO_HTTP_CLIENT_TOKEN, useValue: createAngularHttpClient(options) }] as const;
}
