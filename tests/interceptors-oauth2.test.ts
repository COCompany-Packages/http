import assert from "node:assert/strict";
import { describe, it } from "vitest";
import {
    createApiKeyInterceptor,
    createBearerAuthInterceptor,
    createHttpClient,
    createLoggingInterceptor,
    createOAuth2ClientCredentialsInterceptor,
    OAuth2ClientCredentialsProvider,
} from "../dist/esm/index.js";

describe("@co-company/http — Interceptors & OAuth2 client_credentials", () => {
    it("caches OAuth2 tokens with single-flight deduplication and refreshes once on 401", async () => {
        let tokenFetches = 0;
        let currentToken = "tok-v1";
        let apiCalls = 0;

        const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
            const url = String(input);
            const headers = new Headers(init?.headers);
            if (url === "https://auth.example.test/oauth/token") {
                tokenFetches += 1;
                await new Promise((r) => setTimeout(r, 15));
                currentToken = `tok-v${tokenFetches}`;
                return new Response(
                    JSON.stringify({
                        access_token: currentToken,
                        token_type: "Bearer",
                        expires_in: 900,
                        scope: "accounts:read",
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } },
                );
            }

            apiCalls += 1;
            const auth = headers.get("authorization");
            if (url.endsWith("/rotate") && auth === "Bearer tok-v1") {
                return new Response(JSON.stringify({ error: "expired" }), { status: 401 });
            }
            return new Response(JSON.stringify({ auth, ok: true }), { status: 200 });
        }) as unknown as typeof fetch;

        const provider = new OAuth2ClientCredentialsProvider({
            tokenUrl: "https://auth.example.test/oauth/token",
            clientId: "svc-client",
            clientSecret: "svc-secret",
            scope: ["accounts:read"],
            fetchImpl: mockFetch,
        });

        const client = createHttpClient({
            baseUrl: "https://api.example.test",
            retry: false,
            fetchImpl: mockFetch,
            interceptors: [createOAuth2ClientCredentialsInterceptor(provider)],
        });

        // 5 concurrent requests share ONE single-flight OAuth2 token exchange
        const results = await Promise.all([
            client.get<{ auth: string }>("/items"),
            client.get<{ auth: string }>("/items"),
            client.get<{ auth: string }>("/items"),
            client.get<{ auth: string }>("/items"),
            client.get<{ auth: string }>("/items"),
        ]);
        assert.equal(tokenFetches, 1);
        assert.ok(results.every((r) => r.auth === "Bearer tok-v1"));

        // 401 triggers cache invalidation, fresh token fetch (tok-v2), and automatic single retry
        const rotated = await client.get<{ auth: string; ok: boolean }>("/rotate");
        assert.equal(tokenFetches, 2);
        assert.equal(rotated.auth, "Bearer tok-v2");
        assert.equal(rotated.ok, true);
        assert.equal(apiCalls, 7);
    });

    it("supports bearer, API key, and redacted logging interceptors", async () => {
        const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
        const logger = {
            debug: (message: string, meta?: Record<string, unknown>) =>
                logs.push({ level: "debug", message, meta }),
            info: (message: string, meta?: Record<string, unknown>) =>
                logs.push({ level: "info", message, meta }),
            warn: (message: string, meta?: Record<string, unknown>) =>
                logs.push({ level: "warn", message, meta }),
        };

        let receivedHeaders: Headers | null = null;
        const client = createHttpClient({
            baseUrl: "https://api.example.test",
            retry: false,
            interceptors: [
                createBearerAuthInterceptor(() => "secret-jwt"),
                createApiKeyInterceptor("secret-api-key"),
                createLoggingInterceptor(logger, { logHeaders: true }),
            ],
            fetchImpl: (async (_input: string | URL | Request, init?: RequestInit) => {
                receivedHeaders = new Headers(init?.headers);
                return new Response(JSON.stringify({ pong: true }), { status: 200 });
            }) as unknown as typeof fetch,
        });

        const data = await client.get<{ pong: boolean }>("/ping");
        assert.deepEqual(data, { pong: true });
        assert.equal(receivedHeaders!.get("authorization"), "Bearer secret-jwt");
        assert.equal(receivedHeaders!.get("x-api-key"), "secret-api-key");

        const debugLog = logs.find((l) => l.level === "debug");
        assert.ok(debugLog?.meta?.headers);
        const loggedHeaders = debugLog!.meta!.headers as Record<string, string>;
        assert.equal(loggedHeaders.Authorization, "[REDACTED]");
        assert.equal(loggedHeaders["X-API-Key"], "[REDACTED]");
    });
});
