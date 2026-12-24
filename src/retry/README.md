# Políticas de Reintento y Backoff (`src/retry`)

Subpath de importación: `@co-company/http/retry` (también re-exportado desde `@co-company/http`).

Este módulo implementa la lógica de reintentos conscientes de idempotencia, cálculo de backoff exponencial con jitter y parseo de la cabecera HTTP `Retry-After` usando exclusivamente TC39 `Temporal` (cero uso de `Date`).

---

## Constantes exportadas

### `DEFAULT_RETRYABLE_STATUS_CODES`

Arreglo inmutable (`readonly number[]`) con los códigos HTTP transitorios elegibles para reintento por defecto:

```ts
[408, 425, 429, 500, 502, 503, 504]
```

### `IDEMPOTENT_HTTP_METHODS`

Conjunto inmutable (`ReadonlySet<HttpMethod>`) con los métodos HTTP seguros para reintentar sin requerir `Idempotency-Key`:

```ts
new Set(["GET", "HEAD", "OPTIONS", "PUT", "DELETE"])
```

> Los métodos no idempotentes (`POST` y `PATCH`) solo se reintentan automáticamente si la petición incluye un `idempotencyKey` no vacío o si se configura explícitamente `retryNonIdempotent: true`.

---

## Interfaz exportada

### `NormalizedRetryPolicy`

Representación normalizada y completa de una política de reintentos (sin campos opcionales ambiguos) devuelta por `normalizeRetryPolicy`.

| Nombre | Tipo | Por defecto (cuando `policy = undefined`) | Qué hace |
| --- | --- | --- | --- |
| `maxRetries` | `number` | `2` (`0` si `policy === false`) | Cantidad máxima de reintentos adicionales después del intento inicial. |
| `baseDelayMs` | `number` | `200` (`0` si `policy === false`) | Retardo base en milisegundos para el cálculo exponencial. |
| `maxDelayMs` | `number` | `5000` (`0` si `policy === false`) | Límite superior en milisegundos para el retardo entre intentos y para `Retry-After`. |
| `jitter` | `boolean` | `true` (`false` si `policy === false`) | Activa jitter entre el 50 % y el 100 % del retardo exponencial para dispersar reintentos simultáneos. |
| `retryableStatusCodes` | `readonly number[]` | `DEFAULT_RETRYABLE_STATUS_CODES` (`[]` si `policy === false`) | Códigos HTTP que activan reintento automático. |
| `respectRetryAfter` | `boolean` | `true` (`false` si `policy === false`) | Indica si debe respetarse la cabecera `Retry-After` del servidor (acotada a `maxDelayMs`). |
| `retryNonIdempotent` | `boolean` | `false` | Permite reintentar `POST`/`PATCH` incluso sin `Idempotency-Key`. |
| `shouldRetry` | `RetryPolicyOptions["shouldRetry"]` | `undefined` | Predicado personalizado que reemplaza la evaluación estándar cuando está presente. |

---

## Funciones exportadas

### `parseRetryAfterMs(headerValue, now?)`

Parsea el valor de la cabecera HTTP `Retry-After` tanto en formato **delta-seconds** (entero no negativo, ej. `"120"`) como en formato **RFC 9110 IMF-fixdate** (ej. `"Wed, 21 Oct 2026 07:28:00 GMT"`) y devuelve la espera en milisegundos (`>= 0`) utilizando `Temporal.PlainDateTime` y `Temporal.Instant`. Devuelve `null` si el valor es nulo, vacío o inválido.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `headerValue` | `string \| null \| undefined` | *(requerido)* | Valor crudo de la cabecera HTTP `Retry-After`. |
| `now` | `Temporal.Instant` | `Temporal.Now.instant()` | Instante de referencia usado para calcular la diferencia cuando el valor es una fecha HTTP IMF-fixdate. |

**Retorno:** `number | null`.

---

### `normalizeRetryPolicy(policy)`

Convierte una entrada `RetryPolicyOptions | false | undefined` en una `NormalizedRetryPolicy` lista para ejecución, garantizando valores no negativos (`Math.max(0, ...)`). Si `policy === false`, desactiva por completo los reintentos (`maxRetries: 0`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `policy` | `RetryPolicyOptions \| false \| undefined` | *(requerido)* | Configuración de reintento del cliente o de la petición, o `false` para deshabilitar reintentos. |

**Retorno:** `NormalizedRetryPolicy`.

---

### `isMethodRetrySafe(method, idempotencyKey?, retryNonIdempotent?)`

Determina si un método HTTP es seguro para reintentar:
1. Devuelve `true` si `retryNonIdempotent` es `true`.
2. Devuelve `true` si `method` pertenece a `IDEMPOTENT_HTTP_METHODS`.
3. Devuelve `true` si `idempotencyKey` es un `string` no vacío tras `.trim()`.
4. En cualquier otro caso devuelve `false`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `method` | `HttpMethod` | *(requerido)* | Método HTTP de la petición. |
| `idempotencyKey` | `string \| undefined` | `undefined` | Clave de idempotencia asociada a la petición. |
| `retryNonIdempotent` | `boolean` | `false` | Permite forzar reintentos en métodos no idempotentes sin clave de idempotencia. |

**Retorno:** `boolean`.

---

### `computeBackoffDelayMs(attempt, policy, randomFn?)`

Calcula el retardo en milisegundos para un reintento usando backoff exponencial con límite superior y jitter opcional:
- Base exponencial: `exponential = Math.min(policy.maxDelayMs, policy.baseDelayMs * Math.pow(2, attempt))`
- Sin jitter (`policy.jitter === false`): devuelve `exponential`.
- Con jitter (`policy.jitter === true`): devuelve `Math.round(exponential * (0.5 + randomFn() * 0.5))` (rango entre 50 % y 100 % de `exponential`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `attempt` | `number` | *(requerido)* | Índice base-0 del intento fallido (`0` para el primer reintento, `1` para el segundo, etc.). |
| `policy` | `Pick<NormalizedRetryPolicy, "baseDelayMs" \| "maxDelayMs" \| "jitter">` | *(requerido)* | Parámetros de cálculo de retardo y jitter. |
| `randomFn` | `() => number` | `Math.random` | Generador aleatorio en `[0, 1)` inyectable para pruebas determinísticas. |

**Retorno:** `number` (milisegundos).

---

### `shouldRetryAttempt(params)`

Decide si un intento fallido debe reintentarse:
1. Si `userAborted` es `true` o `attempt >= policy.maxRetries`, devuelve `false`.
2. Si `policy.shouldRetry` está definido, delega la decisión en ese predicado personalizado.
3. Si `isMethodRetrySafe(method, idempotencyKey, policy.retryNonIdempotent)` es `false`, devuelve `false`.
4. Si existe `response`, devuelve `policy.retryableStatusCodes.includes(response.status)`.
5. Si no hubo respuesta HTTP, devuelve `error !== undefined`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `params.policy` | `NormalizedRetryPolicy` | *(requerido)* | Política normalizada de reintentos. |
| `params.method` | `HttpMethod` | *(requerido)* | Método HTTP del intento fallido. |
| `params.attempt` | `number` | *(requerido)* | Índice base-0 del intento recién ejecutado. |
| `params.idempotencyKey` | `string \| undefined` | `undefined` | Clave de idempotencia de la petición. |
| `params.response` | `Response \| undefined` | `undefined` | Respuesta Fetch recibida (cuando el servidor respondió con un error HTTP). |
| `params.error` | `unknown` | `undefined` | Error lanzado (cuando ocurrió un fallo de red o timeout). |
| `params.userAborted` | `boolean \| undefined` | `undefined` | Si es `true`, impide cualquier reintento porque el usuario canceló la operación. |

**Retorno:** `boolean`.

---

## Ejemplo práctico completo

```ts
import { createHttpClient } from "@co-company/http/client";
import {
    DEFAULT_RETRYABLE_STATUS_CODES,
    computeBackoffDelayMs,
    isMethodRetrySafe,
    normalizeRetryPolicy,
    parseRetryAfterMs,
    shouldRetryAttempt,
} from "@co-company/http/retry";

// 1. Normalizar una política con backoff exponencial, jitter y Retry-After
const policy = normalizeRetryPolicy({
    maxRetries: 3, // Hasta 3 reintentos tras el intento inicial (4 ejecuciones totales)
    baseDelayMs: 250, // Intento 0 -> 250ms, intento 1 -> 500ms, intento 2 -> 1000ms
    maxDelayMs: 3_000, // Tope máximo de espera (también acota Retry-After)
    jitter: true, // Aplica factor aleatorio en [0.5, 1.0] para evitar thundering herd
    retryableStatusCodes: [...DEFAULT_RETRYABLE_STATUS_CODES, 509], // Códigos HTTP reintentables
    respectRetryAfter: true, // Usa Retry-After del servidor cuando está presente
    retryNonIdempotent: false, // Bloquea reintentos en POST/PATCH salvo que haya Idempotency-Key
});

// 2. Comprobar seguridad por método e idempotencia
const canRetryPostWithoutKey = isMethodRetrySafe("POST"); // false
const canRetryPostWithKey = isMethodRetrySafe("POST", "payment-idem-991"); // true

// 3. Calcular retardos con generador determinístico (por ejemplo en tests)
const delay0 = computeBackoffDelayMs(0, policy, () => 0.5); // Math.round(250 * 0.75) = 188ms
const delay1 = computeBackoffDelayMs(1, policy, () => 1.0); // Math.round(500 * 1.0)  = 500ms

// 4. Parsear Retry-After en segundos o IMF-fixdate usando TC39 Temporal
const now = Temporal.Instant.from("2026-10-21T07:27:30Z");
const fromSeconds = parseRetryAfterMs("15", now); // 15000ms
const fromHttpDate = parseRetryAfterMs("Wed, 21 Oct 2026 07:28:00 GMT", now); // 30000ms

// 5. Evaluar un intento fallido con shouldRetryAttempt
const fake503 = new Response("Service Unavailable", { status: 503 });
const retryDecision = shouldRetryAttempt({
    policy,
    method: "POST",
    attempt: 0,
    idempotencyKey: "payment-idem-991",
    response: fake503,
    userAborted: false,
});

console.info({
    canRetryPostWithoutKey,
    canRetryPostWithKey,
    delay0,
    delay1,
    fromSeconds,
    fromHttpDate,
    retryDecision,
});

// 6. Uso directo dentro de createHttpClient con predicado personalizado shouldRetry
const client = createHttpClient({
    baseUrl: "https://api.cocompany.com",
    retry: {
        maxRetries: 3,
        baseDelayMs: 200,
        maxDelayMs: 4_000,
        jitter: true,
        shouldRetry: ({ method, attempt, response, idempotencyKey }) => {
            if (response?.status === 429) return true;
            return isMethodRetrySafe(method, idempotencyKey) && attempt < 2;
        },
    },
});
```
