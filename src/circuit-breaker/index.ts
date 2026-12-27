import { testRegexSafely, toFinitePositive } from "../internal/guards.js";
import type { HttpLogger, HttpMethod } from "../types/index.js";

export type CircuitBreakerState = "closed" | "open" | "half-open";

export interface CircuitBreakerRule {
    /** Number of failures within `windowMs` required to trip the circuit open (default: 5). */
    readonly failureThreshold?: number | undefined;
    /** Sliding failure counting window in milliseconds using TC39 `Temporal` (default: 30000). */
    readonly windowMs?: number | undefined;
    /** Cooldown duration in milliseconds before moving from `open` to `half-open` (default: 15000). */
    readonly cooldownMs?: number | undefined;
    /** Consecutive successes required in `half-open` state to return to `closed` (default: 2). */
    readonly halfOpenMaxProbes?: number | undefined;
}

export interface CircuitBreakerRouteConfig {
    /** Exact prefix string or RegExp matched against URL pathname (or full URL). */
    readonly pattern: string | RegExp;
    /** Optional explicit circuit key name. */
    readonly key?: string | undefined;
    readonly rule: CircuitBreakerRule;
}

export interface CircuitBreakerEvent {
    readonly type: "state_change" | "rejected" | "failure_recorded" | "probe_succeeded";
    readonly key: string;
    readonly state: CircuitBreakerState;
    readonly previousState?: CircuitBreakerState | undefined;
    readonly failureCount: number;
    readonly retryAfterMs?: number | undefined;
    readonly timestamp: Temporal.Instant;
}

export interface CircuitBreakerOptions extends CircuitBreakerRule {
    /** Per-host overrides keyed by `host` (e.g. `"api.partner.org"` or `"127.0.0.1:8080"`). */
    readonly perHost?: Readonly<Record<string, CircuitBreakerRule>> | undefined;
    /** Per-route overrides evaluated in order before `perHost` and default rules. */
    readonly perRoute?: readonly CircuitBreakerRouteConfig[] | undefined;
    /** Custom circuit bucket key resolver (defaults to matched route key or URL host). */
    readonly keyResolver?: ((url: string, method: HttpMethod) => string) | undefined;
    /** Determines if a response status or error counts as a circuit failure (default: network/timeout or status >= 500 or 429). */
    readonly isFailure?:
        | ((outcome: { readonly status?: number | undefined; readonly error?: unknown }) => boolean)
        | undefined;
    /** Optional clock override for deterministic tests (defaults to `() => Temporal.Now.instant()`). */
    readonly clock?: (() => Temporal.Instant) | undefined;
    /** Observable event callback for state transitions and rejections. */
    readonly onEvent?: ((event: CircuitBreakerEvent) => void) | undefined;
    /** Structured logger (compatible with `@co-company/logger`) receiving circuit events. */
    readonly logger?: HttpLogger | undefined;
}

interface ResolvedRule {
    readonly failureThreshold: number;
    readonly windowMs: number;
    readonly cooldownMs: number;
    readonly halfOpenMaxProbes: number;
}

interface Bucket {
    state: CircuitBreakerState;
    generation: number;
    failureTimestampsMs: number[];
    openedAtMs: number | null;
    halfOpenSuccesses: number;
    halfOpenInFlight: number;
}

export interface CircuitBreakerSnapshot {
    readonly key: string;
    readonly state: CircuitBreakerState;
    readonly failureCount: number;
    readonly openedAtMs: number | null;
    readonly retryAfterMs: number;
}

function defaultIsFailure(outcome: {
    readonly status?: number | undefined;
    readonly error?: unknown;
}): boolean {
    if (outcome.status !== undefined) {
        return outcome.status === 429 || outcome.status >= 500;
    }
    return outcome.error !== undefined;
}

/**
 * Three-state (`closed` / `open` / `half-open`) Circuit Breaker powered by TC39 `Temporal`,
 * supporting per-host and per-route policies plus observable events via `@co-company/logger`.
 */
export class CircuitBreaker {
    private readonly buckets = new Map<string, Bucket>();
    private readonly defaults: ResolvedRule;
    private readonly clock: () => Temporal.Instant;
    private readonly isFailureFn: (outcome: {
        readonly status?: number | undefined;
        readonly error?: unknown;
    }) => boolean;
    private nextGeneration = 1;

    constructor(private readonly options: CircuitBreakerOptions = {}) {
        this.defaults = {
            failureThreshold: Math.floor(toFinitePositive(options.failureThreshold, 5, 1)),
            windowMs: toFinitePositive(options.windowMs, 30_000, 100),
            cooldownMs: toFinitePositive(options.cooldownMs, 15_000, 100),
            halfOpenMaxProbes: Math.floor(toFinitePositive(options.halfOpenMaxProbes, 2, 1)),
        };
        this.clock = options.clock ?? (() => Temporal.Now.instant());
        this.isFailureFn = options.isFailure ?? defaultIsFailure;
    }

    private resolveTarget(url: string, method: HttpMethod): { readonly key: string; readonly rule: ResolvedRule } {
        let host = "default";
        let pathname = url;
        try {
            const parsed = new URL(url);
            host = parsed.host;
            pathname = parsed.pathname;
        } catch {
            // Relative or custom URL string
        }

        let matchedRoute: CircuitBreakerRouteConfig | undefined;
        if (this.options.perRoute) {
            for (const routeCfg of this.options.perRoute) {
                const matched =
                    typeof routeCfg.pattern === "string"
                        ? pathname.startsWith(routeCfg.pattern) || url.includes(routeCfg.pattern)
                        : testRegexSafely(routeCfg.pattern, pathname) ||
                          testRegexSafely(routeCfg.pattern, url);
                if (matched) {
                    matchedRoute = routeCfg;
                    break;
                }
            }
        }

        const hostOverride = this.options.perHost?.[host];
        const merged: ResolvedRule = {
            failureThreshold: Math.floor(
                toFinitePositive(
                    matchedRoute?.rule.failureThreshold ?? hostOverride?.failureThreshold,
                    this.defaults.failureThreshold,
                    1,
                ),
            ),
            windowMs: toFinitePositive(
                matchedRoute?.rule.windowMs ?? hostOverride?.windowMs,
                this.defaults.windowMs,
                100,
            ),
            cooldownMs: toFinitePositive(
                matchedRoute?.rule.cooldownMs ?? hostOverride?.cooldownMs,
                this.defaults.cooldownMs,
                100,
            ),
            halfOpenMaxProbes: Math.floor(
                toFinitePositive(
                    matchedRoute?.rule.halfOpenMaxProbes ?? hostOverride?.halfOpenMaxProbes,
                    this.defaults.halfOpenMaxProbes,
                    1,
                ),
            ),
        };

        const key = this.options.keyResolver
            ? this.options.keyResolver(url, method)
            : matchedRoute
              ? (matchedRoute.key ?? `${host}:${String(matchedRoute.pattern)}`)
              : host;

        return { key, rule: merged };
    }

    private getOrCreateBucket(key: string): Bucket {
        let bucket = this.buckets.get(key);
        if (!bucket) {
            bucket = {
                state: "closed",
                generation: this.nextGeneration++,
                failureTimestampsMs: [],
                openedAtMs: null,
                halfOpenSuccesses: 0,
                halfOpenInFlight: 0,
            };
            this.buckets.set(key, bucket);
        }
        return bucket;
    }

    private pruneWindow(bucket: Bucket, nowMs: number, windowMs: number): void {
        const cutoff = nowMs - windowMs;
        bucket.failureTimestampsMs = bucket.failureTimestampsMs.filter((ts) => ts >= cutoff);
    }

    private emit(event: CircuitBreakerEvent): void {
        this.options.onEvent?.(event);
        if (event.type === "state_change") {
            const logFn =
                event.state === "open"
                    ? this.options.logger?.warn
                    : this.options.logger?.info;
            logFn?.call(this.options.logger, "Circuit breaker state changed", {
                circuitKey: event.key,
                previousState: event.previousState,
                state: event.state,
                failureCount: event.failureCount,
                ...(event.retryAfterMs !== undefined ? { retryAfterMs: event.retryAfterMs } : {}),
            });
        } else if (event.type === "rejected") {
            this.options.logger?.warn?.("Circuit breaker rejected request", {
                circuitKey: event.key,
                state: event.state,
                retryAfterMs: event.retryAfterMs,
            });
        }
    }

    /**
     * Checks whether a request to `(url, method)` is allowed to execute.
     * Returns a monotonic `generation` token to pass to `recordOutcome` / `releaseProbe`.
     */
    beforeRequest(
        url: string,
        method: HttpMethod,
    ):
        | { readonly allowed: true; readonly key: string; readonly generation: number }
        | { readonly allowed: false; readonly key: string; readonly retryAfterMs: number } {
        const { key, rule } = this.resolveTarget(url, method);
        const bucket = this.getOrCreateBucket(key);
        const now = this.clock();
        const nowMs = now.epochMilliseconds;

        if (bucket.state === "open") {
            const elapsed = bucket.openedAtMs !== null ? nowMs - bucket.openedAtMs : 0;
            if (elapsed >= rule.cooldownMs) {
                const previousState = bucket.state;
                bucket.state = "half-open";
                bucket.generation = this.nextGeneration++;
                bucket.halfOpenSuccesses = 0;
                bucket.halfOpenInFlight = 1;
                this.emit({
                    type: "state_change",
                    key,
                    previousState,
                    state: "half-open",
                    failureCount: bucket.failureTimestampsMs.length,
                    timestamp: now,
                });
                return { allowed: true, key, generation: bucket.generation };
            }
            const retryAfterMs = Math.max(0, rule.cooldownMs - elapsed);
            this.emit({
                type: "rejected",
                key,
                state: "open",
                failureCount: bucket.failureTimestampsMs.length,
                retryAfterMs,
                timestamp: now,
            });
            return { allowed: false, key, retryAfterMs };
        }

        if (bucket.state === "half-open") {
            if (bucket.halfOpenInFlight >= rule.halfOpenMaxProbes) {
                this.emit({
                    type: "rejected",
                    key,
                    state: "half-open",
                    failureCount: bucket.failureTimestampsMs.length,
                    retryAfterMs: rule.cooldownMs,
                    timestamp: now,
                });
                return { allowed: false, key, retryAfterMs: rule.cooldownMs };
            }
            bucket.halfOpenInFlight += 1;
            return { allowed: true, key, generation: bucket.generation };
        }

        this.pruneWindow(bucket, nowMs, rule.windowMs);
        return { allowed: true, key, generation: bucket.generation };
    }

    /**
     * Releases an in-flight `half-open` probe slot when a request is aborted or
     * does not produce a circuit outcome (prevents `halfOpenInFlight` deadlocks).
     */
    releaseProbe(url: string, method: HttpMethod, generation?: number): void {
        const { key } = this.resolveTarget(url, method);
        const bucket = this.buckets.get(key);
        if (!bucket) {
            return;
        }
        if (generation !== undefined && bucket.generation !== generation) {
            return;
        }
        if (bucket.state === "half-open" && bucket.halfOpenInFlight > 0) {
            bucket.halfOpenInFlight -= 1;
        }
    }

    /**
     * Records an attempt outcome (either HTTP status or thrown error).
     * When `generation` is supplied, stale outcomes from an earlier state generation are ignored.
     */
    recordOutcome(
        url: string,
        method: HttpMethod,
        outcome: { readonly status?: number | undefined; readonly error?: unknown },
        generation?: number,
    ): void {
        const { key, rule } = this.resolveTarget(url, method);
        const existing = this.buckets.get(key);
        if (generation !== undefined && (!existing || existing.generation !== generation)) {
            return;
        }
        const bucket = existing ?? this.getOrCreateBucket(key);
        const now = this.clock();
        const nowMs = now.epochMilliseconds;

        if (bucket.state === "half-open" && bucket.halfOpenInFlight > 0) {
            bucket.halfOpenInFlight -= 1;
        }

        const failed = this.isFailureFn(outcome);
        if (!failed) {
            if (bucket.state === "half-open") {
                bucket.halfOpenSuccesses += 1;
                this.emit({
                    type: "probe_succeeded",
                    key,
                    state: "half-open",
                    failureCount: bucket.failureTimestampsMs.length,
                    timestamp: now,
                });
                if (bucket.halfOpenSuccesses >= rule.halfOpenMaxProbes) {
                    const previousState = bucket.state;
                    bucket.state = "closed";
                    bucket.generation = this.nextGeneration++;
                    bucket.failureTimestampsMs = [];
                    bucket.openedAtMs = null;
                    bucket.halfOpenSuccesses = 0;
                    bucket.halfOpenInFlight = 0;
                    this.emit({
                        type: "state_change",
                        key,
                        previousState,
                        state: "closed",
                        failureCount: 0,
                        timestamp: now,
                    });
                }
            }
            return;
        }

        // Ignore failures when already open so openedAtMs is never reset by late failures.
        if (bucket.state === "open") {
            return;
        }

        // Failure recorded
        this.pruneWindow(bucket, nowMs, rule.windowMs);
        bucket.failureTimestampsMs.push(nowMs);
        this.emit({
            type: "failure_recorded",
            key,
            state: bucket.state,
            failureCount: bucket.failureTimestampsMs.length,
            timestamp: now,
        });

        if (bucket.state === "half-open" || bucket.failureTimestampsMs.length >= rule.failureThreshold) {
            const previousState = bucket.state;
            bucket.state = "open";
            bucket.generation = this.nextGeneration++;
            bucket.openedAtMs = nowMs;
            bucket.halfOpenSuccesses = 0;
            bucket.halfOpenInFlight = 0;
            this.emit({
                type: "state_change",
                key,
                previousState,
                state: "open",
                failureCount: bucket.failureTimestampsMs.length,
                retryAfterMs: rule.cooldownMs,
                timestamp: now,
            });
        }
    }

    getSnapshot(url: string, method: HttpMethod = "GET"): CircuitBreakerSnapshot {
        const { key, rule } = this.resolveTarget(url, method);
        const bucket = this.buckets.get(key);
        if (!bucket) {
            return {
                key,
                state: "closed",
                failureCount: 0,
                openedAtMs: null,
                retryAfterMs: 0,
            };
        }
        const nowMs = this.clock().epochMilliseconds;
        const cutoff = nowMs - rule.windowMs;
        const failureCount = bucket.failureTimestampsMs.filter((ts) => ts >= cutoff).length;
        const retryAfterMs =
            bucket.state === "open" && bucket.openedAtMs !== null
                ? Math.max(0, rule.cooldownMs - (nowMs - bucket.openedAtMs))
                : 0;
        return {
            key,
            state: bucket.state,
            failureCount,
            openedAtMs: bucket.openedAtMs,
            retryAfterMs,
        };
    }

    reset(key?: string): void {
        if (key !== undefined) {
            this.buckets.delete(key);
        } else {
            this.buckets.clear();
        }
    }
}

export function createCircuitBreaker(options?: CircuitBreakerOptions): CircuitBreaker {
    return new CircuitBreaker(options);
}
