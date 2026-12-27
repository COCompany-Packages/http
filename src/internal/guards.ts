/**
 * Shared internal guards, regex helpers, and correlation ID generation.
 * Zero `node:*` imports and Temporal-only (zero legacy `Date`).
 */

/**
 * Returns `value` clamped to `[min, +Infinity)` when it is a finite number,
 * otherwise returns `Math.max(min, fallback)`.
 */
export function toFiniteMin(
    value: number | undefined,
    fallback: number,
    min: number,
): number {
    if (typeof value === "number" && Number.isFinite(value)) {
        return Math.max(min, value);
    }
    return Math.max(min, fallback);
}

/**
 * Normalizes an optional numeric option to a finite non-negative number (`>= 0`).
 */
export function toFiniteNonNegative(
    value: number | undefined,
    fallback: number,
): number {
    return toFiniteMin(value, fallback, 0);
}

/**
 * Normalizes an optional numeric option to a finite positive number (`>= min`, default `1`).
 */
export function toFinitePositive(
    value: number | undefined,
    fallback: number,
    min = 1,
): number {
    return toFiniteMin(value, fallback, min);
}

/**
 * Safely tests a `RegExp` against `value` without mutating or being affected by `lastIndex`.
 * For `/g` and `/y` regexes, resets `lastIndex` to `0` and restores the caller's original `lastIndex`.
 */
export function testRegexSafely(pattern: RegExp, value: string): boolean {
    if (!pattern.global && !pattern.sticky) {
        return pattern.test(value);
    }
    const previousLastIndex = pattern.lastIndex;
    try {
        pattern.lastIndex = 0;
        return pattern.test(value);
    } finally {
        pattern.lastIndex = previousLastIndex;
    }
}

/**
 * Generates a correlation ID using `crypto.randomUUID()`, falling back to
 * `crypto.getRandomValues()` (UUID v4), and finally a Temporal-seeded string.
 */
export function generateCorrelationId(): string {
    if (typeof crypto !== "undefined") {
        if (typeof crypto.randomUUID === "function") {
            return crypto.randomUUID();
        }
        if (typeof crypto.getRandomValues === "function") {
            const bytes = new Uint8Array(16);
            crypto.getRandomValues(bytes);
            bytes[6] = (bytes[6]! & 0x0f) | 0x40;
            bytes[8] = (bytes[8]! & 0x3f) | 0x80;
            const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
            return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
        }
    }
    const ts = Temporal.Now.instant().epochNanoseconds.toString(36);
    const rand = Math.random().toString(36).slice(2, 12);
    return `req-${ts}-${rand}`;
}
