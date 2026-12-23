import assert from "node:assert/strict";
import { describe, it } from "vitest";
import {
    composeInterceptors,
    createErrorInterceptor,
    createHttpClient,
    createInterceptor,
    createRequestInterceptor,
    createResponseInterceptor,
    HttpError,
} from "../src/index.js";

describe("@co-company/http — Custom User Interceptors", () => {
    it("supports createInterceptor, dynamic client.use() + eject, and match filters", async () => {
        const seenHeaders: Record<string, string>[] = [];
        const fetchImpl: typeof fetch = async (_url, init) => {
            seenHeaders.push({ ...((init?.headers ?? {}) as Record<string, string>) });
            return new Response(JSON.stringify({ ok: true }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            });
        };

        const client = createHttpClient({
            baseUrl: "https://api.example.com",
            fetchImpl,
            retry: false,
        });

        const tenantInterceptor = createInterceptor({
            name: "tenant-header",
            match: { methods: ["POST"], url: "/orders" },
            onRequest(ctx) {
                ctx.headers["X-Tenant-Id"] = "co-main";
            },
        });

        const eject = client.use(tenantInterceptor);
        assert.equal(client.getInterceptors().length, 1);

        // Should NOT match GET /health
        await client.get("/health");
        assert.equal(seenHeaders[0]?.["X-Tenant-Id"], undefined);

        // Should match POST /orders
        await client.post("/orders", { total: 100 });
        assert.equal(seenHeaders[1]?.["X-Tenant-Id"], "co-main");

        // Eject dynamically
        eject();
        assert.equal(client.getInterceptors().length, 0);
        await client.post("/orders", { total: 200 });
        assert.equal(seenHeaders[2]?.["X-Tenant-Id"], undefined);
    });

    it("allows response transformation via useResponse and error recovery/replacement via useError", async () => {
        let mode: "ok" | "fallback" | "replace" = "ok";
        const fetchImpl: typeof fetch = async () => {
            if (mode === "ok") {
                return new Response(JSON.stringify({ envelope: { id: 42 } }), {
                    status: 200,
                    headers: { "Content-Type": "application/json" },
                });
            }
            return new Response(JSON.stringify({ message: "upstream down" }), {
                status: 503,
                headers: { "Content-Type": "application/json" },
            });
        };

        const client = createHttpClient({
            baseUrl: "https://api.example.com",
            fetchImpl,
            retry: false,
        });

        // Unwrap `{ envelope: T }` transparently
        client.useResponse((res) => {
            const payload = res.data as { envelope?: unknown };
            if (payload && typeof payload === "object" && "envelope" in payload) {
                return { ...res, data: payload.envelope } as typeof res;
            }
            return undefined;
        });

        // Recover with cached fallback on /catalog, or replace error on /billing
        client.useError(
            (error, ctx) => {
                if (error instanceof HttpError && error.status === 503) {
                    return {
                        fallbackResponse: {
                            status: 200,
                            statusText: "OK (Cached)",
                            ok: true,
                            url: ctx.url,
                            headers: new Headers({ "X-From-Cache": "true" }),
                            data: { cached: true },
                            correlationId: ctx.correlationId,
                            durationMs: 0,
                            attempts: ctx.attempt + 1,
                        },
                    };
                }
                return undefined;
            },
            { name: "catalog-fallback", match: "/catalog" },
        );

        client.useError(
            (error) => {
                if (error instanceof HttpError) {
                    return { replaceError: new Error(`Billing unavailable (${error.status})`) };
                }
                return undefined;
            },
            { name: "billing-error-mapper", match: "/billing" },
        );

        const unwrapped = await client.get<{ id: number }>("/items");
        assert.deepEqual(unwrapped, { id: 42 });

        mode = "fallback";
        const cached = await client.get<{ cached: boolean }>("/catalog");
        assert.deepEqual(cached, { cached: true });

        mode = "replace";
        await assert.rejects(
            () => client.get("/billing"),
            /Billing unavailable \(503\)/,
        );

        assert.equal(client.removeInterceptor("billing-error-mapper"), true);
        assert.equal(client.removeInterceptor("non-existent"), false);
    });

    it("composes multiple custom interceptors into one reusable unit and preserves them on extend()", async () => {
        const order: string[] = [];
        const fetchImpl: typeof fetch = async (_url, init) => {
            const headers = (init?.headers ?? {}) as Record<string, string>;
            return new Response(JSON.stringify({ trace: headers["X-Trace"], step: headers["X-Step"] }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            });
        };

        const composed = composeInterceptors("audit-bundle", [
            createRequestInterceptor((ctx) => {
                order.push("req-1");
                ctx.headers["X-Trace"] = "t-1";
            }),
            createRequestInterceptor((ctx) => {
                order.push("req-2");
                ctx.headers["X-Step"] = "s-2";
            }),
            createResponseInterceptor((res) => {
                order.push(`res-${res.status}`);
            }),
            createErrorInterceptor(() => {
                order.push("err");
            }),
        ]);

        const base = createHttpClient({ baseUrl: "https://api.example.com", fetchImpl, retry: false });
        base.use(composed);

        const child = base.extend({ defaultHeaders: { "X-Child": "yes" } });
        const data = await child.get<{ trace: string; step: string }>("/ping");

        assert.deepEqual(data, { trace: "t-1", step: "s-2" });
        assert.deepEqual(order, ["req-1", "req-2", "res-200"]);
    });
});
