/**
 * Shared case-insensitive header utilities for plain `Record<string, string>` maps.
 */

export function findHeaderKey(
    headers: Readonly<Record<string, string>>,
    name: string,
): string | undefined {
    const lower = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === lower) {
            return key;
        }
    }
    return undefined;
}

export function hasHeader(
    headers: Readonly<Record<string, string>>,
    name: string,
): boolean {
    return findHeaderKey(headers, name) !== undefined;
}

export function getHeader(
    headers: Readonly<Record<string, string>>,
    name: string,
): string | undefined {
    const key = findHeaderKey(headers, name);
    return key !== undefined ? headers[key] : undefined;
}

export function deleteHeader(
    headers: Record<string, string>,
    name: string,
): boolean {
    const lower = name.toLowerCase();
    let deleted = false;
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === lower) {
            delete headers[key];
            deleted = true;
        }
    }
    return deleted;
}

export function setHeader(
    headers: Record<string, string>,
    name: string,
    value: string,
): void {
    deleteHeader(headers, name);
    headers[name] = value;
}

export function setHeaderIfAbsent(
    headers: Record<string, string>,
    name: string,
    value: string,
): void {
    if (!hasHeader(headers, name)) {
        headers[name] = value;
    }
}

export function mergeHeadersCaseInsensitive(
    base: Readonly<Record<string, string>> | undefined,
    overrides: Readonly<Record<string, string | undefined>> | undefined,
): Record<string, string> {
    const merged: Record<string, string> = {};
    if (base) {
        for (const [k, v] of Object.entries(base)) {
            if (v !== undefined) {
                setHeader(merged, k, v);
            }
        }
    }
    if (overrides) {
        for (const [k, v] of Object.entries(overrides)) {
            if (v === undefined) {
                deleteHeader(merged, k);
            } else {
                setHeader(merged, k, v);
            }
        }
    }
    return merged;
}
