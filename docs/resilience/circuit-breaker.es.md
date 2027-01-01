> **Idioma:** [English](./circuit-breaker.md) | **Español** · [README del paquete](../../README.es.md)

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

## Descripción General y Cuándo Usarlo

`CircuitBreaker` es un componente de resiliencia de tres estados (`closed` / `open` / `half-open`) impulsado por TC39 `Temporal`. Controla ventanas deslizantes de fallos por host o por ruta, rechaza tráfico de inmediato con `CircuitBreakerOpenError` cuando se supera el umbral y realiza sondas de recuperación seguras mediante tokens monótonos `generation` para evitar que respuestas tardías en vuelo corrompan transiciones más recientes.

Úsalo cuando necesites:

- Integrarte con APIs inestables o servicios de terceros sujetos a límite de tasa (`429` / `5xx` / timeouts / errores de red).
- Proteger rutas críticas de forma independiente respecto a otros endpoints del mismo host mediante `perRoute`.
- Compartir una única instancia de disyuntor entre varios clientes `HttpClient` (o inyectar un `clock` personalizado para pruebas deterministas).

```mermaid
stateDiagram-v2
    [*] --> closed
    closed --> open: fallos en windowMs >= failureThreshold
    open --> half_open: transcurrido >= cooldownMs (permite 1.ª sonda)
    half_open --> closed: halfOpenSuccesses >= halfOpenMaxProbes
    half_open --> open: cualquier fallo de sonda
```

---

## Precedencia de Reglas y Resolución de Clave

1. **Resolución de reglas**: Para cada par `(url, method)`, las reglas `perRoute` se evalúan en orden. Un `pattern` de tipo `string` coincide cuando `pathname.startsWith(pattern) || url.includes(pattern)`; un `RegExp` se evalúa de forma segura (preservando `lastIndex`) sobre `pathname` y luego sobre `url`. Cada propiedad numérica (`failureThreshold`, `windowMs`, `cooldownMs`, `halfOpenMaxProbes`) se resuelve individualmente según:
   `matchedRoute?.rule.<campo> ?? perHost?.[host]?.<campo> ?? default.<campo>`.
2. **Resolución de la clave del bucket**:
   - Si se proporciona `keyResolver`, se usa su valor devuelto.
   - Si coincidió una regla de `perRoute`, se usa `matchedRoute.key ?? "${host}:${String(matchedRoute.pattern)}"`.
   - En otro caso se usa `host` (o `"default"` si `new URL(url)` falla).
3. **Predicado de fallo por defecto**: Cuando `status !== undefined`, `status === 429 || status >= 500` cuenta como fallo. En caso contrario, `error !== undefined` cuenta como fallo.
4. **Seguridad ante concurrencia**:
   - Los tokens monótonos `generation` aseguran que resultados tardíos de una generación anterior no reinicien `openedAtMs` ni alteren un estado más reciente.
   - Mientras el circuito está `"open"`, los fallos tardíos se ignoran para no extender indefinidamente el enfriamiento.
   - Mientras está `"half-open"`, se admiten como máximo `halfOpenMaxProbes` sondas concurrentes; las sondas abortadas o sin resultado llaman a `releaseProbe(...)` para evitar bloqueos en `halfOpenInFlight`.

---

## Referencia de API

### Tipos e Interfaces Exportados

#### `CircuitBreakerState`

```ts
export type CircuitBreakerState = "closed" | "open" | "half-open";
```

#### `CircuitBreakerRule`

| Propiedad | Tipo | Por defecto | Restricción | Descripción |
| --- | --- | --- | --- | --- |
| `failureThreshold` | `number \| undefined` | `5` | Entero hacia abajo, mín. `1` | Fallos dentro de `windowMs` necesarios para abrir el circuito (`"open"`). |
| `windowMs` | `number \| undefined` | `30_000` | Mín. `100` | Ventana deslizante de conteo de fallos en milisegundos (TC39 `Temporal`). |
| `cooldownMs` | `number \| undefined` | `15_000` | Mín. `100` | Tiempo en `"open"` antes de pasar a `"half-open"`. |
| `halfOpenMaxProbes` | `number \| undefined` | `2` | Entero hacia abajo, mín. `1` | Máximo de sondas concurrentes y éxitos consecutivos requeridos en `"half-open"` para volver a `"closed"`. |

#### `CircuitBreakerRouteConfig`

| Propiedad | Tipo | Requerido | Descripción |
| --- | --- | --- | --- |
| `pattern` | `string \| RegExp` | Sí | Prefijo de texto (o subcadena de la URL completa) o `RegExp` evaluado sobre `pathname` / URL completa. |
| `key` | `string \| undefined` | No | Clave explícita del bucket del circuito (por defecto `${host}:${String(pattern)}`). |
| `rule` | `CircuitBreakerRule` | Sí | Regla de sobrescritura aplicada a las peticiones coincidentes. |

#### `CircuitBreakerEvent`

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `type` | `"state_change" \| "rejected" \| "failure_recorded" \| "probe_succeeded"` | Tipo de evento emitido a `onEvent` (y a `logger` para `state_change` / `rejected`). |
| `key` | `string` | Clave resuelta del bucket del circuito. |
| `state` | `CircuitBreakerState` | Estado actual del circuito al emitirse el evento. |
| `previousState` | `CircuitBreakerState \| undefined` | Estado anterior (presente en eventos `"state_change"`). |
| `failureCount` | `number` | Número de fallos vigentes dentro de la ventana deslizante. |
| `retryAfterMs` | `number \| undefined` | Enfriamiento restante en milisegundos (presente en rechazos y transiciones a `"open"`). |
| `timestamp` | `Temporal.Instant` | Marca temporal de `clock()` (`Temporal.Now.instant()` por defecto). |

#### `CircuitBreakerOptions`

Extiende `CircuitBreakerRule` con:

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `perHost` | `Readonly<Record<string, CircuitBreakerRule>> \| undefined` | `undefined` | Sobrescrituras por host indexadas por `URL.host` (p. ej., `"api.partner.org"` o `"127.0.0.1:8080"`). |
| `perRoute` | `readonly CircuitBreakerRouteConfig[] \| undefined` | `undefined` | Sobrescrituras ordenadas por ruta evaluadas antes que `perHost` y los valores por defecto. |
| `keyResolver` | `((url: string, method: HttpMethod) => string) \| undefined` | `undefined` | Resolvedor personalizado de clave del bucket. |
| `isFailure` | `((outcome: { readonly status?: number \| undefined; readonly error?: unknown }) => boolean) \| undefined` | `status === 429 \|\| status >= 500` o `error !== undefined` | Predicado personalizado que define qué respuestas o errores cuentan como fallo. |
| `clock` | `(() => Temporal.Instant) \| undefined` | `() => Temporal.Now.instant()` | Reloj opcional para pruebas unitarias deterministas. |
| `onEvent` | `((event: CircuitBreakerEvent) => void) \| undefined` | `undefined` | Callback observador invocado en cada evento emitido. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Logger estructurado que recibe `state_change` (`warn` para `"open"`, `info` en otros casos) y `rejected` (`warn`). |

#### `CircuitBreakerSnapshot`

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `key` | `string` | Clave resuelta del bucket. |
| `state` | `CircuitBreakerState` | Estado actual del bucket (`"closed"` si aún no existe). |
| `failureCount` | `number` | Fallos activos dentro de la ventana deslizante `windowMs`. |
| `openedAtMs` | `number \| null` | Milisegundos epoch en que se abrió el circuito, o `null` si está cerrado / sin uso. |
| `retryAfterMs` | `number` | Enfriamiento restante en milisegundos (`0` cuando no está `"open"`). |

### Clase y Fábrica

| Símbolo | Firma | Retorno | Descripción |
| --- | --- | --- | --- |
| `CircuitBreaker` | `new CircuitBreaker(options?: CircuitBreakerOptions)` | `CircuitBreaker` | Crea una instancia con estado del disyuntor. |
| `createCircuitBreaker` | `(options?: CircuitBreakerOptions)` | `CircuitBreaker` | Función fábrica que devuelve `new CircuitBreaker(options)`. |

### Métodos de `CircuitBreaker`

| Método | Firma | Retorno | Descripción |
| --- | --- | --- | --- |
| `beforeRequest` | `(url: string, method: HttpMethod)` | `{ readonly allowed: true; readonly key: string; readonly generation: number } \| { readonly allowed: false; readonly key: string; readonly retryAfterMs: number }` | Evalúa si una petición puede ejecutarse. Cambia `"open"` a `"half-open"` cuando se cumple `cooldownMs`. |
| `releaseProbe` | `(url: string, method: HttpMethod, generation?: number)` | `void` | Decrementa `halfOpenInFlight` cuando una sonda `"half-open"` se aborta o no genera resultado. Ignora tokens `generation` obsoletos. |
| `recordOutcome` | `(url: string, method: HttpMethod, outcome: { readonly status?: number \| undefined; readonly error?: unknown }, generation?: number)` | `void` | Registra un código de estado o error. Cierra el circuito tras `halfOpenMaxProbes` éxitos en `"half-open"`, o lo abre al alcanzar el umbral / fallar una sonda. Ignora tokens `generation` obsoletos. |
| `getSnapshot` | `(url: string, method?: HttpMethod)` | `CircuitBreakerSnapshot` | Devuelve una instantánea del estado para `(url, method)` (`method` vale `"GET"` por defecto). |
| `reset` | `(key?: string)` | `void` | Elimina el bucket indicado por `key`, o limpia todos los buckets si se omite. |

---

## Ejemplos

### 1. Configuración por Host y por Ruta en `HttpClient`

```ts
import { createHttpClient } from "@co-company/http/client";
import { createCircuitBreaker } from "@co-company/http/circuit-breaker";

const breaker = createCircuitBreaker({
    // Valores globales por defecto
    failureThreshold: 5,
    windowMs: 30_000,
    cooldownMs: 15_000,
    halfOpenMaxProbes: 2,
    // Regla más estricta para un host asociado específico
    perHost: {
        "partner.example.com": { failureThreshold: 3, cooldownMs: 20_000 },
    },
    // Regla de mayor prioridad para un endpoint costoso de búsqueda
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

### 2. Manejo de `CircuitBreakerOpenError` y Disyuntor Compartido entre Clientes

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
            `Rechazo rápido del circuito "${error.circuitKey}". Reintentar tras ${error.retryAfterMs}ms.`,
        );
    } else {
        throw error;
    }
}
```

### 3. Pruebas Deterministas con un Reloj Personalizado de TC39 `Temporal`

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

// Abre el circuito tras 2 fallos del servidor
const first = breaker.beforeRequest(url, "GET");
if (first.allowed) breaker.recordOutcome(url, "GET", { status: 503 }, first.generation);

const second = breaker.beforeRequest(url, "GET");
if (second.allowed) breaker.recordOutcome(url, "GET", { status: 500 }, second.generation);

console.log(breaker.getSnapshot(url).state); // "open"

// Avanza el reloj más allá de cooldownMs para admitir una sonda half-open
now = now.add({ milliseconds: 5_000 });
const probe = breaker.beforeRequest(url, "GET");
if (probe.allowed) {
    breaker.recordOutcome(url, "GET", { status: 200 }, probe.generation);
}

console.log(breaker.getSnapshot(url).state); // "closed"
breaker.reset();
```
