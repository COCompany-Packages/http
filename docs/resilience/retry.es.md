> **Idioma:** [English](./retry.md) | **Español** · [README del paquete](../../README.es.md)

# Políticas de Reintento y Backoff (`@co-company/http/retry`)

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

## Descripción General y Cuándo Usarlo

`@co-company/http/retry` implementa el motor de reintentos consciente de la idempotencia utilizado internamente por `HttpClient`. Está construido con parseo puro de TC39 `Temporal` para cabeceras RFC 9110 `Retry-After` y parámetros deterministas (`now`, `randomFn`) para facilitar las pruebas unitarias.

Usa este subpath directamente cuando necesites:

- Inspeccionar o extender `DEFAULT_RETRYABLE_STATUS_CODES` o `IDEMPOTENT_HTTP_METHODS`.
- Parsear cabeceras HTTP `Retry-After` (segundos delta o IMF-fixdate) a milisegundos sin usar `Date`.
- Normalizar, probar o simular decisiones de reintento y retardos de *backoff* fuera de `HttpClient` (por ejemplo, en colas de trabajos o tests).

---

## Referencia de API

### Constantes

| Símbolo | Tipo | Valor Exacto | Descripción |
| --- | --- | --- | --- |
| `DEFAULT_RETRYABLE_STATUS_CODES` | `readonly number[]` | `[408, 425, 429, 500, 502, 503, 504]` | Códigos de estado HTTP considerados reintentables por defecto. |
| `IDEMPOTENT_HTTP_METHODS` | `ReadonlySet<HttpMethod>` | `Set(["GET", "HEAD", "OPTIONS", "PUT", "DELETE"])` | Verbos HTTP seguros para reintentar automáticamente sin `Idempotency-Key`. |

### Interfaces

#### `NormalizedRetryPolicy`

Política de reintentos completamente resuelta devuelta por `normalizeRetryPolicy`.

| Propiedad | Tipo | Valor cuando `policy === false` | Valor cuando `policy === undefined` |
| --- | --- | --- | --- |
| `maxRetries` | `number` | `0` | `2` (redondeado hacia abajo, no negativo) |
| `baseDelayMs` | `number` | `0` | `200` (no negativo) |
| `maxDelayMs` | `number` | `0` | `5000` (no negativo) |
| `jitter` | `boolean` | `false` | `true` |
| `retryableStatusCodes` | `readonly number[]` | `[]` | `DEFAULT_RETRYABLE_STATUS_CODES` |
| `respectRetryAfter` | `boolean` | `false` | `true` |
| `retryNonIdempotent` | `boolean` | `false` | `false` |
| `shouldRetry` | `RetryPolicyOptions["shouldRetry"]` | `undefined` | `undefined` |

### Funciones

| Función | Firma | Retorno | Comportamiento y Casos Límite |
| --- | --- | --- | --- |
| `parseRetryAfterMs` | `(headerValue: string \| null \| undefined, now?: Temporal.Instant)` | `number \| null` | Parsea segundos delta (`/^\d+$/`) o fecha RFC 9110 IMF-fixdate (p. ej., `"Wed, 21 Oct 2026 07:28:00 GMT"`) con `Temporal.PlainDateTime.from(..., { overflow: "reject" }).toZonedDateTime("UTC").toInstant()`. `now` toma por defecto `Temporal.Now.instant()`. Fechas pasadas se limitan a `0`; cadenas vacías, formatos desconocidos o fechas inválidas devuelven `null`. |
| `normalizeRetryPolicy` | `(policy: RetryPolicyOptions \| false \| undefined)` | `NormalizedRetryPolicy` | Convierte opciones opcionales o deshabilitadas en valores finitos concretos. Los números negativos o no finitos se acotan de forma segura (`maxRetries` usa `Math.floor`). |
| `isMethodRetrySafe` | `(method: HttpMethod, idempotencyKey?: string, retryNonIdempotent?: boolean)` | `boolean` | `retryNonIdempotent` vale `false` por defecto. Devuelve `true` si `retryNonIdempotent` es `true`, si `method` está en `IDEMPOTENT_HTTP_METHODS`, o si `idempotencyKey` tiene contenido no vacío (`idempotencyKey.trim().length > 0`). |
| `computeBackoffDelayMs` | `(attempt: number, policy: Pick<NormalizedRetryPolicy, "baseDelayMs" \| "maxDelayMs" \| "jitter">, randomFn?: () => number)` | `number` | `randomFn` toma por defecto `Math.random`. Calcula `exponential = Math.min(safeMax, safeBase * Math.pow(2, safeAttempt))`. Sin *jitter* devuelve `exponential`. Con *jitter* devuelve `Math.round(exponential * (0.5 + randomFn() * 0.5))` (*jitter* igual: 50%–100%). |
| `shouldRetryAttempt` | `(params: { readonly policy: NormalizedRetryPolicy; readonly method: HttpMethod; readonly attempt: number; readonly idempotencyKey?: string \| undefined; readonly response?: Response \| undefined; readonly error?: unknown; readonly userAborted?: boolean \| undefined })` | `boolean` | Devuelve `false` si `userAborted` es verdadero o `attempt >= policy.maxRetries`. Si `policy.shouldRetry` está definido, su resultado decide directamente (omitiendo `isMethodRetrySafe` y `retryableStatusCodes`). En caso contrario exige `isMethodRetrySafe(...)`; si hay `response` verifica `policy.retryableStatusCodes.includes(response.status)`, o si no devuelve `error !== undefined`. |

> **Nota:** Dentro de `HttpClient`, los retardos obtenidos de `Retry-After` se limitan a `policy.maxDelayMs` (`Math.min(policy.maxDelayMs, retryAfter)`). Los cuerpos `ReadableStream` no repetibles nunca se reintentan aunque `shouldRetryAttempt` devolviera `true`.

---

## Ejemplos

### 1. Parseo de Cabeceras `Retry-After` con TC39 `Temporal`

```ts
import { parseRetryAfterMs } from "@co-company/http/retry";

const now = Temporal.Instant.from("2026-10-21T07:27:00Z");

// Cabecera en segundos delta
const deltaMs = parseRetryAfterMs("12", now); // 12_000

// Cabecera RFC 9110 IMF-fixdate (60 segundos en el futuro)
const dateMs = parseRetryAfterMs("Wed, 21 Oct 2026 07:28:00 GMT", now); // 60_000

// Una fecha pasada se acota a 0
const pastMs = parseRetryAfterMs("Wed, 21 Oct 2026 07:26:00 GMT", now); // 0

// Un formato inválido devuelve null
const invalidMs = parseRetryAfterMs("not-a-header", now); // null

console.log({ deltaMs, dateMs, pastMs, invalidMs });
```

### 2. Personalización de la Política de Reintentos en `HttpClient`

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
        // Extiende los códigos reintentables por defecto con 418
        retryableStatusCodes: [...DEFAULT_RETRYABLE_STATUS_CODES, 418],
        respectRetryAfter: true,
    },
});

// Seguro reintentar POST porque se envía una Idempotency-Key
await client.post(
    "/transfers",
    { amountCents: 5_000 },
    { idempotencyKey: "tx-20261231-01" },
);

// Deshabilitar reintentos completamente en una petición sensible a la latencia
await client.get("/health/live", { retry: false });
```

### 3. Simulación Determinista de Backoff y Política en Pruebas Unitarias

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

// Jitter igual determinista en punto medio (randomFn = () => 0.5 -> 75% del exponencial acotado)
const delays = [0, 1, 2].map((attempt) =>
    computeBackoffDelayMs(attempt, policy, () => 0.5),
);
console.log("Retardos simulados (ms):", delays); // [150, 300, 600]

console.log("POST sin clave:", isMethodRetrySafe("POST")); // false
console.log("POST con clave:", isMethodRetrySafe("POST", "idem-123")); // true
console.log("PUT sin clave:", isMethodRetrySafe("PUT")); // true

const retry503 = shouldRetryAttempt({
    policy,
    method: "GET",
    attempt: 0,
    response: new Response(null, { status: 503 }),
});
console.log("¿Reintentar GET 503?:", retry503); // true
```

### 4. Sobrescritura de Reglas por Defecto con `shouldRetry`

```ts
import { isHttpTimeoutError } from "@co-company/http/errors";
import { normalizeRetryPolicy, shouldRetryAttempt } from "@co-company/http/retry";

const policy = normalizeRetryPolicy({
    maxRetries: 2,
    shouldRetry: ({ method, response, error, idempotencyKey }) => {
        // Reintentar 409 Conflict solo si se proporcionó una Idempotency-Key
        if (response?.status === 409 && idempotencyKey) {
            return true;
        }
        // Reintentar timeouts de GET y fallar rápido en el resto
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
console.log("Reintentar 409 con idempotencyKey:", result); // true
```
