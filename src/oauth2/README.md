# OAuth2 Client Credentials (`src/oauth2`)

Subpath de importación: `@co-company/http/oauth2` (también re-exportado desde `@co-company/http`).

Este módulo implementa un gestor completo del flujo OAuth2 `client_credentials` (`OAuth2ClientCredentialsProvider`) y su interceptor para `HttpClient` (`createOAuth2ClientCredentialsInterceptor`), con:

- **Caché de expiración nativa con TC39 `Temporal`**: calcula `expiresAt` con `Temporal.Instant.fromEpochMilliseconds(...)` y evalúa la validez con `Temporal.Now.instant()` (cero uso de `Date`).
- **Deduplicación *single-flight***: si múltiples llamadas concurrentes solicitan un token expirado o inexistente, todas comparten la misma petición HTTP al servidor de identidad.
- **Renovación proactiva (`expirySkewSeconds`)**: refresca el token antes de que expire para evitar ventanas de carrera en tránsito.
- **Soporte para autenticación en cuerpo JSON/Form o HTTP Basic**, parámetros extra (`audience`, `scope`, `extraParams`) e invalidación manual.
- **Reintento automático único ante `401 Unauthorized`** en el interceptor, evitando bucles infinitos mediante una marca en `ctx.meta`.

---

## Tipos e interfaces exportados

### `OAuth2ClientAuthMethod`

Método utilizado para enviar `clientId` y `clientSecret` al endpoint de token:

```ts
export type OAuth2ClientAuthMethod = "body" | "basic";
```

- `"body"`: incluye `client_id` y `client_secret` dentro del payload (JSON o formulario URL-encoded).
- `"basic"`: envía `Authorization: Basic <base64(clientId:clientSecret)>` en la cabecera HTTP.

### `OAuth2ClientCredentialsOptions`

Configuración requerida por `OAuth2ClientCredentialsProvider`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `tokenUrl` | `string` | *(requerido)* | URL del endpoint OAuth2 de emisión de tokens (ej. `"https://auth.example.org/oauth/token"`). |
| `clientId` | `string` | *(requerido)* | Identificador de cliente OAuth2. |
| `clientSecret` | `string` | *(requerido)* | Secreto del cliente OAuth2. |
| `scope` | `string \| readonly string[] \| undefined` | `undefined` | Alcance(s) solicitados; si es un array, se une con espacios (`" "`). |
| `audience` | `string \| undefined` | `undefined` | Parámetro opcional `audience` enviado al servidor de autorización (ej. Auth0 / APIs multi-audiencia). |
| `authMethod` | `OAuth2ClientAuthMethod \| undefined` | `"body"` | Define si las credenciales viajan en el cuerpo (`"body"`) o como cabecera HTTP Basic (`"basic"`). |
| `contentType` | `"json" \| "form" \| undefined` | `"json"` | Codificación del cuerpo de la solicitud de token: `"json"` (`application/json`) o `"form"` (`application/x-www-form-urlencoded`). |
| `expirySkewSeconds` | `number \| undefined` | `30` (mínimo `0`) | Segundos previos a `expiresAt` a partir de los cuales el token se considera próximo a vencer y se renueva proactivamente. |
| `timeoutMs` | `number \| undefined` | `8000` (mínimo `500`) | Timeout en milisegundos aplicado a la solicitud `POST` contra `tokenUrl` vía `AbortSignal.timeout`. |
| `extraParams` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Campos adicionales fusionados en el payload del intercambio de token (ej. `resource`, `tenant`). |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Implementación de Fetch personalizada (útil para pruebas o proxies). |

### `OAuth2TokenState`

Estado inmutable del token almacenado en caché y devuelto por `getToken()` / `getTokenState()`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `accessToken` | `string` | *(requerido)* | Token de acceso devuelto en `access_token`. |
| `tokenType` | `string` | `"Bearer"` (si el servidor no devuelve `token_type`) | Tipo de token usado como prefijo en la cabecera `Authorization`. |
| `scope` | `string \| undefined` | `scope` solicitado si la respuesta no lo especifica | Alcances efectivos otorgados al token. |
| `expiresAt` | `Temporal.Instant` | `requestedAt + max(1, expires_in ?? 900)s` | Instante exacto de expiración calculado con `Temporal.Instant`. |

### `OAuth2InterceptorOptions`

Configuración del interceptor creado por `createOAuth2ClientCredentialsInterceptor`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `retryOn401` | `boolean \| undefined` | `true` | Si es `true`, ante una respuesta `401 Unauthorized` invalida la caché del proveedor, fuerza un refresco y reintenta la petición exactamente una vez. |

---

## Clase y función exportadas

### `OAuth2ClientCredentialsProvider`

Administrador de ciclo de vida y caché de tokens OAuth2 `client_credentials`.

#### Constructor `new OAuth2ClientCredentialsProvider(options)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `OAuth2ClientCredentialsOptions` | *(requerido)* | Configuración del endpoint, credenciales, formato de envío, skew de expiración y timeout. |

#### Métodos de `OAuth2ClientCredentialsProvider`

##### `getTokenState()`

Devuelve el `OAuth2TokenState` actualmente en caché sin disparar ninguna llamada de red, o `null` si no hay token en caché (o tras llamar a `invalidate()`).

- **Parámetros:** ninguno.
- **Retorno:** `OAuth2TokenState | null`.

##### `invalidate()`

Limpia inmediatamente el token en caché (`cached = null`), forzando que la siguiente llamada obtenga un nuevo token.

- **Parámetros:** ninguno.
- **Retorno:** `void`.

##### `getToken(forceRefresh?)`

Devuelve un `OAuth2TokenState` válido desde caché o solicita uno nuevo mediante *single-flight* si no existe, está dentro de la ventana de `expirySkewSeconds` o `forceRefresh` es `true`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `forceRefresh` | `boolean` | `false` | Si es `true`, ignora el token en caché y solicita un token nuevo (compartiendo `inFlight` si ya hay un intercambio en curso). |

**Retorno:** `Promise<OAuth2TokenState>`.

##### `getAccessToken(forceRefresh?)`

Atajo sobre `getToken(forceRefresh)` que devuelve directamente el string `accessToken`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `forceRefresh` | `boolean` | `false` | Fuerza la obtención de un nuevo token ignorando el caché local. |

**Retorno:** `Promise<string>`.

---

### `createOAuth2ClientCredentialsInterceptor(provider, options?)`

Crea un `HttpInterceptor` (`name: "oauth2-client-credentials"`) que:
1. En `onRequest`: obtiene el token desde `provider.getToken(Boolean(ctx.meta.__coHttpOAuth2Retried))` e inyecta `ctx.headers.Authorization = "${state.tokenType} ${state.accessToken}"`.
2. En `onError`: si `retryOn401` está activo, el error es `HttpError` con `status === 401` y la petición aún no fue reintentada por OAuth2, marca `ctx.meta.__coHttpOAuth2Retried = true`, llama a `provider.invalidate()` y devuelve `{ retry: true }`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `provider` | `OAuth2ClientCredentialsProvider` | *(requerido)* | Proveedor de tokens OAuth2 compartido por el cliente HTTP. |
| `options` | `OAuth2InterceptorOptions` | `{}` | Controla `retryOn401` (por defecto `true`). |

**Retorno:** `HttpInterceptor`.

---

## Ejemplo práctico completo

```ts
import { createHttpClient } from "@co-company/http/client";
import {
    OAuth2ClientCredentialsProvider,
    createOAuth2ClientCredentialsInterceptor,
} from "@co-company/http/oauth2";

// 1. Configurar el proveedor OAuth2 client_credentials
const oauth2Provider = new OAuth2ClientCredentialsProvider({
    // Endpoint del servidor de autorización
    tokenUrl: "https://auth.cocompany.com/oauth2/token",
    // Credenciales del cliente máquina-a-máquina
    clientId: process.env.OAUTH_CLIENT_ID!,
    clientSecret: process.env.OAUTH_CLIENT_SECRET!,
    // Scopes solicitados (también puede pasarse como string separado por espacios)
    scope: ["orders:read", "orders:write"],
    // Audiencia objetivo opcional
    audience: "https://api.cocompany.com",
    // Enviar credenciales por cabecera HTTP Basic (alternativa: "body")
    authMethod: "basic",
    // Enviar payload como application/x-www-form-urlencoded (alternativa: "json")
    contentType: "form",
    // Renovar el token 45 segundos antes de su expiración real
    expirySkewSeconds: 45,
    // Timeout de la solicitud de intercambio de token en ms
    timeoutMs: 6_000,
    // Parámetros extra específicos del proveedor de identidad
    extraParams: {
        resource: "urn:cocompany:orders",
    },
});

// 2. Integrar el interceptor en un HttpClient
const ordersClient = createHttpClient({
    baseUrl: "https://api.cocompany.com/v1",
    interceptors: [
        createOAuth2ClientCredentialsInterceptor(oauth2Provider, {
            // Invalida caché y reintenta automáticamente una vez si el API responde 401
            retryOn401: true,
        }),
    ],
});

// 3. Ejecutar peticiones autenticadas (las llamadas concurrentes comparten 1 solo intercambio de token)
const [orders, summary] = await Promise.all([
    ordersClient.get("/orders"),
    ordersClient.get("/orders/summary"),
]);

// 4. Inspeccionar estado del token con Temporal.Instant
const tokenState = oauth2Provider.getTokenState();
if (tokenState) {
    const remainingSec = Math.round(
        (tokenState.expiresAt.epochMilliseconds - Temporal.Now.instant().epochMilliseconds) / 1000,
    );
    console.info(`Token ${tokenState.tokenType} expira en ~${remainingSec}s (scope: ${tokenState.scope})`);
}

// 5. Invalidación manual (por ejemplo ante rotación de secretos)
oauth2Provider.invalidate();
```
