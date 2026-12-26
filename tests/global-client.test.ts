import { afterEach, describe, expect, it, vi } from "vitest";
import {
    configureHttpClient,
    createHttpClient,
    createRequestInterceptor,
    getHttpClient,
    http,
    isHttpClientConfigured,
    resetHttpClient,
} from "../src/index.js";
import { createAngularHttpClient, provideCoHttpClient } from "../src/adapters/angular.js";
import { createExpressHttpMiddleware, type ExpressLikeRequest } from "../src/adapters/express.js";
import { createHonoHttpMiddleware } from "../src/adapters/hono.js";
import { createKoaHttpMiddleware } from "../src/adapters/koa.js";
import { CoHttpNestModule, createNestHttpProvider } from "../src/adapters/nestjs.js";

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
    });
}

afterEach(() => {
    resetHttpClient();
});

describe("@co-company/http — Global HttpClient Singleton & Adapters", () => {
    it("allows importing `http` before `configureHttpClient()` and applies global config + interceptors", async () => {
        expect(isHttpClientConfigured()).toBe(false);

        const fetchSpy = vi.fn<typeof fetch>(async (input, init) => {
            const headers = new Headers(init?.headers);
            return jsonResponse({
                url: String(input),
                tenant: headers.get("x-tenant-id"),
                custom: headers.get("x-global-interceptor"),
            });
        });

        configureHttpClient({
            baseUrl: "https://api.cocompany.internal",
            defaultHeaders: { "X-Tenant-Id": "co-core" },
            interceptors: [
                createRequestInterceptor(
                    (ctx) => {
                        ctx.headers["X-Global-Interceptor"] = "active";
                    },
                    { name: "global-header" },
                ),
            ],
            fetchImpl: fetchSpy,
        });

        expect(isHttpClientConfigured()).toBe(true);

        const data = await http.get<{ url: string; tenant: string; custom: string }>("/v1/users");
        expect(data).toEqual({
            url: "https://api.cocompany.internal/v1/users",
            tenant: "co-core",
            custom: "active",
        });

        // Dynamic interceptor registration through `http` facade
        const eject = http.useRequest((ctx) => {
            ctx.headers["X-Dynamic"] = "yes";
        });
        expect(http.getInterceptors().length).toBe(2);
        eject();
        expect(http.getInterceptors().length).toBe(1);
    });

    it("keeps `createHttpClient()` isolated from global config while `http.extend()` inherits it", async () => {
        const globalFetch = vi.fn<typeof fetch>(async (input, init) => {
            const headers = new Headers(init?.headers);
            return jsonResponse({ url: String(input), auth: headers.get("x-app") });
        });
        const localFetch = vi.fn<typeof fetch>(async (input, init) => {
            const headers = new Headers(init?.headers);
            return jsonResponse({ url: String(input), auth: headers.get("x-app") });
        });

        configureHttpClient({
            baseUrl: "https://global.example.com",
            defaultHeaders: { "X-App": "global-app" },
            fetchImpl: globalFetch,
        });

        // Independent instance does NOT inherit global config
        const isolated = createHttpClient({
            baseUrl: "https://isolated.example.com",
            fetchImpl: localFetch,
        });
        const isolatedRes = await isolated.get<{ url: string; auth: string | null }>("/ping");
        expect(isolatedRes).toEqual({
            url: "https://isolated.example.com/ping",
            auth: null,
        });

        // Extended instance DOES inherit global config & headers
        const extended = http.extend({ defaultHeaders: { "X-Extra": "1" } });
        const extRes = await extended.get<{ url: string; auth: string | null }>("/ping");
        expect(extRes).toEqual({
            url: "https://global.example.com/ping",
            auth: "global-app",
        });
    });

    it("framework adapters automatically reuse the global configured HttpClient when no explicit client is provided", async () => {
        const fetchSpy = vi.fn<typeof fetch>(async (input, init) => {
            const headers = new Headers(init?.headers);
            return jsonResponse({
                url: String(input),
                service: headers.get("x-service"),
                cid: headers.get("x-correlation-id"),
            });
        });

        // Register Express middleware BEFORE configuring global client to verify dynamic resolution
        const expressMw = createExpressHttpMiddleware();

        configureHttpClient({
            baseUrl: "https://hub.cocompany.com",
            defaultHeaders: { "X-Service": "hub" },
            fetchImpl: fetchSpy,
        });

        // Express
        const req: ExpressLikeRequest = { headers: { "x-correlation-id": "cid-express" } };
        expressMw(req, { setHeader: vi.fn() }, vi.fn());
        const expRes = await req.http!.get<{ url: string; service: string; cid: string }>("/status");
        expect(expRes).toEqual({
            url: "https://hub.cocompany.com/status",
            service: "hub",
            cid: "cid-express",
        });

        // Hono
        const honoMw = createHonoHttpMiddleware();
        const honoState = new Map<string, unknown>();
        await honoMw(
            {
                req: { header: () => "cid-hono" },
                header: vi.fn(),
                set: (k, v) => honoState.set(k, v),
            },
            async () => undefined,
        );
        const honoClient = honoState.get("http") as ReturnType<typeof getHttpClient>;
        const honoRes = await honoClient.get<{ url: string; service: string; cid: string }>("/hono");
        expect(honoRes.service).toBe("hub");
        expect(honoRes.cid).toBe("cid-hono");

        // Koa
        const koaMw = createKoaHttpMiddleware();
        const koaState: Record<string, unknown> = {};
        await koaMw(
            { headers: { "x-correlation-id": "cid-koa" }, state: koaState, set: vi.fn() },
            async () => undefined,
        );
        const koaClient = koaState.http as ReturnType<typeof getHttpClient>;
        expect((await koaClient.get<{ service: string }>("/koa")).service).toBe("hub");

        // NestJS & Angular
        expect(CoHttpNestModule.forRoot().providers[0]?.useValue).toBe(getHttpClient());
        expect(createNestHttpProvider().useValue).toBe(getHttpClient());
        expect(createAngularHttpClient()).toBe(getHttpClient());
        expect(provideCoHttpClient()[0].useValue).toBe(getHttpClient());
    });
});
