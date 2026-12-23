import assert from "node:assert/strict";
import { describe, it } from "vitest";
import {
    computeBackoffDelayMs,
    createHttpClient,
    isHttpError,
    isHttpNetworkError,
    isHttpTimeoutError,
    parseRetryAfterMs,
} from "../dist/esm/index.js";

describe("@co-company/http — Retries, Retry-After (Temporal), Backoff & Errors", () => {
    it("parses delta-seconds and IMF-fixdate Retry-After headers using TC39 Temporal", () => {
        const now = Temporal.Instant.from("2026-10-21T07:27:30Z");
        assert.equal(parseRetryAfterMs("15", now), 15_000);
        assert.equal(parseRetryAfterMs("Wed, 21 Oct 2026 07:28:00 GMT", now), 30_000);
        assert.equal(parseRetryAfterMs("Wed, 21 Oct 2026 07:27:00 GMT", now), 0);
        assert.equal(parseRetryAfterMs("invalid-header", now), null);

        assert.equal(
            computeBackoffDelayMs(0, { baseDelayMs: 100, maxDelayMs: 1000, jitter: false }),
            100,
        );
        assert.equal(
            computeBackoffDelayMs(2, { baseDelayMs: 100, maxDelayMs: 1000, jitter: false }),
            400,
        );
        assert.equal(
            computeBackoffDelayMs(10, { baseDelayMs: 100, maxDelayMs: 1000, jitter: false }),
            1000,
        );
    });

    it("retries GET on 503/429 and POST only when Idempotency-Key is supplied", async () => {
        let getCalls = 0;
        let postCallsWithoutKey = 0;
        let postCallsWithKey = 0;

        const client = createHttpClient({
            baseUrl: "https://api.example.test",
            retry: { maxRetries: 2, baseDelayMs: 5, maxDelayMs: 20, jitter: false },
            fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
                const url = String(input);
                if (url.endsWith("/flaky-get")) {
                    getCalls += 1;
                    if (getCalls < 3) {
                        return new Response("busy", { status: 503, headers: { "Retry-After": "0" } });
                    }
                    return new Response(JSON.stringify({ ok: true }), { status: 200 });
                }
                if (url.endsWith("/flaky-post")) {
                    const headers = new Headers(init?.headers);
                    if (headers.get("idempotency-key")) {
                        postCallsWithKey += 1;
                        if (postCallsWithKey < 2) {
                            return new Response("busy", { status: 503 });
                        }
                        return new Response(JSON.stringify({ created: true }), { status: 201 });
                    }
                    postCallsWithoutKey += 1;
                    return new Response("busy", { status: 503 });
                }
                return new Response("ok", { status: 200 });
            }) as unknown as typeof fetch,
        });

        const getRes = await client.requestWithMeta<{ ok: boolean }>({
            method: "GET",
            path: "/flaky-get",
        });
        assert.equal(getCalls, 3);
        assert.equal(getRes.attempts, 3);
        assert.deepEqual(getRes.data, { ok: true });

        // POST without Idempotency-Key MUST NOT retry automatically
        await assert.rejects(
            () => client.post("/flaky-post", { a: 1 }),
            (err) => isHttpError(err) && err.status === 503,
        );
        assert.equal(postCallsWithoutKey, 1);

        // POST with Idempotency-Key retries safely and succeeds
        const postRes = await client.post<{ created: boolean }>(
            "/flaky-post",
            { a: 1 },
            { idempotencyKey: "post-safe-1" },
        );
        assert.equal(postCallsWithKey, 2);
        assert.deepEqual(postRes, { created: true });
    });

    it("classifies transport network errors and timeouts into typed errors", async () => {
        const netClient = createHttpClient({
            baseUrl: "https://api.example.test",
            retry: false,
            fetchImpl: (async () => {
                throw new TypeError("ECONNREFUSED");
            }) as unknown as typeof fetch,
        });
        await assert.rejects(
            () => netClient.get("/down"),
            (err) => isHttpNetworkError(err) && err.code === "HTTP_NETWORK_ERROR",
        );

        const timeoutClient = createHttpClient({
            baseUrl: "https://api.example.test",
            timeoutMs: 25,
            retry: false,
            fetchImpl: (async (_input: string | URL | Request, init?: RequestInit) => {
                await new Promise((_resolve, reject) => {
                    init?.signal?.addEventListener("abort", () => {
                        reject(new DOMException("The operation timed out", "TimeoutError"));
                    });
                });
                return new Response("never");
            }) as unknown as typeof fetch,
        });
        await assert.rejects(
            () => timeoutClient.get("/slow"),
            (err) => isHttpTimeoutError(err) && err.timeoutMs === 25,
        );
    });
});
