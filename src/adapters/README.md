# Adaptadores de Frameworks (`src/adapters`)

Este directorio contiene los adaptadores oficiales de `@co-company/http` para los principales frameworks frontend y backend de TypeScript/Node.js. Todos los adaptadores están diseñados sin dependencias de runtime hacia los frameworks (utilizan tipos estructurales `*Like*`) y están expuestos como subpaths independientes en `package.json`:

| Framework | Archivo | Subpath de importación | Qué aporta |
| --- | --- | --- | --- |
| **Angular (`>=22 <24`)** | `angular.ts` | `@co-company/http/angular` | Token de inyección DI, fábrica de cliente compatible con navegador/SSR y función `provideCoHttpClient`. |
| **Express (`>=4.18 <6`)** | `express.ts` | `@co-company/http/express` | Middleware que propaga `X-Correlation-Id` y adjunta un `req.http` por petición compartiendo el `CircuitBreaker`. |
| **Fastify (`>=4 <6`)** | `fastify.ts` | `@co-company/http/fastify` | Registro de instancia (`fastify.http`) y hook `onRequest` con `request.http` aislado por `correlationId`. |
| **Hono (`>=4 <6`)** | `hono.ts` | `@co-company/http/hono` | Middleware que propaga `X-Correlation-Id` y guarda `HttpClient` en el contexto (`c.get("http")`). |
| **Koa (`>=2.14 <4`)** | `koa.ts` | `@co-company/http/koa` | Middleware que propaga `X-Correlation-Id` y adjunta `HttpClient` en `ctx.state.http`. |
| **NestJS (`>=10 <13`)** | `nestjs.ts` | `@co-company/http/nestjs` | Módulo dinámico `CoHttpNestModule.forRoot`, proveedor DI `createNestHttpProvider` y middleware `createNestHttpMiddleware`. |
| **Barrel interno** | `index.ts` | *(re-exportación interna)* | Re-exporta todos los adaptadores evitando colisión entre los tokens de Angular y NestJS. |

> **Propagación de correlación y estado compartido en servidores:** En Express, Fastify, Hono, Koa y NestJS (middleware), cada petición entrante lee la cabecera configurada en `correlationHeader` (por defecto `"x-correlation-id"`). Si no existe o viene vacía, genera un identificador con `crypto.randomUUID()` (o un fallback basado en `Temporal.Now.instant().epochNanoseconds` en base 36). Luego escribe `X-Correlation-Id` en la respuesta y crea un cliente derivado con `baseClient.extend({ generateCorrelationId: () => correlationId, circuitBreaker: baseClient.getCircuitBreaker() ?? undefined })` para compartir el estado del circuit breaker entre peticiones sin mezclar IDs de correlación.

---

## 1. Barrel interno (`index.ts`)

`src/adapters/index.ts` consolida las exportaciones de los seis adaptadores en un único punto interno y renombra los dos símbolos `CO_HTTP_CLIENT_TOKEN` para evitar conflictos de nombres:

| Exportación en `index.ts` | Origen | Qué hace |
| --- | --- | --- |
| `CO_ANGULAR_HTTP_CLIENT_TOKEN` | `angular.ts` (`CO_HTTP_CLIENT_TOKEN`) | Alias del símbolo `Symbol.for("@co-company/http/angular")`. |
| `createAngularHttpClient`, `provideCoHttpClient`, `AngularHttpProviderOptions`, `AngularValueProvider` | `angular.ts` | Fábrica, proveedor DI y tipos del adaptador de Angular. |
| Todas las exportaciones (`*`) | `express.ts` | Middleware y tipos estructurales de Express. |
| `CO_NEST_HTTP_CLIENT_TOKEN` | `nestjs.ts` (`CO_HTTP_CLIENT_TOKEN`) | Alias del símbolo `Symbol.for("@co-company/http/client")`. |
| `CoHttpNestModule`, `createNestHttpMiddleware`, `createNestHttpProvider`, `NestDynamicModuleLike`, `NestHttpModuleOptions`, `NestValueProvider` | `nestjs.ts` | Módulo dinámico, proveedor, middleware y tipos de NestJS. |
| Todas las exportaciones (`*`) | `fastify.ts` | Registro y tipos estructurales de Fastify. |
| Todas las exportaciones (`*`) | `hono.ts` | Middleware y tipos estructurales de Hono. |
| Todas las exportaciones (`*`) | `koa.ts` | Middleware y tipos estructurales de Koa. |

---

## 2. Adaptador de Angular (`angular.ts` — `@co-company/http/angular`)

Provee integración sin dependencias `node:*` (100% compatible con navegador y SSR) para aplicaciones Angular `>=22.0.0 <24.0.0`.

### `CO_HTTP_CLIENT_TOKEN`

Constante de tipo `symbol` creada con `Symbol.for("@co-company/http/angular")`. Actúa como token de inyección en el sistema DI de Angular para registrar e inyectar `HttpClient`.

### `AngularValueProvider<T>`

Interfaz estructural que describe un `ValueProvider` de Angular para registrar una instancia bajo `CO_HTTP_CLIENT_TOKEN`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `provide` | `symbol` | *(requerido)* | Token de inyección bajo el cual Angular resuelve la dependencia. |
| `useValue` | `T` | *(requerido)* | Instancia concreta que devolverá el inyector (en este caso `HttpClient`). |

### `AngularHttpProviderOptions`

Extiende todas las propiedades de [`HttpClientOptions`](../types/README.md#httpclientoptions) y agrega la opción de reutilizar una instancia existente.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Reutiliza una instancia preconfigurada de `HttpClient` en lugar de crear una nueva con `createHttpClient(options)`. |
| *(heredadas de `HttpClientOptions`)* | `HttpClientOptions` | `{}` | Todas las opciones de configuración de `HttpClient` (`baseUrl`, `timeoutMs`, `defaultHeaders`, `retry`, `circuitBreaker`, `correlationIdHeader`, `generateCorrelationId`, `interceptors`, `logger`, `fetchImpl`). |

### `createAngularHttpClient(options?)`

Crea (o devuelve si `options.client` fue provisto) un `HttpClient` listo para navegador y SSR.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `AngularHttpProviderOptions` | `{}` | Configuración para crear el `HttpClient` o instancia preexistente en `options.client`. |

**Retorno:** `HttpClient`.

### `provideCoHttpClient(options?)`

Devuelve una tupla inmutable de un solo proveedor Angular (`readonly [AngularValueProvider<HttpClient>]`) que registra el `HttpClient` bajo `CO_HTTP_CLIENT_TOKEN`. Compatible con `bootstrapApplication(App, { providers: [provideCoHttpClient(...)] })` e `Injector.create(...)`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `AngularHttpProviderOptions` | `{}` | Opciones pasadas internamente a `createAngularHttpClient(options)`. |

**Retorno:** `readonly [AngularValueProvider<HttpClient>]`.

### Ejemplo práctico (Angular)

```ts
import { Component, inject } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import {
    CO_HTTP_CLIENT_TOKEN,
    provideCoHttpClient,
} from "@co-company/http/angular";
import type { HttpClient } from "@co-company/http";

@Component({
    selector: "app-root",
    standalone: true,
    template: `<h1>Pedidos</h1>`,
})
export class AppComponent {
    // Inyecta el cliente HTTP registrado con el símbolo oficial de Angular
    private readonly http = inject<HttpClient>(CO_HTTP_CLIENT_TOKEN);

    async loadOrders() {
        return this.http.get<Array<{ id: string }>>("/orders", {
            query: { limit: 20 },
        });
    }
}

bootstrapApplication(AppComponent, {
    providers: [
        provideCoHttpClient({
            // URL base de la API consumida por el frontend Angular
            baseUrl: "https://api.cocompany.com/v1",
            // Tiempo máximo de espera por petición en milisegundos
            timeoutMs: 8_000,
            // Cabeceras aplicadas automáticamente a todas las peticiones
            defaultHeaders: { "X-App-Name": "web-portal" },
            // Política de reintentos con backoff exponencial y jitter
            retry: { maxRetries: 2, baseDelayMs: 250, jitter: true },
            // Protección contra caídas prolongadas del backend
            circuitBreaker: { failureThreshold: 5, cooldownMs: 15_000 },
        }),
    ],
});
```

---

## 3. Adaptador de Express (`express.ts` — `@co-company/http/express`)

Middleware para Express (`>=4.18.0 <6.0.0`) que extrae o genera un ID de correlación, escribe `X-Correlation-Id` en la respuesta y adjunta `req.correlationId` y un cliente por petición en `req.http`.

### Tipos estructurales exportados

#### `ExpressLikeRequest`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `headers` | `Readonly<Record<string, string \| string[] \| undefined>>` | *(requerido)* | Cabeceras HTTP entrantes en minúsculas de la petición Express. |
| `http` | `HttpClient \| undefined` | `undefined` | Propiedad donde el middleware inyecta el `HttpClient` con el `correlationId` de la petición. |
| `correlationId` | `string \| undefined` | `undefined` | Propiedad donde el middleware almacena el identificador de correlación resuelto. |

#### `ExpressLikeResponse`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `setHeader` | `((name: string, value: string) => unknown) \| undefined` | `undefined` | Método opcional para fijar la cabecera de respuesta `X-Correlation-Id`. |

#### `ExpressNextFn`

Alias de función `(err?: unknown) => void` invocado al finalizar el middleware para pasar el control al siguiente handler.

#### `ExpressHttpAdapterOptions`

Extiende [`HttpClientOptions`](../types/README.md#httpclientoptions).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Instancia base de `HttpClient` a partir de la cual se deriva `req.http` en cada petición. Si se omite, se crea una con `createHttpClient(options)`. |
| `correlationHeader` | `string \| undefined` | `"x-correlation-id"` | Nombre de la cabecera entrante (insensible a mayúsculas) de donde se lee el `correlationId`. |
| *(heredadas de `HttpClientOptions`)* | `HttpClientOptions` | `{}` | Configuración del cliente base cuando `client` no se proporciona. |

### `createExpressHttpMiddleware(options?)`

Crea el middleware Express `(req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `ExpressHttpAdapterOptions` | `{}` | Opciones del cliente base y nombre de cabecera de correlación. |

**Retorno:** `(req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void`.

### Ejemplo práctico (Express)

```ts
import express from "express";
import { createCircuitBreaker } from "@co-company/http";
import {
    createExpressHttpMiddleware,
    type ExpressLikeRequest,
} from "@co-company/http/express";

const app = express();

// Circuit breaker compartido entre todas las peticiones entrantes
const sharedBreaker = createCircuitBreaker({
    failureThreshold: 4, // Abre tras 4 fallos dentro de la ventana
    windowMs: 30_000, // Ventana deslizante de 30 segundos (Temporal)
    cooldownMs: 15_000, // Tiempo en estado abierto antes de pasar a half-open
});

app.use(
    createExpressHttpMiddleware({
        // URL base del microservicio downstream
        baseUrl: "https://inventory.internal.cocompany.com",
        // Timeout por petición hacia el downstream
        timeoutMs: 5_000,
        // Cabecera entrante a inspeccionar para propagar trazabilidad distribuida
        correlationHeader: "x-request-id",
        // Instancia compartida de CircuitBreaker para proteger el downstream
        circuitBreaker: sharedBreaker,
        // Reintentos seguros para métodos idempotentes
        retry: { maxRetries: 2, baseDelayMs: 200 },
    }),
);

app.get("/stock/:sku", async (req, res, next) => {
    try {
        const scopedReq = req as unknown as ExpressLikeRequest;
        // req.http ya propaga automáticamente el mismo correlationId de la petición
        const stock = await scopedReq.http!.get(`/items/${req.params.sku}`);
        res.json({ correlationId: scopedReq.correlationId, stock });
    } catch (err) {
        next(err);
    }
});
```

---

## 4. Adaptador de Fastify (`fastify.ts` — `@co-company/http/fastify`)

Registra `@co-company/http` sobre una instancia de Fastify (`>=4.0.0 <6.0.0`), decorando `fastify.http` con el cliente base y registrando un hook `onRequest` que adjunta `request.correlationId` y `request.http` en cada petición.

### Tipos estructurales exportados

#### `FastifyLikeRequest`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `headers` | `Readonly<Record<string, string \| string[] \| undefined>>` | *(requerido)* | Cabeceras entrantes de la petición Fastify. |
| `http` | `HttpClient \| undefined` | `undefined` | Cliente `HttpClient` derivado para esta petición. |
| `correlationId` | `string \| undefined` | `undefined` | Identificador de correlación propagado o generado. |

#### `FastifyLikeReply`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `header` | `(name: string, value: string) => unknown` | *(requerido)* | Método de respuesta de Fastify usado para fijar `X-Correlation-Id`. |

#### `FastifyLikeInstance`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `decorate` | `((name: string, value: unknown) => unknown) \| undefined` | `undefined` | Decora la instancia de Fastify con `fastify.http`. |
| `decorateRequest` | `((name: string, value: unknown) => unknown) \| undefined` | `undefined` | Inicializa la propiedad `request.http` con `null` para optimización de V8. |
| `addHook` | `(name: "onRequest", hook: (request: FastifyLikeRequest, reply: FastifyLikeReply) => Promise<void> \| void) => unknown` | *(requerido)* | Registra el hook `onRequest` que asigna `request.correlationId` y `request.http`. |

#### `FastifyHttpAdapterOptions`

Extiende [`HttpClientOptions`](../types/README.md#httpclientoptions).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Cliente base existente para decorar `fastify.http` y derivar `request.http`. |
| `correlationHeader` | `string \| undefined` | `"x-correlation-id"` | Cabecera entrante usada para extraer el `correlationId`. |
| *(heredadas de `HttpClientOptions`)* | `HttpClientOptions` | `{}` | Configuración aplicada al crear el cliente base si `client` no se pasa. |

### `registerFastifyHttp(fastify, options?)`

Configura decoradores y el hook `onRequest` en Fastify y devuelve el `HttpClient` base.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `fastify` | `FastifyLikeInstance` | *(requerido)* | Instancia de Fastify sobre la que se registra el cliente y el hook `onRequest`. |
| `options` | `FastifyHttpAdapterOptions` | `{}` | Opciones del cliente base y cabecera de correlación. |

**Retorno:** `HttpClient` (el cliente base registrado en `fastify.http`).

### Ejemplo práctico (Fastify)

```ts
import Fastify from "fastify";
import {
    registerFastifyHttp,
    type FastifyLikeRequest,
} from "@co-company/http/fastify";

const fastify = Fastify();

// Decora fastify.http y registra el hook onRequest para request.http
const baseHttp = registerFastifyHttp(fastify, {
    // URL base del servicio externo de pagos
    baseUrl: "https://payments.internal.cocompany.com",
    // Timeout máximo por petición
    timeoutMs: 6_000,
    // Nombre de la cabecera de correlación entrante
    correlationHeader: "x-correlation-id",
    // Circuit breaker compartido entre todas las rutas de Fastify
    circuitBreaker: {
        failureThreshold: 5,
        windowMs: 30_000,
        cooldownMs: 20_000,
    },
});

fastify.get("/payments/:id", async (request) => {
    const scoped = request as unknown as FastifyLikeRequest;
    // Usa request.http para propagar automáticamente request.correlationId
    const payment = await scoped.http!.get(`/payments/${(request.params as { id: string }).id}`);
    return { correlationId: scoped.correlationId, payment };
});

// baseHttp también puede usarse en tareas en segundo plano fuera de una petición HTTP
await baseHttp.get("/health");
```

---

## 5. Adaptador de Hono (`hono.ts` — `@co-company/http/hono`)

Middleware para Hono (`>=4.0.0 <6.0.0`) que propaga `X-Correlation-Id`, guarda `correlationId` en `c.set("correlationId", ...)` y almacena un `HttpClient` por petición bajo `c.set(contextKey, ...)`.

### Tipos estructurales exportados

#### `HonoLikeContext`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `req.header` | `(name: string) => string \| undefined` | *(requerido)* | Lee una cabecera HTTP de la petición entrante. |
| `header` | `(name: string, value: string) => void` | *(requerido)* | Establece `X-Correlation-Id` en la respuesta HTTP. |
| `set` | `(key: string, value: unknown) => void` | *(requerido)* | Almacena `"correlationId"` y el cliente bajo `contextKey` en el contexto de Hono. |

#### `HonoNextFn`

Alias de función `() => Promise<void>` para continuar la cadena de middlewares de Hono.

#### `HonoHttpAdapterOptions`

Extiende [`HttpClientOptions`](../types/README.md#httpclientoptions).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Cliente base preconfigurado del cual derivar el cliente por petición. |
| `correlationHeader` | `string \| undefined` | `"x-correlation-id"` | Nombre de cabecera entrante consultada con `c.req.header(...)`. |
| `contextKey` | `string \| undefined` | `"http"` | Clave del contexto de Hono (`c.set(contextKey, ...)`) donde se guarda el `HttpClient`. |
| *(heredadas de `HttpClientOptions`)* | `HttpClientOptions` | `{}` | Opciones para construir el cliente base si no se pasa `client`. |

### `createHonoHttpMiddleware(options?)`

Crea un middleware compatible con `app.use("*", createHonoHttpMiddleware(...))`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `HonoHttpAdapterOptions` | `{}` | Opciones del cliente base, cabecera de correlación y clave de contexto. |

**Retorno:** `(c: HonoLikeContext, next: HonoNextFn) => Promise<void>`.

### Ejemplo práctico (Hono)

```ts
import { Hono } from "hono";
import type { HttpClient } from "@co-company/http";
import { createHonoHttpMiddleware } from "@co-company/http/hono";

type AppVariables = {
    billingHttp: HttpClient;
    correlationId: string;
};

const app = new Hono<{ Variables: AppVariables }>();

app.use(
    "*",
    createHonoHttpMiddleware({
        // URL base del servicio de facturación
        baseUrl: "https://billing.internal.cocompany.com",
        // Clave personalizada en el contexto (por defecto es "http")
        contextKey: "billingHttp",
        // Cabecera entrante desde la cual leer el ID de correlación
        correlationHeader: "x-correlation-id",
        // Timeout por petición en milisegundos
        timeoutMs: 4_000,
        // Reintentos desactivados si el caller ya controla reintentos
        retry: { maxRetries: 1, baseDelayMs: 150 },
    }),
);

app.get("/invoices/:id", async (c) => {
    const http = c.get("billingHttp");
    const invoice = await http.get(`/invoices/${c.req.param("id")}`);
    return c.json({
        correlationId: c.get("correlationId"),
        invoice,
    });
});
```

---

## 6. Adaptador de Koa (`koa.ts` — `@co-company/http/koa`)

Middleware para Koa (`>=2.14.0 <4.0.0`) que lee/genera `X-Correlation-Id`, lo establece en la respuesta con `ctx.set(...)`, guarda `ctx.state.correlationId` y adjunta el `HttpClient` por petición en `ctx.state[stateKey]`.

### Tipos estructurales exportados

#### `KoaLikeContext`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `headers` | `Readonly<Record<string, string \| string[] \| undefined>>` | *(requerido)* | Cabeceras HTTP entrantes en minúsculas. |
| `state` | `Record<string, unknown>` | *(requerido)* | Estado por petición donde se escriben `correlationId` y `[stateKey]`. |
| `set` | `(field: string, value: string) => void` | *(requerido)* | Método para escribir `X-Correlation-Id` en la respuesta. |

#### `KoaNextFn`

Alias de función `() => Promise<unknown>` que invoca al siguiente middleware de Koa.

#### `KoaHttpAdapterOptions`

Extiende [`HttpClientOptions`](../types/README.md#httpclientoptions).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Instancia base de `HttpClient` a reutilizar. |
| `correlationHeader` | `string \| undefined` | `"x-correlation-id"` | Cabecera entrante (en minúsculas) para leer el `correlationId`. |
| `stateKey` | `string \| undefined` | `"http"` | Clave en `ctx.state` donde se adjunta el `HttpClient` derivado. |
| *(heredadas de `HttpClientOptions`)* | `HttpClientOptions` | `{}` | Configuración para crear el cliente base si no se provee `client`. |

### `createKoaHttpMiddleware(options?)`

Crea el middleware asíncrono para Koa.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `KoaHttpAdapterOptions` | `{}` | Configuración del cliente base, cabecera de correlación y `stateKey`. |

**Retorno:** `(ctx: KoaLikeContext, next: KoaNextFn) => Promise<void>`.

### Ejemplo práctico (Koa)

```ts
import Koa from "koa";
import type { HttpClient } from "@co-company/http";
import { createKoaHttpMiddleware } from "@co-company/http/koa";

const app = new Koa();

app.use(
    createKoaHttpMiddleware({
        // URL base del servicio de catálogo
        baseUrl: "https://catalog.internal.cocompany.com",
        // Clave en ctx.state donde se guardará el HttpClient (por defecto "http")
        stateKey: "catalogHttp",
        // Cabecera entrante de correlación
        correlationHeader: "x-correlation-id",
        // Timeout por petición en milisegundos
        timeoutMs: 7_500,
        // Cabeceras fijas enviadas en todas las llamadas salientes
        defaultHeaders: { "X-Service": "koa-bff" },
    }),
);

app.use(async (ctx) => {
    const http = ctx.state.catalogHttp as HttpClient;
    const products = await http.get("/products", { query: { active: true } });
    ctx.body = {
        correlationId: ctx.state.correlationId,
        products,
    };
});
```

---

## 7. Adaptador de NestJS (`nestjs.ts` — `@co-company/http/nestjs`)

Provee módulo dinámico, token de inyección, fábrica de proveedor de valor y middleware HTTP (compatible con el adaptador Express de NestJS) sin exigir `@nestjs/common` como dependencia obligatoria en tiempo de ejecución.

### `CO_HTTP_CLIENT_TOKEN`

Constante de tipo `symbol` creada con `Symbol.for("@co-company/http/client")`. Token DI para inyectar `HttpClient` con `@Inject(CO_HTTP_CLIENT_TOKEN)`.

### Tipos estructurales exportados

#### `NestValueProvider<T>`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `provide` | `symbol` | *(requerido)* | Token de inyección (`CO_HTTP_CLIENT_TOKEN`). |
| `useValue` | `T` | *(requerido)* | Instancia de `HttpClient` registrada en el contenedor DI de NestJS. |

#### `NestDynamicModuleLike`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `module` | `unknown` | *(requerido)* | Referencia a la clase del módulo (`CoHttpNestModule`). |
| `global` | `boolean \| undefined` | `true` | Indica a NestJS si el módulo se registra globalmente. |
| `providers` | `readonly NestValueProvider<HttpClient>[]` | *(requerido)* | Proveedores registrados por el módulo dinámico. |
| `exports` | `readonly symbol[]` | *(requerido)* | Tokens re-exportados (`[CO_HTTP_CLIENT_TOKEN]`). |

#### `NestHttpModuleOptions`

Extiende [`HttpClientOptions`](../types/README.md#httpclientoptions).

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Reutiliza una instancia preconfigurada de `HttpClient` en lugar de crear una nueva. |
| `isGlobal` | `boolean \| undefined` | `true` | Si es `true`, marca el módulo dinámico como global en NestJS (`global: true`). |
| *(heredadas de `HttpClientOptions`)* | `HttpClientOptions` | `{}` | Opciones para construir el `HttpClient` cuando `client` no se suministra. |

### `CoHttpNestModule`

Clase auxiliar de módulo dinámico de NestJS.

#### `CoHttpNestModule.forRoot(options?)`

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `NestHttpModuleOptions` | `{}` | Configuración del cliente HTTP y visibilidad global del módulo. |

**Retorno:** `NestDynamicModuleLike`.

### `createNestHttpProvider(options?)`

Crea un proveedor de valor independiente (`NestValueProvider<HttpClient>`) listo para usarse en el arreglo `providers` de cualquier `@Module`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `NestHttpModuleOptions` | `{}` | Opciones del `HttpClient` o instancia `client` preexistente. |

**Retorno:** `NestValueProvider<HttpClient>`.

### `createNestHttpMiddleware(options?)`

Delega directamente en `createExpressHttpMiddleware(options)` para crear un middleware HTTP compatible con `MiddlewareConsumer` en NestJS (plataforma Express) que propaga `X-Correlation-Id` y adjunta `req.http`.

| Nombre | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `options` | `ExpressHttpAdapterOptions` | `{}` | Opciones del adaptador Express (`client`, `correlationHeader` y `HttpClientOptions`). |

**Retorno:** `(req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void`.

### Ejemplo práctico (NestJS)

```ts
import {
    Inject,
    Injectable,
    Module,
    type MiddlewareConsumer,
    type NestModule,
} from "@nestjs/common";
import { createHttpClient, type HttpClient } from "@co-company/http";
import {
    CO_HTTP_CLIENT_TOKEN,
    CoHttpNestModule,
    createNestHttpMiddleware,
    createNestHttpProvider,
} from "@co-company/http/nestjs";

// Cliente compartido opcional si se desea usar tanto en DI como en el middleware
const sharedClient = createHttpClient({
    // URL base del servicio aguas abajo
    baseUrl: "https://erp.internal.cocompany.com",
    // Timeout por petición en ms
    timeoutMs: 10_000,
    // Reintentos automáticos en códigos transitorios
    retry: { maxRetries: 2, baseDelayMs: 200, jitter: true },
    // Circuit breaker compartido entre DI y middleware por petición
    circuitBreaker: { failureThreshold: 5, windowMs: 30_000, cooldownMs: 15_000 },
});

@Injectable()
export class ErpService {
    constructor(
        // Inyecta el HttpClient mediante el símbolo oficial de NestJS
        @Inject(CO_HTTP_CLIENT_TOKEN) private readonly http: HttpClient,
    ) {}

    async getCustomer(id: string) {
        return this.http.get(`/customers/${id}`);
    }
}

@Module({
    imports: [
        // Opción 1: Registrar mediante módulo dinámico global
        CoHttpNestModule.forRoot({
            client: sharedClient, // Reutiliza el cliente preconfigurado
            isGlobal: true, // Disponible en toda la aplicación sin reimportar
        }),
    ],
    providers: [
        ErpService,
        // Opción 2 (alternativa sin forRoot): registrar solo el proveedor de valor
        // createNestHttpProvider({ baseUrl: "https://erp.internal.cocompany.com" }),
    ],
})
export class AppModule implements NestModule {
    configure(consumer: MiddlewareConsumer) {
        // Adjunta req.http y propaga X-Correlation-Id en todas las rutas
        consumer
            .apply(
                createNestHttpMiddleware({
                    client: sharedClient,
                    correlationHeader: "x-correlation-id",
                }),
            )
            .forRoutes("*");
    }
}
```
