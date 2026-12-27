import { toFiniteNonNegative } from "../internal/guards.js";
import type { HttpMethod, RetryPolicyOptions } from "../types/index.js";

export const DEFAULT_RETRYABLE_STATUS_CODES: readonly number[] = [
    408, 425, 429, 500, 502, 503, 504,
];

export const IDEMPOTENT_HTTP_METHODS: ReadonlySet<HttpMethod> = new Set([
    "GET",
    "HEAD",
    "OPTIONS",
    "PUT",
    "DELETE",
]);

const HTTP_MONTHS: Readonly<Record<string, number>> = {
    Jan: 1,
    Feb: 2,
    Mar: 3,
    Apr: 4,
    May: 5,
    Jun: 6,
    Jul: 7,
    Aug: 8,
    Sep: 9,
    Oct: 10,
    Nov: 11,
    Dec: 12,
};

/**
 * Parses an HTTP `Retry-After` header (delta-seconds or RFC 9110 IMF-fixdate)
 * into a non-negative delay in milliseconds using pure TC39 `Temporal` (zero `Date`).
 */
export function parseRetryAfterMs(
    headerValue: string | null | undefined,
    now: Temporal.Instant = Temporal.Now.instant(),
): number | null {
    const trimmed = headerValue?.trim();
    if (!trimmed) {
        return null;
    }

    if (/^\d+$/.test(trimmed)) {
        const seconds = Number.parseInt(trimmed, 10);
        return Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : null;
    }

    // IMF-fixdate format: "Wed, 21 Oct 2026 07:28:00 GMT"
    const match =
        /^[A-Za-z]{3},\s+(\d{2})\s+([A-Za-z]{3})\s+(\d{4})\s+(\d{2}):(\d{2}):(\d{2})\s+GMT$/.exec(
            trimmed,
        );
    if (!match) {
        return null;
    }

    const day = Number.parseInt(match[1]!, 10);
    const month = HTTP_MONTHS[match[2]!];
    const year = Number.parseInt(match[3]!, 10);
    const hour = Number.parseInt(match[4]!, 10);
    const minute = Number.parseInt(match[5]!, 10);
    const second = Number.parseInt(match[6]!, 10);
    if (!month) {
        return null;
    }

    try {
        const target = Temporal.PlainDateTime.from(
            {
                year,
                month,
                day,
                hour,
                minute,
                second,
            },
            { overflow: "reject" },
        )
            .toZonedDateTime("UTC")
            .toInstant();
        return Math.max(0, target.epochMilliseconds - now.epochMilliseconds);
    } catch {
        return null;
    }
}

export interface NormalizedRetryPolicy {
    readonly maxRetries: number;
    readonly baseDelayMs: number;
    readonly maxDelayMs: number;
    readonly jitter: boolean;
    readonly retryableStatusCodes: readonly number[];
    readonly respectRetryAfter: boolean;
    readonly retryNonIdempotent: boolean;
    readonly shouldRetry?: RetryPolicyOptions["shouldRetry"];
}

export function normalizeRetryPolicy(
    policy: RetryPolicyOptions | false | undefined,
): NormalizedRetryPolicy {
    if (policy === false) {
        return {
            maxRetries: 0,
            baseDelayMs: 0,
            maxDelayMs: 0,
            jitter: false,
            retryableStatusCodes: [],
            respectRetryAfter: false,
            retryNonIdempotent: false,
        };
    }
    return {
        maxRetries: Math.floor(toFiniteNonNegative(policy?.maxRetries, 2)),
        baseDelayMs: toFiniteNonNegative(policy?.baseDelayMs, 200),
        maxDelayMs: toFiniteNonNegative(policy?.maxDelayMs, 5000),
        jitter: policy?.jitter ?? true,
        retryableStatusCodes: policy?.retryableStatusCodes ?? DEFAULT_RETRYABLE_STATUS_CODES,
        respectRetryAfter: policy?.respectRetryAfter ?? true,
        retryNonIdempotent: policy?.retryNonIdempotent ?? false,
        shouldRetry: policy?.shouldRetry,
    };
}

export function isMethodRetrySafe(
    method: HttpMethod,
    idempotencyKey?: string,
    retryNonIdempotent = false,
): boolean {
    if (retryNonIdempotent) {
        return true;
    }
    if (IDEMPOTENT_HTTP_METHODS.has(method)) {
        return true;
    }
    return typeof idempotencyKey === "string" && idempotencyKey.trim().length > 0;
}

/**
 * Computes exponential backoff delay with optional equal jitter (50%–100% of delay).
 */
export function computeBackoffDelayMs(
    attempt: number,
    policy: Pick<NormalizedRetryPolicy, "baseDelayMs" | "maxDelayMs" | "jitter">,
    randomFn: () => number = Math.random,
): number {
    const safeBase = toFiniteNonNegative(policy.baseDelayMs, 0);
    const safeMax = toFiniteNonNegative(policy.maxDelayMs, 0);
    const safeAttempt = toFiniteNonNegative(attempt, 0);
    const exponential = Math.min(safeMax, safeBase * Math.pow(2, safeAttempt));
    if (!policy.jitter) {
        return exponential;
    }
    return Math.round(exponential * (0.5 + randomFn() * 0.5));
}

export function shouldRetryAttempt(params: {
    readonly policy: NormalizedRetryPolicy;
    readonly method: HttpMethod;
    readonly attempt: number;
    readonly idempotencyKey?: string | undefined;
    readonly response?: Response | undefined;
    readonly error?: unknown;
    readonly userAborted?: boolean | undefined;
}): boolean {
    const { policy, method, attempt, idempotencyKey, response, error, userAborted } = params;
    if (userAborted || attempt >= policy.maxRetries) {
        return false;
    }
    if (policy.shouldRetry) {
        return policy.shouldRetry({
            method,
            attempt,
            maxRetries: policy.maxRetries,
            response,
            error,
            idempotencyKey,
        });
    }
    if (!isMethodRetrySafe(method, idempotencyKey, policy.retryNonIdempotent)) {
        return false;
    }
    if (response) {
        return policy.retryableStatusCodes.includes(response.status);
    }
    return error !== undefined;
}
