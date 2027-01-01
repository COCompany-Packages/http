> **Language:** **English** | [Español](./circuit-breaker.es.md) · [Package README](../../README.md)

# Circuit Breaker (`@co-company/http/circuit-breaker`)

```ts
import {
    CircuitBreaker,
    createCircuitBreaker,
    type CircuitBreakerState,
    type CircuitBreakerRule,
    type CircuitBreakerRouteConfig,
    type CircuitBreakerEvent,
    type CircuitBreakerOptions,
    type CircuitBreakerSnapshot,
} from "@co-company/http/circuit-breaker";
```

## Overview & When to Use It

`CircuitBreaker` is a three-state (`closed` / `open` / `half-open`) resilience component powered by TC39 `Temporal`. It tracks sliding failure windows per host or per route, sheds load immediately with `CircuitBreakerOpenError` once a threshold is tripped, and probes recovery safely using monotonic `generation` tokens to prevent stale in-flight responses from corrupting newer state transitions.

Use it when:

- Integrating with flaky upstream APIs or rate-limited partner services (`429` / `5xx` / timeouts / network errors).
- Protecting critical routes independently from other endpoints on the same host via `perRoute` rules.
- Sharing a single circuit breaker instance across multiple derived `HttpClient` instances (or passing a custom `clock` for deterministic tests).

```mermaid
stateDiagram-v2
    [*] --> closed
    closed --> open: failures in windowMs >= failureThreshold
    open --> half_open: elapsed >= cooldownMs (allows 1st probe)
    half_open --> closed: halfOpenSuccesses >= halfOpenMaxProbes
    half_open --> open: any probe failure
```

---

## Rule Precedence & Key Resolution

1. **Rule resolution**: For each `(url, method)`, `perRoute` rules are scanned in array order. A string `pattern` matches when `pathname.startsWith(pattern) || url.includes(pattern)`; a `RegExp` pattern is tested safely (preserving `lastIndex`) against `pathname` and then `url`. Each numeric property (`failureThreshold`, `windowMs`, `cooldownMs`, `halfOpenMaxProbes`) resolves individually via:
   `matchedRoute?.rule.<field> ?? perHost?.[host]?.<field> ?? default.<field>`.
2. **Bucket key resolution**:
   - If `keyResolver` is supplied, its return value is used.
   - Else if a `perRoute` rule matched, `matchedRoute.key ?? "${host}:${String(matchedRoute.pattern)}"` is used.
   - Otherwise `host` is used (or `"default"` if `new URL(url)` fails).
3. **Default failure predicate**: When `status !== undefined`, `status === 429 || status >= 500` counts as a failure. Otherwise `error !== undefined` counts as a failure.
4. **Concurrency safety**:
   - Monotonic `generation` tokens ensure late outcomes from an earlier state generation cannot reset `openedAtMs` or mutate a newer state.
   - While `open`, late failures are ignored so the cooldown timer is never extended indefinitely.
   - While `half-open`, at most `halfOpenMaxProbes` concurrent probes are admitted; aborted or non-outcome probes call `releaseProbe(...)` to avoid deadlocking `halfOpenInFlight`.

---

## API Reference

### Exported Types & Interfaces

#### `CircuitBreakerState`

```ts
export type CircuitBreakerState = "closed" | "open" | "half-open";
```

#### `CircuitBreakerRule`

| Property | Type | Default | Constraint | Description |
| --- | --- | --- | --- | --- |
| `failureThreshold` | `number \| undefined` | `5` | Floored, min `1` | Failures within `windowMs` required to trip the circuit to `"open"`. |
| `windowMs` | `number \| undefined` | `30_000` | Min `100` | Sliding failure counting window in milliseconds (TC39 `Temporal`). |
| `cooldownMs` | `number \| undefined` | `15_000` | Min `100` | Duration in `"open"` before transitioning to `"half-open"`. |
| `halfOpenMaxProbes` | `number \| undefined` | `2` | Floored, min `1` | Max concurrent probes and consecutive successes required in `"half-open"` to return to `"closed"`. |

#### `CircuitBreakerRouteConfig`

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `pattern` | `string \| RegExp` | Yes | Prefix string (or substring of full URL) or `RegExp` matched against URL pathname / full URL. |
| `key` | `string \| undefined` | No | Explicit circuit bucket key name (defaults to `${host}:${String(pattern)}`). |
| `rule` | `CircuitBreakerRule` | Yes | Rule overrides applied to matching requests. |

#### `CircuitBreakerEvent`

| Property | Type | Description |
| --- | --- | --- |
| `type` | `"state_change" \| "rejected" \| "failure_recorded" \| "probe_succeeded"` | Event kind emitted to `onEvent` (and `logger` for `state_change` / `rejected`). |
| `key` | `string` | Resolved circuit bucket key. |
| `state` | `CircuitBreakerState` | Current circuit state at the time of the event. |
| `previousState` | `CircuitBreakerState \| undefined` | Previous state (present on `"state_change"` events). |
| `failureCount` | `number` | Number of failures currently inside the sliding window. |
| `retryAfterMs` | `number \| undefined` | Remaining cooldown in milliseconds (present on rejections and transitions to `"open"`). |
| `timestamp` | `Temporal.Instant` | Timestamp from `clock()` (`Temporal.Now.instant()` by default). |

#### `CircuitBreakerOptions`

Extends `CircuitBreakerRule` with:

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `perHost` | `Readonly<Record<string, CircuitBreakerRule>> \| undefined` | `undefined` | Per-host rule overrides keyed by `URL.host` (e.g., `"api.partner.org"` or `"127.0.0.1:8080"`). |
| `perRoute` | `readonly CircuitBreakerRouteConfig[] \| undefined` | `undefined` | Ordered per-route rule overrides evaluated before `perHost` and defaults. |
| `keyResolver` | `((url: string, method: HttpMethod) => string) \| undefined` | `undefined` | Custom circuit bucket key resolver. |
| `isFailure` | `((outcome: { readonly status?: number \| undefined; readonly error?: unknown }) => boolean) \| undefined` | `status === 429 \|\| status >= 500` or `error !== undefined` | Custom predicate deciding whether a status or error counts as a circuit failure. |
| `clock` | `(() => Temporal.Instant) \| undefined` | `() => Temporal.Now.instant()` | Optional clock override for deterministic unit testing. |
| `onEvent` | `((event: CircuitBreakerEvent) => void) \| undefined` | `undefined` | Observer callback invoked for every emitted event. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Structured logger receiving `state_change` (`warn` for `"open"`, `info` otherwise) and `rejected` (`warn`). |

#### `CircuitBreakerSnapshot`

| Property | Type | Description |
| --- | --- | --- |
| `key` | `string` | Resolved bucket key. |
| `state` | `CircuitBreakerState` | Current bucket state (`"closed"` if no bucket exists yet). |
| `failureCount` | `number` | Active failures within the sliding `windowMs`. |
| `openedAtMs` | `number \| null` | Epoch milliseconds when the circuit opened, or `null` if closed / unused. |
| `retryAfterMs` | `number` | Remaining open cooldown in milliseconds (`0` when not `"open"`). |

### Class & Factory

| Symbol | Signature | Returns | Description |
| --- | --- | --- | --- |
| `CircuitBreaker` | `new CircuitBreaker(options?: CircuitBreakerOptions)` | `CircuitBreaker` | Creates a stateful circuit breaker instance. |
| `createCircuitBreaker` | `(options?: CircuitBreakerOptions)` | `CircuitBreaker` | Factory helper returning `new CircuitBreaker(options)`. |

### `CircuitBreaker` Methods

| Method | Signature | Returns | Description |
| --- | --- | --- | --- |
| `beforeRequest` | `(url: string, method: HttpMethod)` | `{ readonly allowed: true; readonly key: string; readonly generation: number } \| { readonly allowed: false; readonly key: string; readonly retryAfterMs: number }` | Evaluates whether a request may proceed. Transitions `"open"` to `"half-open"` once `cooldownMs` has elapsed. |
| `releaseProbe` | `(url: string, method: HttpMethod, generation?: number)` | `void` | Decrements `halfOpenInFlight` when a `"half-open"` probe is aborted or produces no outcome. Stale `generation` tokens are ignored. |
| `recordOutcome` | `(url: string, method: HttpMethod, outcome: { readonly status?: number \| undefined; readonly error?: unknown }, generation?: number)` | `void` | Records a response status or thrown error. Closes the circuit after `halfOpenMaxProbes` successes in `"half-open"`, or trips it `"open"` on failure threshold / probe failure. Stale `generation` tokens are ignored. |
| `getSnapshot` | `(url: string, method?: HttpMethod)` | `CircuitBreakerSnapshot` | Returns the current state snapshot for `(url, method)` (`method` defaults to `"GET"`). |
| `reset` | `(key?: string)` | `void` | Deletes the specified bucket by `key`, or clears all buckets when omitted. |

---

## Examples

### 1. Per-Host & Per-Route Configuration on `HttpClient`

```ts
import { createHttpClient } from "@co-company/http/client";
import { createCircuitBreaker } from "@co-company/http/circuit-breaker";

const breaker = createCircuitBreaker({
    // Global defaults
    failureThreshold: 5,
    windowMs: 30_000,
    cooldownMs: 15_000,
    halfOpenMaxProbes: 2,
    // Tighter override for a specific partner host
    perHost: {
        "partner.example.com": { failureThreshold: 3, cooldownMs: 20_000 },
    },
    // Highest-priority override for an expensive search endpoint
    perRoute: [
        {
            key: "catalog-search",
            pattern: /^\/v\d+\/search/,
            rule: { failureThreshold: 2, windowMs: 10_000, cooldownMs: 30_000 },
        },
    ],
    logger: console,
    onEvent: (event) => {
        if (event.type === "state_change") {
            console.info(
                `[${event.timestamp.toString()}] ${event.key}: ${event.previousState} -> ${event.state}`,
            );
        }
    },
});

const api = createHttpClient({
    baseUrl: "https://partner.example.com",
    circuitBreaker: breaker,
});

console.log(api.getCircuitBreaker()?.getSnapshot("https://partner.example.com/v1/search"));
```

### 2. Handling `CircuitBreakerOpenError` & Sharing One Breaker Across Clients

```ts
import { createHttpClient } from "@co-company/http/client";
import { createCircuitBreaker } from "@co-company/http/circuit-breaker";
import { isCircuitBreakerOpenError } from "@co-company/http/errors";

const sharedBreaker = createCircuitBreaker({
    failureThreshold: 3,
    cooldownMs: 10_000,
});

const readClient = createHttpClient({
    baseUrl: "https://orders.example.com",
    circuitBreaker: sharedBreaker,
});

const writeClient = readClient.extend({
    timeoutMs: 15_000,
});

try {
    await writeClient.post("/orders", { sku: "BK-100" }, { idempotencyKey: "ord-100" });
} catch (error) {
    if (isCircuitBreakerOpenError(error)) {
        console.warn(
            `Fast-failed by circuit "${error.circuitKey}". Retry after ${error.retryAfterMs}ms.`,
        );
    } else {
        throw error;
    }
}
```

### 3. Deterministic Testing with a Custom TC39 `Temporal` Clock

```ts
import { createCircuitBreaker } from "@co-company/http/circuit-breaker";

let now = Temporal.Instant.from("2026-12-31T12:00:00Z");

const breaker = createCircuitBreaker({
    failureThreshold: 2,
    windowMs: 10_000,
    cooldownMs: 5_000,
    halfOpenMaxProbes: 1,
    clock: () => now,
});

const url = "https://api.example.com/items";

// Trip circuit open after 2 server failures
const first = breaker.beforeRequest(url, "GET");
if (first.allowed) breaker.recordOutcome(url, "GET", { status: 503 }, first.generation);

const second = breaker.beforeRequest(url, "GET");
if (second.allowed) breaker.recordOutcome(url, "GET", { status: 500 }, second.generation);

console.log(breaker.getSnapshot(url).state); // "open"

// Advance clock past cooldownMs to admit a half-open probe
now = now.add({ milliseconds: 5_000 });
const probe = breaker.beforeRequest(url, "GET");
if (probe.allowed) {
    breaker.recordOutcome(url, "GET", { status: 200 }, probe.generation);
}

console.log(breaker.getSnapshot(url).state); // "closed"
breaker.reset();
```
