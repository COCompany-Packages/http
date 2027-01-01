> **Idioma:** [English](./oauth2.md) | **Español** · [README del paquete](../../README.es.md)

# OAuth2 Client Credentials (`@co-company/http/oauth2`)

```ts
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
    type OAuth2ClientAuthMethod,
    type OAuth2ClientCredentialsOptions,
    type OAuth2TokenState,
    type OAuth2InterceptorOptions,
} from "@co-company/http/oauth2";
```

## Resumen y cuándo usarlo

El subpath `@co-company/http/oauth2` implementa un gestor de tokens OAuth2 `client_credentials` listo para producción junto con su interceptor para `HttpClient`. Características clave:

- **Expiración nativa con TC39 `Temporal`**: almacena `expiresAt` como `Temporal.Instant` y evalúa la vigencia usando `Temporal.Now.instant()` (cero uso del `Date` heredado).
- **Deduplicación single-flight**: los llamadores concurrentes comparten un único intercambio en vuelo en lugar de saturar el servidor de autorización.
- **Refresco proactivo y protección para TTL cortos**: renueva tokens `expirySkewSeconds` (por defecto `30`s) antes del vencimiento, limitando automáticamente el margen efectivo a `Math.floor(safeExpiresIn / 2)` en tokens de vida corta para no considerarlos expirados de inmediato.
- **Invalidación segura por generación**: llamar a `invalidate()` o `getToken(true)` incrementa un contador interno de generación para evitar que un intercambio antiguo en vuelo sobrescriba un estado recién invalidado.
- **Reintento automático ante `401 Unauthorized`**: `createOAuth2ClientCredentialsInterceptor` invalida la caché y solicita un único reintento con refresco forzado cuando recibe `401`.

Usa este subpath para comunicación servicio a servicio (M2M) contra endpoints de tokens OAuth2/OIDC.

## Referencia de API

### Alias de tipo

#### `OAuth2ClientAuthMethod`

```ts
export type OAuth2ClientAuthMethod = "body" | "basic";
```

Controla cómo se envían `clientId` y `clientSecret` a `tokenUrl`:
- `"body"`: se envían como campos `client_id` y `client_secret` en el cuerpo de la petición.
- `"basic"`: se envían en un encabezado `Authorization: Basic <base64>` siguiendo RFC 6749 §2.3.1 (codificación `application/x-www-form-urlencoded` de cada credencial antes de unir con `:` y codificar en Base64 con `TextEncoder` + `btoa`).

### Interfaces

#### `OAuth2ClientCredentialsOptions`

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `tokenUrl` | `string` | Requerido | URL del endpoint de tokens OAuth2 (p. ej. `https://auth.example.org/oauth/token`). |
| `clientId` | `string` | Requerido | Identificador del cliente OAuth2. |
| `clientSecret` | `string` | Requerido | Secreto del cliente OAuth2. |
| `scope` | `string \| readonly string[] \| undefined` | `undefined` | Cadena de scopes separados por espacios o arreglo de scopes (unidos con `" "`). |
| `audience` | `string \| undefined` | `undefined` | Parámetro opcional `audience` incluido en el payload de la petición. |
| `authMethod` | `OAuth2ClientAuthMethod \| undefined` | `"body"` | Envía credenciales en el payload (`"body"`) o en el encabezado HTTP Basic (`"basic"`). |
| `contentType` | `"json" \| "form" \| undefined` | `"json"` | Codificación del payload: `application/json` (`"json"`) o `application/x-www-form-urlencoded` (`"form"`). |
| `expirySkewSeconds` | `number \| undefined` | `30` | Segundos antes de `expires_in` para refrescar proactivamente los tokens en caché (normalizado a número finito `>= 0`). |
| `timeoutMs` | `number \| undefined` | `8000` | Tiempo límite de la petición en milisegundos (normalizado a número finito `>= 500`). |
| `extraParams` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Campos adicionales mezclados en el payload después de `grant_type`, `scope` y `audience`. |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Implementación personalizada de Fetch API (útil en pruebas o runtimes alternativos). |

> **Valores por defecto al parsear la respuesta del token:**
> - Cuando `expires_in` falta o no es finito, usa `900` segundos. Valores menores a `1` se limitan con `Math.max(1, expiresIn)`.
> - Cuando `token_type` falta o está vacío, usa `"Bearer"`.
> - Cuando `scope` falta o no es un string en la respuesta, conserva el `scope` solicitado normalizado.
> - El margen efectivo se limita por token a `Math.min(expirySkewSeconds, Math.floor(safeExpiresIn / 2))`.

#### `OAuth2TokenState`

| Propiedad | Tipo | Descripción |
| --- | --- | --- |
| `accessToken` | `string` | Valor del token de acceso emitido. |
| `tokenType` | `string` | Esquema del token devuelto por el servidor (por defecto `"Bearer"`). |
| `scope` | `string \| undefined` | Scopes otorgados separados por espacio (o respaldo del scope solicitado). |
| `expiresAt` | `Temporal.Instant` | Marca de tiempo calculada de expiración (`requestedAtMs + safeExpiresIn * 1000`). |

#### `OAuth2InterceptorOptions`

| Propiedad | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `retryOn401` | `boolean \| undefined` | `true` | Invalida automáticamente la caché y reintenta una vez cuando una petición falla con `HttpError` estado `401`. |

### Clase: `OAuth2ClientCredentialsProvider`

Administra la obtención, caché, deduplicación e invalidación de tokens para el flujo `client_credentials`.

#### Constructor

```ts
new OAuth2ClientCredentialsProvider(options: OAuth2ClientCredentialsOptions)
```

Normaliza `expirySkewSeconds` (por defecto `30`, mínimo `0`) y `timeoutMs` (por defecto `8000`, mínimo `500`), y asigna `fetchImpl ?? globalThis.fetch`.

#### Métodos públicos

| Método | Firma | Retorno | Descripción |
| --- | --- | --- | --- |
| `getTokenState` | `()` | `OAuth2TokenState \| null` | Devuelve el estado de token cacheado sin hacer llamadas de red, o `null` si está vacío o invalidado. |
| `invalidate` | `()` | `void` | Incrementa el contador interno de generación, limpia `cached` y reinicia el margen efectivo para que un intercambio anterior en vuelo no repueble la caché. |
| `getAccessToken` | `(forceRefresh = false)` | `Promise<string>` | Llama a `getToken(forceRefresh)` y devuelve `state.accessToken`. |
| `getToken` | `(forceRefresh = false)` | `Promise<OAuth2TokenState>` | Devuelve el token en caché si es usable y `!forceRefresh`; se une al intercambio en vuelo si la generación coincide; de lo contrario inicia un nuevo `POST` (incrementando `generation` primero si `forceRefresh` es `true`). |

#### Errores lanzados

| Condición | Tipo de error | Mensaje exacto / Detalles |
| --- | --- | --- |
| Respuesta no-2xx de `tokenUrl` | `HttpError` | Construido con `method: "POST"`, `url: options.tokenUrl`, `correlationId: response.headers.get("x-correlation-id") ?? ""`, `attempt: 0`, `status`, `statusText`, `headers` y `responseBody: text.slice(0, 1000)`. |
| El cuerpo de la respuesta no es JSON válido | `Error` | `"OAuth2 token endpoint returned non-JSON payload"` |
| `access_token` falta, no es string o está vacío | `Error` | `"OAuth2 token response missing valid access_token"` |
| Error de red o timeout (`AbortSignal.timeout(timeoutMs)`) | Rechazo original de `fetch` | Propagado directamente desde `fetchImpl`. |

### Función: `createOAuth2ClientCredentialsInterceptor(provider, options?)`

Crea un `HttpInterceptor` (con `name: "oauth2-client-credentials"`) que adjunta `${state.tokenType} ${state.accessToken}` al encabezado `Authorization` (reemplazo insensible a mayúsculas/minúsculas con `setHeader`) y opcionalmente refresca una vez ante `401 Unauthorized`.

| Parámetro | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `provider` | `OAuth2ClientCredentialsProvider` | Requerido | Instancia del proveedor de tokens que gestiona caché e intercambios. |
| `options` | `OAuth2InterceptorOptions` | `{}` | Configuración opcional (`retryOn401`, por defecto `true`). |

**Claves internas de `ctx.meta` usadas por el interceptor:**

- `__coHttpOAuth2ForceRefresh`: se lee y elimina en `onRequest` para pasar `forceRefresh` a `provider.getToken(...)`.
- `__coHttpOAuth2Retried`: se establece en `true` en `onError` tras el primer `401` para garantizar como máximo un reintento de refresco por petición.

> **Interacción con `HttpClient`:** `HttpClient` limita los reintentos disparados por interceptor a 1 por petición y los omite para cuerpos `ReadableStream` no reproducibles.

**Retorna:** `HttpInterceptor`.

## Ejemplos

### Inicio rápido: cliente servicio a servicio

```ts
import { createHttpClient } from "@co-company/http";
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
} from "@co-company/http/oauth2";

const tokenProvider = new OAuth2ClientCredentialsProvider({
    tokenUrl: "https://auth.example.org/oauth/token",
    clientId: process.env.OAUTH_CLIENT_ID!,
    clientSecret: process.env.OAUTH_CLIENT_SECRET!,
    scope: ["orders:read", "orders:write"],
    audience: "https://orders-api.example.org",
});

const ordersClient = createHttpClient({
    baseUrl: "https://orders-api.example.org",
    interceptors: [createOAuth2ClientCredentialsInterceptor(tokenProvider)],
});

const orders = await ordersClient.get<readonly { id: string }[]>("/v1/orders");
console.log(orders);
```

### Variante 1: autenticación Basic RFC 6749 + payload `form`

```ts
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
} from "@co-company/http/oauth2";
import { createHttpClient } from "@co-company/http";

const identityProvider = new OAuth2ClientCredentialsProvider({
    tokenUrl: "https://idp.example.org/oauth2/v2.0/token",
    clientId: "svc:billing+eu",
    clientSecret: process.env.IDP_CLIENT_SECRET!,
    authMethod: "basic", // Codifica clientId/clientSecret en URL antes de Base64 (RFC 6749 §2.3.1)
    contentType: "form", // application/x-www-form-urlencoded
    scope: "api://billing/.default",
    expirySkewSeconds: 60,
    timeoutMs: 5000,
    extraParams: { resource: "https://billing.example.org" },
});

const billingClient = createHttpClient({
    baseUrl: "https://billing.example.org",
    interceptors: [
        createOAuth2ClientCredentialsInterceptor(identityProvider, {
            retryOn401: true,
        }),
    ],
});
```

### Variante 2: manejo de errores, inspección con `Temporal` e invalidación manual

```ts
import { isHttpError } from "@co-company/http/errors";
import { OAuth2ClientCredentialsProvider } from "@co-company/http/oauth2";

const provider = new OAuth2ClientCredentialsProvider({
    tokenUrl: "https://auth.example.org/oauth/token",
    clientId: "reports-worker",
    clientSecret: process.env.REPORTS_SECRET!,
});

try {
    const state = await provider.getToken();
    const remainingSeconds = Temporal.Now.instant()
        .until(state.expiresAt)
        .total("seconds");
    console.log(`Tipo=${state.tokenType}, expira en ${Math.round(remainingSeconds)}s`);
} catch (error) {
    if (isHttpError(error)) {
        // Respuesta no-2xx del tokenUrl (responseBody truncado a 1000 caracteres)
        console.error(`Fallo del endpoint de tokens (${error.status}):`, error.responseBody);
    } else if (error instanceof Error) {
        // Payload no JSON, access_token faltante o error de red/timeout
        console.error("Error en intercambio OAuth2:", error.message);
    }
    throw error;
}

// Tras una rotación de credenciales, invalida para evitar que llamadas previas repueblen la caché
provider.invalidate();
console.log("Estado cacheado tras invalidar:", provider.getTokenState()); // null
```

### Variante 3: compartir un mismo proveedor entre múltiples clientes

```ts
import { createHttpClient } from "@co-company/http";
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
} from "@co-company/http/oauth2";

const sharedProvider = new OAuth2ClientCredentialsProvider({
    tokenUrl: "https://auth.example.org/oauth/token",
    clientId: "gateway-svc",
    clientSecret: process.env.GATEWAY_SECRET!,
    scope: ["catalog:read", "inventory:read"],
});

const authInterceptor = createOAuth2ClientCredentialsInterceptor(sharedProvider, {
    retryOn401: true,
});

// Llamadas concurrentes desde ambos clientes comparten un único intercambio single-flight
export const catalogClient = createHttpClient({
    baseUrl: "https://catalog.example.org",
    interceptors: [authInterceptor],
});

export const inventoryClient = createHttpClient({
    baseUrl: "https://inventory.example.org",
    interceptors: [authInterceptor],
});

const [products, stock] = await Promise.all([
    catalogClient.get("/v1/products"),
    inventoryClient.get("/v1/stock"),
]);
```
