/**
 * Shared internal helpers for framework adapters (Express, Fastify, Hono, Koa, NestJS, Angular).
 * Zero `node:*` imports; safe for browser & SSR environments.
 */
import {
    extractHttpClientOptions,
    getHttpClient,
    isHttpClientConfigured,
} from "../client/default.js";
import { createHttpClient, HttpClient } from "../client/index.js";
import { generateCorrelationId } from "../internal/guards.js";
import type { HttpClientOptions } from "../types/index.js";

const SAFE_CORRELATION_ID_RE = /^[A-Za-z0-9._:/-]{1,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AdapterCorrelationOptions {
    /** Incoming/outgoing correlation ID header name (default: `"X-Correlation-Id"`). */
    readonly correlationHeader?: string | undefined;
    /** When `true`, incoming correlation IDs must match UUID format or a new UUID is generated. */
    readonly validateUuid?: boolean | undefined;
}

export interface LazyAdapterClientOptions extends HttpClientOptions {
    readonly client?: HttpClient | undefined;
}

/**
 * Resolves the canonical response/outgoing correlation header name.
 */
export function resolveCorrelationHeaderName(correlationHeader?: string): string {
    const trimmed = correlationHeader?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : "X-Correlation-Id";
}

/**
 * Reads a header value case-insensitively from a Node/Express/Koa/Fastify header bag.
 */
export function readIncomingHeader(
    headers: Readonly<Record<string, string | string[] | undefined>>,
    name: string,
): string | undefined {
    const lower = name.toLowerCase();
    for (const [key, raw] of Object.entries(headers)) {
        if (key.toLowerCase() !== lower) {
            continue;
        }
        if (typeof raw === "string" && raw.trim()) {
            return raw.trim();
        }
        if (Array.isArray(raw) && typeof raw[0] === "string" && raw[0].trim()) {
            return raw[0].trim();
        }
    }
    return undefined;
}

/**
 * Validates an incoming correlation ID against a safe allowlist (and optional UUID format),
 * returning a fresh generated ID when missing or unsafe.
 */
export function resolveCorrelationId(
    raw: string | undefined,
    validateUuid = false,
): string {
    if (raw) {
        const trimmed = raw.trim();
        if (
            trimmed &&
            SAFE_CORRELATION_ID_RE.test(trimmed) &&
            (!validateUuid || UUID_RE.test(trimmed))
        ) {
            return trimmed;
        }
    }
    return generateCorrelationId();
}

/**
 * Returns a lazy resolver function that avoids freezing an unconfigured `HttpClient`
 * if `configureHttpClient()` has not yet been called when the adapter is registered.
 */
export function createLazyClientResolver(
    options: LazyAdapterClientOptions = {},
): () => HttpClient {
    if (options.client) {
        const explicit = options.client;
        return () => explicit;
    }

    const { overrides, hasOverrides } = extractHttpClientOptions(options);
    if (!hasOverrides) {
        return () => getHttpClient();
    }

    let cachedBase: HttpClient | null = null;
    let cachedClient: HttpClient | null = null;

    return () => {
        if (isHttpClientConfigured()) {
            const currentGlobal = getHttpClient();
            if (cachedBase !== currentGlobal || cachedClient === null) {
                cachedBase = currentGlobal;
                cachedClient = currentGlobal.extend(overrides);
            }
            return cachedClient;
        }

        if (cachedBase !== null || cachedClient === null) {
            cachedBase = null;
            cachedClient = createHttpClient(overrides);
        }
        return cachedClient;
    };
}

/**
 * Creates a request-scoped `HttpClient` preserving the parent circuit breaker and
 * propagating the configured correlation header name and ID.
 */
export function createScopedRequestClient(
    baseClient: HttpClient,
    correlationId: string,
    correlationHeader: string,
): HttpClient {
    return baseClient.extend({
        generateCorrelationId: () => correlationId,
        correlationIdHeader: correlationHeader,
    });
}

/**
 * Creates a dynamic `HttpClient` proxy that delegates every property/method access
 * to the current result of `resolveClient()`.
 */
export function createLazyHttpClientProxy(resolveClient: () => HttpClient): HttpClient {
    const target = Object.create(HttpClient.prototype) as HttpClient;
    return new Proxy(target, {
        get(_target, prop) {
            const current = resolveClient();
            const value = Reflect.get(current, prop, current) as unknown;
            return typeof value === "function"
                ? (value as (...args: unknown[]) => unknown).bind(current)
                : value;
        },
    });
}
