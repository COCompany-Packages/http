> **Language:** **English** | [Español](./retry.es.md) · [Package README](../../README.md)

# Retry Policies & Backoff (`@co-company/http/retry`)

```ts
import {
    DEFAULT_RETRYABLE_STATUS_CODES,
    IDEMPOTENT_HTTP_METHODS,
    parseRetryAfterMs,
    normalizeRetryPolicy,
    isMethodRetrySafe,
    computeBackoffDelayMs,
    shouldRetryAttempt,
    type NormalizedRetryPolicy,
} from "@co-company/http/retry";
```

## Overview & When to Use It

`@co-company/http/retry` implements the idempotency-aware retry engine used internally by `HttpClient`. It is built with pure TC39 `Temporal` parsing for RFC 9110 `Retry-After` headers and deterministic hooks (`now`, `randomFn`) for unit testing.

Use this subpath directly when you want to:

- Inspect or extend `DEFAULT_RETRYABLE_STATUS_CODES` or `IDEMPOTENT_HTTP_METHODS`.
- Parse HTTP `Retry-After` headers (delta-seconds or IMF-fixdate) into milliseconds without legacy `Date`.
- Normalize, test, or simulate retry decisions and backoff delays outside `HttpClient` (e.g., background job runners or tests).

---

## API Reference

### Constants

| Symbol | Type | Exact Value | Description |
| --- | --- | --- | --- |
| `DEFAULT_RETRYABLE_STATUS_CODES` | `readonly number[]` | `[408, 425, 429, 500, 502, 503, 504]` | Default HTTP status codes considered transiently retryable. |
| `IDEMPOTENT_HTTP_METHODS` | `ReadonlySet<HttpMethod>` | `Set(["GET", "HEAD", "OPTIONS", "PUT", "DELETE"])` | HTTP verbs safe to retry automatically without an `Idempotency-Key`. |

### Interfaces

#### `NormalizedRetryPolicy`

Fully resolved retry policy returned by `normalizeRetryPolicy`.

| Property | Type | Value when `policy === false` | Value when `policy === undefined` |
| --- | --- | --- | --- |
| `maxRetries` | `number` | `0` | `2` (floored, non-negative) |
| `baseDelayMs` | `number` | `0` | `200` (non-negative) |
| `maxDelayMs` | `number` | `0` | `5000` (non-negative) |
| `jitter` | `boolean` | `false` | `true` |
| `retryableStatusCodes` | `readonly number[]` | `[]` | `DEFAULT_RETRYABLE_STATUS_CODES` |
| `respectRetryAfter` | `boolean` | `false` | `true` |
| `retryNonIdempotent` | `boolean` | `false` | `false` |
| `shouldRetry` | `RetryPolicyOptions["shouldRetry"]` | `undefined` | `undefined` |

### Functions

| Function | Signature | Returns | Behavior & Edge Cases |
| --- | --- | --- | --- |
| `parseRetryAfterMs` | `(headerValue: string \| null \| undefined, now?: Temporal.Instant)` | `number \| null` | Parses delta-seconds (`/^\d+$/`) or RFC 9110 IMF-fixdate (e.g., `"Wed, 21 Oct 2026 07:28:00 GMT"`) using `Temporal.PlainDateTime.from(..., { overflow: "reject" }).toZonedDateTime("UTC").toInstant()`. `now` defaults to `Temporal.Now.instant()`. Past dates clamp to `0`; blank strings, unrecognized formats, or invalid calendar dates return `null`. |
| `normalizeRetryPolicy` | `(policy: RetryPolicyOptions \| false \| undefined)` | `NormalizedRetryPolicy` | Converts optional or disabled retry options into concrete finite values. Non-finite or negative numeric inputs are clamped safely (`maxRetries` is floored). |
| `isMethodRetrySafe` | `(method: HttpMethod, idempotencyKey?: string, retryNonIdempotent?: boolean)` | `boolean` | `retryNonIdempotent` defaults to `false`. Returns `true` if `retryNonIdempotent` is `true`, if `method` is in `IDEMPOTENT_HTTP_METHODS`, or if `idempotencyKey` is a string with non-whitespace characters (`idempotencyKey.trim().length > 0`). |
| `computeBackoffDelayMs` | `(attempt: number, policy: Pick<NormalizedRetryPolicy, "baseDelayMs" \| "maxDelayMs" \| "jitter">, randomFn?: () => number)` | `number` | `randomFn` defaults to `Math.random`. Computes `exponential = Math.min(safeMax, safeBase * Math.pow(2, safeAttempt))`. Without jitter returns `exponential`. With jitter returns `Math.round(exponential * (0.5 + randomFn() * 0.5))` (equal jitter: 50%–100%). |
| `shouldRetryAttempt` | `(params: { readonly policy: NormalizedRetryPolicy; readonly method: HttpMethod; readonly attempt: number; readonly idempotencyKey?: string \| undefined; readonly response?: Response \| undefined; readonly error?: unknown; readonly userAborted?: boolean \| undefined })` | `boolean` | Returns `false` if `userAborted` is truthy or `attempt >= policy.maxRetries`. If `policy.shouldRetry` is defined, its return value directly decides the outcome (bypassing `isMethodRetrySafe` and `retryableStatusCodes`). Otherwise requires `isMethodRetrySafe(...)`; if `response` is present checks `policy.retryableStatusCodes.includes(response.status)`, else returns `error !== undefined`. |

> **Note:** Inside `HttpClient`, `Retry-After` delays are capped at `policy.maxDelayMs` (`Math.min(policy.maxDelayMs, retryAfter)`). Non-replayable `ReadableStream` bodies are never retried even when `shouldRetryAttempt` would return `true`.

---

## Examples

### 1. Parsing `Retry-After` Headers with TC39 `Temporal`

```ts
import { parseRetryAfterMs } from "@co-company/http/retry";

const now = Temporal.Instant.from("2026-10-21T07:27:00Z");

// Delta-seconds header
const deltaMs = parseRetryAfterMs("12", now); // 12_000

// RFC 9110 IMF-fixdate header (60 seconds in the future)
const dateMs = parseRetryAfterMs("Wed, 21 Oct 2026 07:28:00 GMT", now); // 60_000

// Past timestamp clamps cleanly to 0
const pastMs = parseRetryAfterMs("Wed, 21 Oct 2026 07:26:00 GMT", now); // 0

// Invalid format returns null
const invalidMs = parseRetryAfterMs("not-a-header", now); // null

console.log({ deltaMs, dateMs, pastMs, invalidMs });
```

### 2. Customizing Retry Policy in `HttpClient`

```ts
import { createHttpClient } from "@co-company/http/client";
import { DEFAULT_RETRYABLE_STATUS_CODES } from "@co-company/http/retry";

const client = createHttpClient({
    baseUrl: "https://api.example.com",
    retry: {
        maxRetries: 4,
        baseDelayMs: 250,
        maxDelayMs: 8_000,
        jitter: true,
        // Extend default retryable statuses with 418 for a custom gateway convention
        retryableStatusCodes: [...DEFAULT_RETRYABLE_STATUS_CODES, 418],
        respectRetryAfter: true,
    },
});

// Safe to retry POST because an Idempotency-Key is supplied
await client.post(
    "/transfers",
    { amountCents: 5_000 },
    { idempotencyKey: "tx-20261231-01" },
);

// Disable retries completely for a single latency-sensitive call
await client.get("/health/live", { retry: false });
```

### 3. Deterministic Backoff & Policy Simulation in Unit Tests

```ts
import {
    computeBackoffDelayMs,
    isMethodRetrySafe,
    normalizeRetryPolicy,
    shouldRetryAttempt,
} from "@co-company/http/retry";

const policy = normalizeRetryPolicy({
    maxRetries: 3,
    baseDelayMs: 200,
    maxDelayMs: 1_000,
    jitter: true,
});

// Deterministic midpoint equal jitter (randomFn = () => 0.5 -> 75% of capped exponential)
const delays = [0, 1, 2].map((attempt) =>
    computeBackoffDelayMs(attempt, policy, () => 0.5),
);
console.log("Simulated delays (ms):", delays); // [150, 300, 600]

console.log("POST without key:", isMethodRetrySafe("POST")); // false
console.log("POST with key:", isMethodRetrySafe("POST", "idem-123")); // true
console.log("PUT without key:", isMethodRetrySafe("PUT")); // true

const retry503 = shouldRetryAttempt({
    policy,
    method: "GET",
    attempt: 0,
    response: new Response(null, { status: 503 }),
});
console.log("Should retry GET 503:", retry503); // true
```

### 4. Overriding Default Rules with `shouldRetry`

```ts
import { isHttpTimeoutError } from "@co-company/http/errors";
import { normalizeRetryPolicy, shouldRetryAttempt } from "@co-company/http/retry";

const policy = normalizeRetryPolicy({
    maxRetries: 2,
    shouldRetry: ({ method, response, error, idempotencyKey }) => {
        // Retry 409 Conflict only when caller sent an Idempotency-Key
        if (response?.status === 409 && idempotencyKey) {
            return true;
        }
        // Retry GET timeouts, fail fast on everything else
        return method === "GET" && isHttpTimeoutError(error);
    },
});

const result = shouldRetryAttempt({
    policy,
    method: "POST",
    attempt: 0,
    idempotencyKey: "order-77",
    response: new Response(null, { status: 409 }),
});
console.log("Retry 409 with idempotencyKey:", result); // true
```
