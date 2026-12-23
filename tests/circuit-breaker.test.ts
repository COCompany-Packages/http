import assert from "node:assert/strict";
import { describe, it } from "vitest";
import {
    CircuitBreaker,
    createHttpClient,
    isCircuitBreakerOpenError,
    isHttpError,
    type CircuitBreakerEvent,
} from "../dist/esm/index.js";

describe("@co-company/http — Circuit Breaker (closed/open/half-open, per-host/route, retries & logger)", () => {
    it("transitions closed -> open -> half-open -> closed, rejects while open, and emits observable logger events", async () => {
        let nowMs = Temporal.Instant.from("2026-12-20T12:00:00Z").epochMilliseconds;
        const clock = () => Temporal.Instant.fromEpochMilliseconds(nowMs);
        const events: CircuitBreakerEvent[] = [];
        const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];

        const logger = {
            info: (message: string, meta?: Record<string, unknown>) =>
                logs.push({ level: "info", message, meta }),
            warn: (message: string, meta?: Record<string, unknown>) =>
                logs.push({ level: "warn", message, meta }),
        };

        const breaker = new CircuitBreaker({
            failureThreshold: 2,
            windowMs: 10_000,
            cooldownMs: 5_000,
            halfOpenMaxProbes: 2,
            clock,
            logger,
            onEvent: (ev) => events.push(ev),
        });

        let upstreamStatus = 503;
        let fetchCalls = 0;

        const client = createHttpClient({
            baseUrl: "https://svc.example.test",
            retry: { maxRetries: 1, baseDelayMs: 1, maxDelayMs: 5, jitter: false },
            circuitBreaker: breaker,
            fetchImpl: (async () => {
                fetchCalls += 1;
                if (upstreamStatus >= 500) {
                    return new Response("down", { status: upstreamStatus });
                }
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }) as unknown as typeof fetch,
        });

        // 1 request with maxRetries=1 hits 503 twice -> opens circuit on 2nd failure!
        await assert.rejects(
            () => client.get("/health"),
            (err) => isHttpError(err) && err.status === 503,
        );
        assert.equal(fetchCalls, 2);
        assert.equal(breaker.getSnapshot("https://svc.example.test/health").state, "open");

        // While open (before cooldown), requests are rejected immediately without calling fetch!
        await assert.rejects(
            () => client.get("/health"),
            (err) => isCircuitBreakerOpenError(err) && err.circuitKey === "svc.example.test",
        );
        assert.equal(fetchCalls, 2);

        // Advance past cooldown -> half-open, 2 successful probes close circuit
        nowMs += 6_000;
        upstreamStatus = 200;
        const r1 = await client.get<{ ok: boolean }>("/health");
        assert.deepEqual(r1, { ok: true });
        assert.equal(breaker.getSnapshot("https://svc.example.test/health").state, "half-open");

        const r2 = await client.get<{ ok: boolean }>("/health");
        assert.deepEqual(r2, { ok: true });
        assert.equal(breaker.getSnapshot("https://svc.example.test/health").state, "closed");

        const transitions = events
            .filter((e) => e.type === "state_change")
            .map((e) => `${e.previousState}->${e.state}`);
        assert.deepEqual(transitions, ["closed->open", "open->half-open", "half-open->closed"]);
        assert.ok(logs.some((l) => l.level === "warn" && l.message.includes("rejected")));
        assert.ok(logs.some((l) => l.level === "info" && l.message.includes("state changed")));
    });

    it("supports isolated per-route and per-host circuit policies", async () => {
        const breaker = new CircuitBreaker({
            failureThreshold: 5,
            perHost: {
                "billing.example.test": { failureThreshold: 2, cooldownMs: 10_000 },
            },
            perRoute: [
                {
                    pattern: "/payments/charge",
                    key: "payments-charge",
                    rule: { failureThreshold: 1, cooldownMs: 10_000 },
                },
            ],
        });

        const client = createHttpClient({
            retry: false,
            circuitBreaker: breaker,
            fetchImpl: (async (input: string | URL | Request) => {
                const url = String(input);
                if (url.includes("/payments/charge")) {
                    return new Response("fail", { status: 500 });
                }
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }) as unknown as typeof fetch,
        });

        // Single failure opens /payments/charge route circuit
        await assert.rejects(
            () => client.get("https://billing.example.test/payments/charge"),
            (err) => isHttpError(err) && err.status === 500,
        );
        await assert.rejects(
            () => client.get("https://billing.example.test/payments/charge"),
            (err) => isCircuitBreakerOpenError(err) && err.circuitKey === "payments-charge",
        );

        // Other routes on the same host remain unaffected & closed
        const okRes = await client.get<{ ok: boolean }>("https://billing.example.test/invoices");
        assert.deepEqual(okRes, { ok: true });
    });
});
