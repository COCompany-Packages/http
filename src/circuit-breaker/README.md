# Circuit Breaker (`src/circuit-breaker`)

Subpath de importación: `@co-company/http/circuit-breaker` (también re-exportado desde `@co-company/http`).

Este módulo implementa un **Circuit Breaker** de tres estados (`closed`, `open`, `half-open`) construido exclusivamente sobre la API TC39 `Temporal` (sin uso de `Date`), con soporte para:

- Reglas globales por defecto, sobreescrituras por host (`perHost`) y sobreescrituras por ruta (`perRoute`).
- Ventana deslizante de conteo de fallos (`windowMs`).
- Enfriamiento (`cooldownMs`) antes de permitir sondas en `half-open`.
- Límite de sondas concurrentes y éxitos consecutivos para cerrar el circuito (`halfOpenMaxProbes`).
- Eventos observables (`onEvent`) e integración con loggers estructurados (`HttpLogger` / `@co-company/logger`).
- Reloj inyectable (`clock`) para pruebas determinísticas con `Temporal.Instant`.

## Máquina de estados

1. **`closed` (cerrado):** Estado normal. Las peticiones pasan. Cada fallo se registra dentro de la ventana deslizante `windowMs`. Si la cantidad de fallos en la ventana alcanza `failureThreshold`, el circuito pasa a `open` y guarda `openedAtMs`.
2. **`open` (abierto):** Las peticiones se rechazan inmediatamente (`allowed: false`) informando `retryAfterMs`. Cuando transcurren al menos `cooldownMs` milisegundos desde `openedAtMs`, la siguiente llamada a `beforeRequest` transiciona el circuito a `half-open` y deja pasar la primera sonda.
3. **`half-open` (semiabierto):** Permite hasta `halfOpenMaxProbes` sondas en vuelo simultáneas.
   - Si una sonda falla, el circuito vuelve inmediatamente a `open` reiniciando el `cooldownMs`.
   - Si `halfOpenSuccesses` alcanza `halfOpenMaxProbes`, el circuito vuelve a `closed` y limpia el historial de fallos.

### Precedencia de resolución de reglas y clave del bucket

Para cada `(url, method)`:
1. `perRoute` (primera coincidencia en orden de declaración: prefijo de `pathname` o subcadena de `url` si `pattern` es `string`, o `pattern.test(pathname) || pattern.test(url)` si es `RegExp`).
2. `perHost[host]` (donde `host` es `new URL(url).host`, o `"default"` si la URL no es absoluta).
3. Reglas globales por defecto de `CircuitBreakerOptions`.

La clave del bucket (`key`) se resuelve como:
- `keyResolver(url, method)` si está definido.
- Si hubo coincidencia en `perRoute`: `matchedRoute.key ?? "${host}:${String(matchedRoute.pattern)}"`.
- En caso contrario: `host`.

---

## Tipos e interfaces exportados

### `CircuitBreakerState`

Tipo unión con los tres estados posibles de un bucket del circuit breaker:

```ts
export type CircuitBreakerState = "closed" | "open" | "half-open";
```

### `CircuitBreakerRule`

Define los umbrales y tiempos de una política de circuit breaker.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `failureThreshold` | `number \| undefined` | `5` (mínimo efectivo `1`) | Número de fallos dentro de `windowMs` necesarios para abrir el circuito. |
| `windowMs` | `number \| undefined` | `30000` (mínimo efectivo `100`) | Duración en milisegundos de la ventana deslizante usada para contar fallos. |
| `cooldownMs` | `number \| undefined` | `15000` (mínimo efectivo `100`) | Tiempo en milisegundos que el circuito permanece en `open` antes de pasar a `half-open`. |
| `halfOpenMaxProbes` | `number \| undefined` | `2` (mínimo efectivo `1`) | Número máximo de sondas en vuelo y éxitos consecutivos en `half-open` requeridos para volver a `closed`. |

### `CircuitBreakerRouteConfig`

Asocia una regla específica de circuit breaker a un patrón de ruta o URL.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `pattern` | `string \| RegExp` | *(requerido)* | Prefijo de `pathname` (o subcadena de la URL) o expresión regular evaluada contra `pathname` y la URL completa. |
| `key` | `string \| undefined` | `"${host}:${String(pattern)}"` | Nombre explícito opcional para aislar o agrupar el bucket de esta ruta. |
| `rule` | `CircuitBreakerRule` | *(requerido)* | Regla de umbrales y tiempos aplicada cuando la ruta coincide. |

### `CircuitBreakerEvent`

Objeto de evento emitido a través del callback `onEvent` en cada transición, rechazo, fallo o sonda exitosa.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `type` | `"state_change" \| "rejected" \| "failure_recorded" \| "probe_succeeded"` | *(requerido)* | Tipo de evento ocurrido en el bucket. |
| `key` | `string` | *(requerido)* | Clave del bucket afectado. |
| `state` | `CircuitBreakerState` | *(requerido)* | Estado actual del bucket al emitirse el evento. |
| `previousState` | `CircuitBreakerState \| undefined` | `undefined` | Estado previo del bucket (presente en eventos `"state_change"`). |
| `failureCount` | `number` | *(requerido)* | Cantidad actual de fallos registrados dentro de la ventana deslizante. |
| `retryAfterMs` | `number \| undefined` | `undefined` | Milisegundos estimados antes de volver a intentar (presente en `"rejected"` y al abrir el circuito). |
| `timestamp` | `Temporal.Instant` | *(requerido)* | Instante exacto del evento obtenido desde `clock()`. |

### `CircuitBreakerOptions`

Configuración completa del `CircuitBreaker`. Extiende `CircuitBreakerRule`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `failureThreshold` | `number \| undefined` | `5` | Umbral global de fallos dentro de `windowMs` para abrir el circuito. |
| `windowMs` | `number \| undefined` | `30000` | Ventana deslizante global en milisegundos. |
| `cooldownMs` | `number \| undefined` | `15000` | Tiempo global de enfriamiento en estado `open` en milisegundos. |
| `halfOpenMaxProbes` | `number \| undefined` | `2` | Sondas permitidas y éxitos necesarios en `half-open` para cerrar el circuito. |
| `perHost` | `Readonly<Record<string, CircuitBreakerRule>> \| undefined` | `undefined` | Sobreescrituras de regla indexadas por `host` (por ejemplo `"api.partner.org"` o `"127.0.0.1:8080"`). |
| `perRoute` | `readonly CircuitBreakerRouteConfig[] \| undefined` | `undefined` | Sobreescrituras por ruta evaluadas en orden antes de `perHost` y de los valores por defecto. |
| `keyResolver` | `((url: string, method: HttpMethod) => string) \| undefined` | Por ruta o por `host` | Función personalizada para calcular la clave del bucket a partir de la URL y el método HTTP. |
| `isFailure` | `((outcome: { readonly status?: number \| undefined; readonly error?: unknown }) => boolean) \| undefined` | `status === 429 \|\| status >= 500 \|\| error !== undefined` | Predicado que determina si un código HTTP o error cuenta como fallo para el circuit breaker. |
| `clock` | `(() => Temporal.Instant) \| undefined` | `() => Temporal.Now.instant()` | Reloj inyectable basado en `Temporal.Instant` (ideal para tests determinísticos). |
| `onEvent` | `((event: CircuitBreakerEvent) => void) \| undefined` | `undefined` | Callback síncrono para métricas, trazas o alertas ante cambios de estado y rechazos. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Logger estructurado: registra `warn` al abrir o rechazar peticiones e `info` en otras transiciones de estado. |

### `CircuitBreakerSnapshot`

Instantánea inmutable del estado actual de un bucket devuelta por `getSnapshot(...)`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `key` | `string` | *(requerido)* | Clave del bucket consultado. |
| `state` | `CircuitBreakerState` | *(requerido)* | Estado actual (`"closed"`, `"open"` o `"half-open"`). |
| `failureCount` | `number` | *(requerido)* | Fallos vigentes dentro de la ventana deslizante tras purgar eventos expirados. |
| `openedAtMs` | `number \| null` | `null` | Marca de tiempo en epoch ms cuando el circuito se abrió (`null` si está cerrado). |
| `retryAfterMs` | `number` | `0` | Milisegundos restantes de cooldown si está `"open"`; `0` en los demás estados. |

---

## Clase y función exportadas

### `CircuitBreaker`

Clase principal que gestiona los buckets en memoria y el ciclo de vida de cada circuito.

#### `new CircuitBreaker(options?)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `CircuitBreakerOptions` | `{}` | Reglas globales, por host, por ruta, predicado de fallo, reloj, eventos y logger. |

#### `beforeRequest(url, method)`

Comprueba si una petición hacia `(url, method)` puede ejecutarse o debe ser rechazada inmediatamente. Gestiona la transición automática `open` → `half-open` cuando expira `cooldownMs` y controla el límite `halfOpenMaxProbes`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `url` | `string` | *(requerido)* | URL completa (o relativa) de la petición. |
| `method` | `HttpMethod` | *(requerido)* | Método HTTP de la petición. |

**Retorno:** `{ readonly allowed: true; readonly key: string } | { readonly allowed: false; readonly key: string; readonly retryAfterMs: number }`.

#### `recordOutcome(url, method, outcome)`

Registra el resultado de un intento (código de estado HTTP o error de red/timeout) y actualiza contadores y transiciones de estado (`closed` → `open`, `half-open` → `closed` o `half-open` → `open`).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `url` | `string` | *(requerido)* | URL de la petición ejecutada. |
| `method` | `HttpMethod` | *(requerido)* | Método HTTP ejecutado. |
| `outcome` | `{ readonly status?: number \| undefined; readonly error?: unknown }` | *(requerido)* | Resultado del intento: estado HTTP recibido o error lanzado. |

**Retorno:** `void`.

#### `getSnapshot(url, method?)`

Devuelve una instantánea actualizada del estado del bucket asociado a `(url, method)`, purgando fallos fuera de `windowMs`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `url` | `string` | *(requerido)* | URL para resolver la clave y regla del bucket. |
| `method` | `HttpMethod` | `"GET"` | Método HTTP usado por el `keyResolver` si existe. |

**Retorno:** `CircuitBreakerSnapshot`.

#### `reset(key?)`

Reinicia el estado del circuit breaker eliminando un bucket específico o todos los buckets almacenados.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `key` | `string \| undefined` | `undefined` | Clave del bucket a limpiar. Si se omite, se reinician todos los buckets. |

**Retorno:** `void`.

### `createCircuitBreaker(options?)`

Función fábrica que instancia y devuelve `new CircuitBreaker(options)`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `CircuitBreakerOptions \| undefined` | `{}` | Configuración completa del circuit breaker. |

**Retorno:** `CircuitBreaker`.

---

## Ejemplo práctico completo

```ts
import {
    createCircuitBreaker,
    type CircuitBreakerEvent,
} from "@co-company/http/circuit-breaker";
import { createHttpClient } from "@co-company/http/client";
import { isCircuitBreakerOpenError } from "@co-company/http/errors";

// Ejemplo con reloj determinístico o en producción con Temporal.Now.instant()
const breaker = createCircuitBreaker({
    // Umbral por defecto: 5 fallos dentro de 30s abren el circuito
    failureThreshold: 5,
    // Ventana deslizante en milisegundos (usa Temporal.Instant internamente)
    windowMs: 30_000,
    // Tiempo en estado OPEN antes de intentar recuperación en HALF-OPEN
    cooldownMs: 15_000,
    // Se requieren 2 sondas exitosas seguidas en HALF-OPEN para volver a CLOSED
    halfOpenMaxProbes: 2,

    // Reglas específicas por host (mayor prioridad que los valores por defecto)
    perHost: {
        "payments.partner.com": {
            failureThreshold: 3, // Más estricto para el proveedor de pagos
            windowMs: 20_000,
            cooldownMs: 10_000,
            halfOpenMaxProbes: 2,
        },
    },

    // Reglas por ruta (máxima prioridad; se evalúan en orden)
    perRoute: [
        {
            pattern: /^\/v1\/checkout/, // Aplica a cualquier endpoint bajo /v1/checkout
            key: "checkout-critical", // Clave de bucket compartida para checkout
            rule: {
                failureThreshold: 2, // Abre rápido tras 2 errores críticos
                windowMs: 15_000,
                cooldownMs: 20_000,
                halfOpenMaxProbes: 1,
            },
        },
    ],

    // Define qué resultados cuentan como fallo (por defecto: 429, >= 500 o error de transporte)
    isFailure: ({ status, error }) =>
        error !== undefined || status === 429 || (status !== undefined && status >= 500),

    // Reloj explícito basado en TC39 Temporal
    clock: () => Temporal.Now.instant(),

    // Observabilidad de transiciones y rechazos
    onEvent: (event: CircuitBreakerEvent) => {
        console.info(
            `[CB ${event.timestamp.toString()}] ${event.type} key=${event.key} state=${event.state} failures=${event.failureCount}`,
        );
    },

    // Logger compatible con @co-company/logger
    logger: console,
});

// Integración directa con HttpClient
const client = createHttpClient({
    baseUrl: "https://payments.partner.com",
    circuitBreaker: breaker,
});

try {
    await client.post("/v1/checkout/authorize", { amount: 100 });
} catch (error) {
    if (isCircuitBreakerOpenError(error)) {
        // Lectura de snapshot para telemetría o degradación controlada
        const snap = breaker.getSnapshot("https://payments.partner.com/v1/checkout/authorize", "POST");
        console.warn(
            `Circuito "${snap.key}" en estado ${snap.state}. Reintentar en ${snap.retryAfterMs}ms.`,
        );
    }
}
```
