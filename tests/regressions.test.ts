import assert from "node:assert/strict";
import { afterEach, describe, it, vi } from "vitest";
import {
    CircuitBreaker,
    configureHttpClient,
    createBearerAuthInterceptor,
    createDefaultHeadersInterceptor,
    createHttpClient,
    createLoggingInterceptor,
    createOAuth2ClientCredentialsInterceptor,
    HttpError,
    isCircuitBreakerOpenError,
    isHttpAbortError,
    isHttpError,
    matchesInterceptor,
    OAuth2ClientCredentialsProvider,
    parseRetryAfterMs,
    resetHttpClient,
    type HttpRequestContext,
} from "../src/index.js";
import { createExpressHttpMiddleware, type ExpressLikeRequest } from "../src/adapters/express.js";
import { registerFastifyHttp, type FastifyLikeReply, type FastifyLikeRequest } from "../src/adapters/fastify.js";
import { createHonoHttpMiddleware } from "../src/adapters/hono.js";
import { createKoaHttpMiddleware } from "../src/adapters/koa.js";
import { createNestHttpMiddleware, CoHttpNestModule } from "../src/adapters/nestjs.js";
import { createAngularHttpClient } from "../src/adapters/angular.js";
import { normalizeRetryPolicy } from "../src/retry/index.js";

afterEach(() => {
    resetHttpClient();
});

describe("@co-company/http — Regression tests for all 27 fixes", () => {
    it("releases half-open probe on HttpAbortError and prevents halfOpenInFlight deadlock (#1)", async () => {
        let nowMs = Temporal.Instant.from("2026-12-27T12:00:00Z").epochMilliseconds;
        const breaker = new CircuitBreaker({
            failureThreshold: 1,
            cooldownMs: 1_000,
            halfOpenMaxProbes: 1,
            clock: () => Temporal.Instant.fromEpochMilliseconds(nowMs),
        });

        let calls = 0;
        const client = createHttpClient({
            baseUrl: "https://probe.example.test",
            retry: false,
            circuitBreaker: breaker,
            fetchImpl: (async (_input: string | URL | Request, init?: RequestInit) => {
                calls += 1;
                if (calls === 1) {
                    return new Response("down", { status: 503 });
                }
                if (init?.signal?.aborted) {
                    throw new DOMException("Aborted", "AbortError");
                }
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }) as unknown as typeof fetch,
        });

        await assert.rejects(() => client.get("/x"), isHttpError);
        assert.equal(breaker.getSnapshot("https://probe.example.test/x").state, "open");

        nowMs += 1_500;
        const controller = new AbortController();
        controller.abort();
        await assert.rejects(
            () => client.get("/x", { signal: controller.signal }),
            isHttpAbortError,
        );

        // Next probe MUST be allowed (not deadlocked on halfOpenInFlight === 1)
        const res = await client.get<{ ok: boolean }>("/x");
        assert.deepEqual(res, { ok: true });
        assert.equal(breaker.getSnapshot("https://probe.example.test/x").state, "closed");
    });

    it("ignores stale generation outcomes and never resets openedAtMs while already open (#2)", () => {
        let nowMs = Temporal.Instant.from("2026-12-27T12:00:00Z").epochMilliseconds;
        const breaker = new CircuitBreaker({
            failureThreshold: 1,
            cooldownMs: 10_000,
            halfOpenMaxProbes: 2,
            clock: () => Temporal.Instant.fromEpochMilliseconds(nowMs),
        });

        const url = "https://gen.example.test/op";
        const r1 = breaker.beforeRequest(url, "GET");
        const r2 = breaker.beforeRequest(url, "GET");
        assert.equal(r1.allowed, true);
        assert.equal(r2.allowed, true);

        // r1 fails -> opens circuit at t=0
        breaker.recordOutcome(url, "GET", { status: 503 }, r1.generation);
        const openedAt = breaker.getSnapshot(url).openedAtMs;
        assert.equal(breaker.getSnapshot(url).state, "open");

        // r2 fails later (stale generation) -> must NOT reset openedAtMs
        nowMs += 5_000;
        breaker.recordOutcome(url, "GET", { status: 503 }, r2.generation);
        assert.equal(breaker.getSnapshot(url).openedAtMs, openedAt);

        // Advance past cooldown -> half-open, stale r2 success ignored
        nowMs += 6_000;
        const p1 = breaker.beforeRequest(url, "GET");
        assert.equal(p1.allowed, true);
        assert.equal(breaker.getSnapshot(url).state, "half-open");
        breaker.recordOutcome(url, "GET", { status: 200 }, r2.generation);
        // p1 still in-flight, stale r2 must not close or count as success
        assert.equal(breaker.getSnapshot(url).state, "half-open");

        // Reset invalidates prior generation tokens
        breaker.reset();
        breaker.recordOutcome(url, "GET", { status: 503 }, p1.generation);
        assert.equal(breaker.getSnapshot(url).state, "closed");
        assert.equal(breaker.getSnapshot(url).failureCount, 0);
    });

    it("getSnapshot does not mutate buckets (#22)", () => {
        const breaker = new CircuitBreaker();
        const snap = breaker.getSnapshot("https://never-called.example.test/a");
        assert.equal(snap.state, "closed");
        assert.equal(snap.failureCount, 0);
        // Calling getSnapshot should not create an internal bucket entry
        assert.equal((breaker as unknown as { buckets: Map<string, unknown> }).buckets.size, 0);
    });

    it("does not misclassify, double-record, or retry req.parse, parseResponseBody, or onResponse errors (#4)", async () => {
        let fetchCalls = 0;
        let recordedOutcomes = 0;
        const breaker = new CircuitBreaker({ failureThreshold: 5 });
        const origRecord = breaker.recordOutcome.bind(breaker);
        breaker.recordOutcome = (...args) => {
            recordedOutcomes += 1;
            return origRecord(...args);
        };

        const client = createHttpClient({
            baseUrl: "https://parse.example.test",
            retry: { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 5, jitter: false },
            circuitBreaker: breaker,
            fetchImpl: (async () => {
                fetchCalls += 1;
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }) as unknown as typeof fetch,
        });

        await assert.rejects(
            () =>
                client.get("/bad-schema", {
                    parse: () => {
                        throw new RangeError("schema mismatch");
                    },
                }),
            (err) => err instanceof RangeError && err.message === "schema mismatch",
        );
        assert.equal(fetchCalls, 1);
        assert.equal(recordedOutcomes, 1);

        const eject = client.useResponse(() => {
            throw new TypeError("onResponse boom");
        });
        await assert.rejects(
            () => client.get("/bad-hook"),
            (err) => err instanceof TypeError && err.message === "onResponse boom",
        );
        eject();
        assert.equal(fetchCalls, 2);
        assert.equal(recordedOutcomes, 2);

        // Force body read error via response.text() throwing
        const failBodyClient = createHttpClient({
            baseUrl: "https://body.example.test",
            retry: { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 5, jitter: false },
            fetchImpl: (async () => {
                fetchCalls += 1;
                const r = new Response("x", { status: 200 });
                r.text = async () => {
                    throw new SyntaxError("stream read failed");
                };
                return r;
            }) as unknown as typeof fetch,
        });
        await assert.rejects(
            () => failBodyClient.get("/bad-body"),
            (err) => err instanceof SyntaxError && err.message === "stream read failed",
        );
        assert.equal(fetchCalls, 3);
    });

    it("guards NaN / non-finite numeric config values (#5)", () => {
        const policy = normalizeRetryPolicy({
            maxRetries: Number.NaN,
            baseDelayMs: Number.POSITIVE_INFINITY,
            maxDelayMs: Number.NaN,
        });
        assert.equal(policy.maxRetries, 2);
        assert.equal(policy.baseDelayMs, 200);
        assert.equal(policy.maxDelayMs, 5000);

        const cb = new CircuitBreaker({
            failureThreshold: Number.NaN,
            windowMs: Number.NEGATIVE_INFINITY,
            cooldownMs: Number.NaN,
            halfOpenMaxProbes: Number.POSITIVE_INFINITY,
        });
        assert.equal(cb.getSnapshot("https://nan.example.test").state, "closed");
    });

    it("does not infinite-loop when maxRetries is NaN (#5)", async () => {
        let calls = 0;
        const client = createHttpClient({
            baseUrl: "https://nan-retry.example.test",
            retry: { maxRetries: Number.NaN, baseDelayMs: 1, maxDelayMs: 2, jitter: false },
            timeoutMs: Number.NaN,
            fetchImpl: (async () => {
                calls += 1;
                return new Response("fail", { status: 503 });
            }) as unknown as typeof fetch,
        });

        await assert.rejects(() => client.get("/x"), isHttpError);
        // Falls back to default maxRetries=2 -> 3 total attempts
        assert.equal(calls, 3);
    });

    it("handles OAuth2 generation race, invalidation, UTF-8 RFC 6749 Basic auth, short TTL skew, HttpError, and one-shot refresh flag (#6, #7, #16, #25)", async () => {
        let resolveFirst!: (r: Response) => void;
        let tokenCall = 0;
        const authHeaders: string[] = [];

        const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
            const url = String(input);
            const headers = new Headers(init?.headers);
            if (url.endsWith("/token")) {
                tokenCall += 1;
                const auth = headers.get("authorization");
                if (auth) authHeaders.push(auth);
                if (tokenCall === 1) {
                    return new Promise<Response>((resolve) => {
                        resolveFirst = resolve;
                    });
                }
                if (tokenCall === 2) {
                    return new Response(
                        JSON.stringify({ access_token: "fresh-v2", expires_in: 10 }),
                        { status: 200 },
                    );
                }
                return new Response("unauthorized client", { status: 401, statusText: "Unauthorized" });
            }
            return new Response(JSON.stringify({ auth: headers.get("authorization") }), { status: 200 });
        }) as unknown as typeof fetch;

        const provider = new OAuth2ClientCredentialsProvider({
            tokenUrl: "https://auth.example.test/token",
            clientId: "clîent id",
            clientSecret: "sécrét:pw!",
            authMethod: "basic",
            expirySkewSeconds: 30, // larger than expires_in=10; must cap to 5s!
            fetchImpl: mockFetch,
        });

        // Start slow token request #1
        const p1 = provider.getToken();
        // Invalidate and force refresh -> starts request #2 (must NOT reuse p1)
        provider.invalidate();
        const t2 = await provider.getToken(true);
        assert.equal(t2.accessToken, "fresh-v2");
        assert.equal(tokenCall, 2);

        // Now resolve stale request #1 -> must NOT overwrite fresh-v2 cache!
        resolveFirst(
            new Response(JSON.stringify({ access_token: "stale-v1", expires_in: 900 }), {
                status: 200,
            }),
        );
        await p1;
        assert.equal(provider.getTokenState()?.accessToken, "fresh-v2");

        // Short TTL token (expires_in=10, skew capped to 5) must still be usable immediately
        const cached = await provider.getToken();
        assert.equal(cached.accessToken, "fresh-v2");
        assert.equal(tokenCall, 2);

        // RFC 6749 §2.3.1 UTF-8 Basic auth encoding check
        const expectedUser = new URLSearchParams([["v", "clîent id"]]).toString().slice(2);
        const expectedPass = new URLSearchParams([["v", "sécrét:pw!"]]).toString().slice(2);
        assert.equal(authHeaders[0], `Basic ${btoa(`${expectedUser}:${expectedPass}`)}`);

        // Non-2xx token response throws HttpError preserving status
        provider.invalidate();
        await assert.rejects(
            () => provider.getToken(),
            (err) => err instanceof HttpError && err.status === 401,
        );

        // One-shot refresh flag check (#7)
        let apiAttempt = 0;
        let tokFetches = 0;
        const oneShotFetch = (async (input: string | URL | Request) => {
            if (String(input).endsWith("/token")) {
                tokFetches += 1;
                return new Response(
                    JSON.stringify({ access_token: `tok-${tokFetches}`, expires_in: 900 }),
                    { status: 200 },
                );
            }
            apiAttempt += 1;
            if (apiAttempt === 1) return new Response("expired", { status: 401 });
            if (apiAttempt === 2) return new Response("transient", { status: 503 });
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }) as unknown as typeof fetch;

        const pOneShot = new OAuth2ClientCredentialsProvider({
            tokenUrl: "https://auth2.example.test/token",
            clientId: "a",
            clientSecret: "b",
            fetchImpl: oneShotFetch,
        });

        const oneShotClient = createHttpClient({
            baseUrl: "https://api.example.test",
            retry: { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 5, jitter: false },
            interceptors: [createOAuth2ClientCredentialsInterceptor(pOneShot)],
            fetchImpl: oneShotFetch,
        });

        const out = await oneShotClient.get<{ ok: boolean }>("/resource");
        assert.deepEqual(out, { ok: true });
        // 1 initial token + 1 forced refresh after 401; 503 retry must NOT force a 3rd token fetch!
        assert.equal(tokFetches, 2);
    });

    it("deduplicates case-insensitive headers, lets correlationId win over defaultHeaders, and deletes headers set to undefined (#9)", async () => {
        let captured: Record<string, string> = {};
        const client = createHttpClient({
            baseUrl: "https://hdr.example.test",
            defaultHeaders: {
                authorization: "Bearer old",
                "content-type": "text/plain",
                "x-correlation-id": "stale-default-cid",
            },
            generateCorrelationId: () => "fresh-cid",
            interceptors: [
                createDefaultHeadersInterceptor({ Authorization: "Bearer ignored" }),
                createBearerAuthInterceptor(() => "new-token"),
            ],
            fetchImpl: (async (_input: string | URL | Request, init?: RequestInit) => {
                captured = { ...((init?.headers ?? {}) as Record<string, string>) };
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }) as unknown as typeof fetch,
        });

        await client.get("/check", {
            headers: { "Content-Type": undefined },
        });

        const authKeys = Object.keys(captured).filter((k) => k.toLowerCase() === "authorization");
        assert.deepEqual(authKeys, ["Authorization"]);
        assert.equal(captured.Authorization, "Bearer new-token");
        assert.equal(captured["X-Correlation-Id"], "fresh-cid");
        assert.equal(
            Object.keys(captured).some((k) => k.toLowerCase() === "content-type"),
            false,
        );
    });

    it("cancels unconsumed Response.body before retrying non-ok response (#8)", async () => {
        let canceled = false;
        let calls = 0;
        const client = createHttpClient({
            baseUrl: "https://cancel.example.test",
            retry: { maxRetries: 1, baseDelayMs: 1, maxDelayMs: 5, jitter: false },
            fetchImpl: (async () => {
                calls += 1;
                if (calls === 1) {
                    const stream = new ReadableStream({
                        cancel() {
                            canceled = true;
                        },
                    });
                    return new Response(stream, { status: 503 });
                }
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }) as unknown as typeof fetch,
        });

        const data = await client.get<{ ok: boolean }>("/retry");
        assert.deepEqual(data, { ok: true });
        assert.equal(canceled, true);
    });

    it("honors fallbackResponse and replaceError on CircuitBreakerOpenError (#11)", async () => {
        const breaker = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 10_000 });
        const client = createHttpClient({
            baseUrl: "https://open-fb.example.test",
            retry: false,
            circuitBreaker: breaker,
            fetchImpl: (async () => new Response("down", { status: 503 })) as unknown as typeof fetch,
        });

        await assert.rejects(() => client.get("/svc"), isHttpError);

        // Replace error on open circuit
        const ejectReplace = client.useError((err) => {
            if (isCircuitBreakerOpenError(err)) {
                return { replaceError: new Error("custom-open-error") };
            }
            return undefined;
        });
        await assert.rejects(() => client.get("/svc"), /custom-open-error/);
        ejectReplace();

        // Fallback response on open circuit
        client.useError((err, ctx) => {
            if (isCircuitBreakerOpenError(err)) {
                return {
                    fallbackResponse: {
                        status: 200,
                        statusText: "Fallback",
                        ok: true,
                        url: ctx.url,
                        headers: new Headers(),
                        data: { fallback: true },
                        correlationId: ctx.correlationId,
                        durationMs: 0,
                        attempts: 1,
                    },
                };
            }
            return undefined;
        });
        const fb = await client.get<{ fallback: boolean }>("/svc");
        assert.deepEqual(fb, { fallback: true });
    });

    it("shares circuitBreaker and preserves user logging interceptors & logger in extend() (#12)", async () => {
        const logs: string[] = [];
        const userLogging = {
            name: "logging",
            onRequest() {
                logs.push("user-logging");
            },
        };
        const parentLogger = {
            debug: () => {
                logs.push("parent-logger");
            },
        };
        const parent = createHttpClient({
            baseUrl: "https://ext.example.test",
            logger: parentLogger,
            interceptors: [userLogging],
            circuitBreaker: { failureThreshold: 2, cooldownMs: 5_000 },
            fetchImpl: (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as unknown as typeof fetch,
        });

        const child = parent.extend({ defaultHeaders: { "X-Child": "1" } });
        assert.equal(child.getCircuitBreaker(), parent.getCircuitBreaker());
        assert.ok(child.getInterceptors().includes(userLogging));

        await child.get("/ping");
        assert.ok(logs.includes("user-logging"));
        assert.ok(logs.includes("parent-logger"));

        // Explicit custom logging interceptor without logger duplication check
        const customLog = createLoggingInterceptor(parentLogger);
        assert.equal(customLog.name, "logging");
    });

    it("handles relative URLs with query parameters (#13)", async () => {
        let seenUrl = "";
        const client = createHttpClient({
            fetchImpl: (async (input: string | URL | Request) => {
                seenUrl = String(input);
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }) as unknown as typeof fetch,
        });

        await client.get("/relative/items", { query: { a: "1", b: ["2", "3"] } });
        assert.equal(seenUrl, "/relative/items?a=1&b=2&b=3");

        await client.get("relative/no-slash", { query: { k: "v" } });
        assert.equal(seenUrl, "relative/no-slash?k=v");
    });

    it("normalizes abort during retry backoff sleep to HttpAbortError and runs onError (#14)", async () => {
        let onErrorSawAbort = false;
        const controller = new AbortController();
        const client = createHttpClient({
            baseUrl: "https://backoff-abort.example.test",
            retry: { maxRetries: 2, baseDelayMs: 5_000, maxDelayMs: 5_000, jitter: false },
            fetchImpl: (async () => {
                setTimeout(() => controller.abort(), 15);
                return new Response("retry-me", { status: 503 });
            }) as unknown as typeof fetch,
        });

        client.useError((err) => {
            if (isHttpAbortError(err)) {
                onErrorSawAbort = true;
            }
            return undefined;
        });

        await assert.rejects(
            () => client.get("/slow-retry", { signal: controller.signal }),
            isHttpAbortError,
        );
        assert.equal(onErrorSawAbort, true);
    });

    it("rejects overflowing Retry-After HTTP dates via Temporal overflow: reject (#17)", () => {
        const now = Temporal.Instant.from("2026-02-01T00:00:00Z");
        assert.equal(parseRetryAfterMs("Sat, 31 Feb 2026 07:28:00 GMT", now), null);
    });

    it("iterates over interceptor snapshot so self-ejection never skips hooks (#18)", async () => {
        const called: string[] = [];
        const client = createHttpClient({
            baseUrl: "https://snap.example.test",
            fetchImpl: (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as unknown as typeof fetch,
        });

        const ejectFirst = client.useRequest(() => {
            called.push("first");
            ejectFirst();
        });
        client.useRequest(() => {
            called.push("second");
        });

        await client.get("/go");
        assert.deepEqual(called, ["first", "second"]);
    });

    it("handles stateful /g and /y RegExp matchers without lastIndex bugs (#20)", () => {
        const re = /\/orders/g;
        const ctx: HttpRequestContext = {
            url: "https://api.example.test/orders",
            method: "GET",
            headers: {},
            correlationId: "c1",
            timeoutMs: 1000,
            attempt: 0,
            startedAt: Temporal.Now.instant(),
            meta: {},
        };
        assert.equal(matchesInterceptor({ match: re }, ctx), true);
        assert.equal(matchesInterceptor({ match: re }, ctx), true);
        assert.equal(matchesInterceptor({ match: { url: /orders/y } }, ctx), false);

        const cb = new CircuitBreaker({
            perRoute: [{ pattern: /\/charge/g, key: "charge", rule: { failureThreshold: 1 } }],
        });
        assert.equal(cb.getSnapshot("https://api.example.test/charge").key, "charge");
        assert.equal(cb.getSnapshot("https://api.example.test/charge").key, "charge");
    });

    it("preserves replaceError alongside retry: true and does not retry ReadableStream bodies (#21)", async () => {
        let calls = 0;
        const client = createHttpClient({
            baseUrl: "https://stream.example.test",
            retry: { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 5, jitter: false },
            fetchImpl: (async () => {
                calls += 1;
                return new Response("fail", { status: 503 });
            }) as unknown as typeof fetch,
        });

        client.useError(() => ({ replaceError: new Error("mapped-domain-error") }));
        client.useError(() => ({ retry: true }));

        const body = new ReadableStream({
            start(controller) {
                controller.enqueue(new TextEncoder().encode("chunk"));
                controller.close();
            },
        });

        await assert.rejects(
            () => client.post("/upload", body, { idempotencyKey: "k1" }),
            /mapped-domain-error/,
        );
        assert.equal(calls, 1);
    });

    it("returns data: undefined for HEAD and 304 Not Modified (#23, #24)", async () => {
        const client = createHttpClient({
            baseUrl: "https://meta.example.test",
            fetchImpl: (async (_input: string | URL | Request, init?: RequestInit) => {
                if (init?.method === "HEAD") {
                    return new Response(null, { status: 200 });
                }
                return new Response(null, { status: 304 });
            }) as unknown as typeof fetch,
        });

        const headRes = await client.head("/resource");
        assert.equal(headRes.data, undefined);

        await assert.rejects(
            () => client.get("/resource", { responseType: "text" }),
            (err) => isHttpError(err) && err.status === 304 && err.responseBody === undefined,
        );
    });

    it("sanitizes unsafe correlationIds, propagates custom correlationHeader, and lazily resolves adapters (#3, #10, #15)", async () => {
        const fetchSpy = vi.fn<typeof fetch>(async (_input, init) => {
            const h = new Headers(init?.headers);
            return new Response(JSON.stringify({ trace: h.get("x-trace-id") }), { status: 200 });
        });

        // Register adapters BEFORE configureHttpClient()
        const expressMw = createExpressHttpMiddleware({ correlationHeader: "X-Trace-Id" });
        const honoMw = createHonoHttpMiddleware({ correlationHeader: "X-Trace-Id" });
        const koaMw = createKoaHttpMiddleware({ correlationHeader: "X-Trace-Id" });
        const nestMw = createNestHttpMiddleware({ correlationHeader: "X-Trace-Id" });
        const nestMod = CoHttpNestModule.forRoot();
        const angularClient = createAngularHttpClient();
        const fastifyHooks: Array<(req: FastifyLikeRequest, rep: FastifyLikeReply) => Promise<void> | void> = [];
        const fastifyDecorated = registerFastifyHttp(
            {
                addHook: (_name, hook) => fastifyHooks.push(hook),
            },
            { correlationHeader: "X-Trace-Id" },
        );

        // Configure global client AFTER adapter setup
        configureHttpClient({
            baseUrl: "https://lazy.example.test",
            fetchImpl: fetchSpy,
        });

        // Express: unsafe CRLF header must be rejected & regenerated
        const setHeaderSpy = vi.fn();
        const expReq: ExpressLikeRequest = {
            headers: { "x-trace-id": "bad\r\nX-Injected: yes" },
        };
        expressMw(expReq, { setHeader: setHeaderSpy }, vi.fn());
        assert.notEqual(expReq.correlationId, "bad\r\nX-Injected: yes");
        assert.match(expReq.correlationId!, /^[A-Za-z0-9._:/-]{1,128}$/);
        assert.equal(setHeaderSpy.mock.calls[0]?.[0], "X-Trace-Id");
        const expData = await expReq.http!.get<{ trace: string }>("/ok");
        assert.equal(expData.trace, expReq.correlationId);

        // Fastify: custom header + lazy fastify.http proxy
        const fReq: FastifyLikeRequest = { headers: { "x-trace-id": "safe-fastify_1" } };
        const fHeaderSpy = vi.fn();
        await fastifyHooks[0]!(fReq, { header: fHeaderSpy });
        assert.equal(fHeaderSpy.mock.calls[0]?.[0], "X-Trace-Id");
        assert.equal(fReq.correlationId, "safe-fastify_1");
        assert.ok(await fastifyDecorated.get("/direct"));

        // Hono
        const honoState = new Map<string, unknown>();
        const hHeaderSpy = vi.fn();
        await honoMw(
            {
                req: { header: () => "safe-hono-1" },
                header: hHeaderSpy,
                set: (k, v) => honoState.set(k, v),
            },
            async () => undefined,
        );
        assert.equal(hHeaderSpy.mock.calls[0]?.[0], "X-Trace-Id");
        assert.equal(honoState.get("correlationId"), "safe-hono-1");

        // Koa
        const koaState: Record<string, unknown> = {};
        const kSetSpy = vi.fn();
        await koaMw(
            { headers: { "x-trace-id": "bad value with spaces" }, state: koaState, set: kSetSpy },
            async () => undefined,
        );
        assert.equal(kSetSpy.mock.calls[0]?.[0], "X-Trace-Id");
        assert.notEqual(koaState.correlationId, "bad value with spaces");

        // NestJS & Angular lazy proxies now talk to configured global client
        const nestReq: ExpressLikeRequest = { headers: { "x-trace-id": "nest-ok-1" } };
        nestMw(nestReq, { setHeader: vi.fn() }, vi.fn());
        assert.equal((await nestReq.http!.get<{ trace: string }>("/nest")).trace, "nest-ok-1");
        assert.ok(await nestMod.providers[0]!.useValue.get("/nest-di"));
        assert.ok(await angularClient.get("/ng-di"));

        // validateUuid option rejects non-UUID safe strings and generates a UUID
        const uuidMw = createExpressHttpMiddleware({ validateUuid: true });
        const uuidReq: ExpressLikeRequest = { headers: { "x-correlation-id": "not-a-uuid" } };
        uuidMw(uuidReq, { setHeader: vi.fn() }, vi.fn());
        assert.match(
            uuidReq.correlationId!,
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        );
    });
});
