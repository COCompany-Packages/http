import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { createHttpClient, isHttpAbortError, isHttpError } from "../dist/esm/index.js";

describe("@co-company/http — HttpClient core methods, query serialization, parsing & extend", () => {
    it("serializes query params (including arrays), sends JSON bodies, propagates X-Correlation-Id, and parses responses", async () => {
        const captured: Array<{ url: string; method: string; headers: Headers; body: string | null }> = [];

        const client = createHttpClient({
            baseUrl: "https://api.example.test/v1/",
            defaultHeaders: { "X-App": "demo" },
            generateCorrelationId: () => "corr-fixed-1",
            fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
                captured.push({
                    url: String(input),
                    method: init?.method ?? "GET",
                    headers: new Headers(init?.headers),
                    body: typeof init?.body === "string" ? init.body : null,
                });
                return new Response(JSON.stringify({ id: "u_1", active: true }), {
                    status: 200,
                    headers: { "Content-Type": "application/json" },
                });
            }) as unknown as typeof fetch,
        });

        const getRes = await client.requestWithMeta<{ id: string; active: boolean }>({
            method: "GET",
            path: "/users",
            query: { tag: ["alpha", "beta"], active: true, skipped: undefined, empty: null },
            parse: (raw) => {
                const obj = raw as { id: string; active: boolean };
                assert.equal(typeof obj.id, "string");
                return obj;
            },
        });

        assert.equal(getRes.status, 200);
        assert.equal(getRes.correlationId, "corr-fixed-1");
        assert.equal(getRes.attempts, 1);
        assert.deepEqual(getRes.data, { id: "u_1", active: true });
        assert.equal(
            captured[0]!.url,
            "https://api.example.test/v1/users?tag=alpha&tag=beta&active=true",
        );
        assert.equal(captured[0]!.headers.get("x-correlation-id"), "corr-fixed-1");
        assert.equal(captured[0]!.headers.get("x-app"), "demo");

        const child = client.extend({
            defaultHeaders: { "X-Child": "yes" },
        });
        await child.post("/users", { name: "Ada" }, { idempotencyKey: "idem-1" });
        assert.equal(captured[1]!.method, "POST");
        assert.equal(captured[1]!.headers.get("x-child"), "yes");
        assert.equal(captured[1]!.headers.get("idempotency-key"), "idem-1");
        assert.equal(captured[1]!.headers.get("content-type"), "application/json");
        assert.equal(captured[1]!.body, JSON.stringify({ name: "Ada" }));
    });

    it("handles 204 No Content, text/raw response types, and external AbortSignal", async () => {
        const client = createHttpClient({
            baseUrl: "https://api.example.test",
            retry: false,
            fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
                const url = String(input);
                if (url.endsWith("/empty")) {
                    return new Response(null, { status: 204 });
                }
                if (url.endsWith("/plain")) {
                    return new Response("hello-world", { status: 200 });
                }
                if (init?.signal?.aborted) {
                    throw new DOMException("Aborted", "AbortError");
                }
                return new Response(JSON.stringify({ error: "bad" }), { status: 400 });
            }) as unknown as typeof fetch,
        });

        const empty = await client.delete("/empty");
        assert.equal(empty, undefined);

        const text = await client.get<string>("/plain", { responseType: "text" });
        assert.equal(text, "hello-world");

        const controller = new AbortController();
        controller.abort();
        await assert.rejects(
            () => client.get("/abort", { signal: controller.signal }),
            (err) => isHttpAbortError(err),
        );

        await assert.rejects(
            () => client.get("/bad"),
            (err) => isHttpError(err) && err.status === 400 && (err.responseBody as { error: string }).error === "bad",
        );
    });
});
