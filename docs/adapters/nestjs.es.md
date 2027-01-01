> **Idioma:** [English](./nestjs.md) | **Español** · [README del paquete](../../README.es.md)

# Adaptador de NestJS (`@co-company/http/nestjs`)

```ts
import {
  CO_HTTP_CLIENT_TOKEN,
  CoHttpNestModule,
  createNestHttpMiddleware,
  createNestHttpProvider,
  type NestDynamicModuleLike,
  type NestHttpModuleOptions,
  type NestValueProvider,
} from '@co-company/http/nestjs';
```

## Descripción general y cuándo usarlo

El adaptador `@co-company/http/nestjs` integra `@co-company/http` con la inyección de dependencias y los middlewares HTTP de NestJS sin añadir `@nestjs/common` como dependencia en tiempo de ejecución.

- **Usa `CoHttpNestModule.forRoot()`** para registrar un `HttpClient` compartido como módulo dinámico global (o local al módulo) inyectable mediante `CO_HTTP_CLIENT_TOKEN`.
- **Usa `createNestHttpProvider()`** cuando prefieras registrar un proveedor de valor independiente dentro de un decorador `@Module({ providers: [...] })` existente.
- **Usa `createNestHttpMiddleware()`** en `NestModule.configure()` (con plataformas NestJS basadas en Express) para propagar encabezados de correlación entrantes y adjuntar un cliente `req.http` acotado por petición que comparte el circuit breaker y la configuración del cliente base.

### Notas de compatibilidad y entorno

- **Dependencia peer (`package.json`):** `@nestjs/common` `>=10.0.0 <13.0.0` (opcional; no se requiere en tiempo de ejecución). El comentario JSDoc en `nestjs.ts` menciona `>=10 <12`, y la suite de pruebas de integración verifica NestJS 12 de extremo a extremo.
- **Entorno de ejecución:** `Node.js >= 26.0.0` (TC39 `Temporal` y Fetch API nativos).
- **Sin acoplamiento en tiempo de ejecución:** Los tipos exportados (`NestValueProvider`, `NestDynamicModuleLike`) son interfaces estructurales compatibles con NestJS sin importar `@nestjs/common`.

---

## Referencia de API

### Resumen de símbolos exportados

| Símbolo | Tipo | Firma / Valor | Descripción |
| --- | --- | --- | --- |
| `CO_HTTP_CLIENT_TOKEN` | `const` | `Symbol.for("@co-company/http/client")` | Token de inyección DI de NestJS para inyectar `HttpClient`. |
| `NestValueProvider<T>` | `interface` | `{ readonly provide: symbol; readonly useValue: T }` | Objeto estructural de proveedor por valor de NestJS. |
| `NestDynamicModuleLike` | `interface` | `{ readonly module: unknown; readonly global?: boolean; readonly providers: readonly NestValueProvider<HttpClient>[]; readonly exports: readonly symbol[] }` | Módulo dinámico estructural devuelto por `CoHttpNestModule.forRoot()`. |
| `NestHttpModuleOptions` | `interface` | `extends HttpClientOptions` + `client?`, `isGlobal?` | Opciones de configuración para `CoHttpNestModule.forRoot()` y `createNestHttpProvider()`. |
| `CoHttpNestModule` | `class` | `static forRoot(options?: NestHttpModuleOptions): NestDynamicModuleLike` | Helper de módulo dinámico que registra y exporta `CO_HTTP_CLIENT_TOKEN`. |
| `createNestHttpProvider` | `function` | `(options?: NestHttpModuleOptions) => NestValueProvider<HttpClient>` | Crea un proveedor por valor independiente de NestJS para `CO_HTTP_CLIENT_TOKEN`. |
| `createNestHttpMiddleware` | `function` | `(options?: ExpressHttpAdapterOptions) => (req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void` | Crea un middleware compatible con Express para NestJS que adjunta `req.http` y `req.correlationId`. |

### `CO_HTTP_CLIENT_TOKEN`

| Propiedad | Valor |
| --- | --- |
| Tipo | `symbol` |
| Definición | `Symbol.for("@co-company/http/client")` |

Al usar `Symbol.for(...)`, el token se resuelve en el registro global de símbolos entre límites de módulos e instancias duplicadas del paquete.

### `NestValueProvider<T>`

| Propiedad | Tipo | Requerida | Descripción |
| --- | --- | --- | --- |
| `provide` | `symbol` | Sí | Token de inyección (`CO_HTTP_CLIENT_TOKEN`). |
| `useValue` | `T` | Sí | Valor provisto (una instancia de `HttpClient` o un proxy diferido). |

### `NestDynamicModuleLike`

| Propiedad | Tipo | Requerida | Descripción |
| --- | --- | --- | --- |
| `module` | `unknown` | Sí | Referencia de clase del módulo (`CoHttpNestModule`). |
| `global` | `boolean \| undefined` | No | Indica si el módulo dinámico se registra globalmente en NestJS. |
| `providers` | `readonly NestValueProvider<HttpClient>[]` | Sí | Arreglo de un elemento con `{ provide: CO_HTTP_CLIENT_TOKEN, useValue: client }`. |
| `exports` | `readonly symbol[]` | Sí | `[CO_HTTP_CLIENT_TOKEN]`. |

### `NestHttpModuleOptions`

Extiende `HttpClientOptions` de `@co-company/http/types`.

| Opción | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `client` | `HttpClient \| undefined` | `undefined` | Reutiliza una instancia existente de `HttpClient` en lugar de resolver/crear una nueva. |
| `isGlobal` | `boolean \| undefined` | `true` | Registra el módulo dinámico globalmente en NestJS (`global: options.isGlobal ?? true`). |
| `baseUrl` | `string \| undefined` | `undefined` | Heredada de `HttpClientOptions`. URL base antepuesta a rutas relativas. |
| `timeoutMs` | `number \| undefined` | `10000` | Heredada de `HttpClientOptions`. Timeout por defecto en milisegundos. |
| `defaultHeaders` | `Readonly<Record<string, string>> \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Encabezados combinados en cada petición. |
| `retry` | `RetryPolicyOptions \| false \| undefined` | Habilitado (política por defecto) | Heredada de `HttpClientOptions`. Configuración de reintentos o `false` para deshabilitarlos. |
| `circuitBreaker` | `CircuitBreaker \| CircuitBreakerOptions \| false \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Instancia o configuración de circuit breaker compuesta con timeouts y reintentos. |
| `correlationIdHeader` | `string \| undefined` | `"X-Correlation-Id"` | Heredada de `HttpClientOptions`. Nombre del encabezado de correlación saliente. |
| `generateCorrelationId` | `(() => string) \| undefined` | `crypto.randomUUID()` | Heredada de `HttpClientOptions`. Generador personalizado de ID de correlación. |
| `interceptors` | `readonly HttpInterceptor[] \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Lista ordenada de interceptores. |
| `logger` | `HttpLogger \| undefined` | `undefined` | Heredada de `HttpClientOptions`. Logger estructural opcional (adjunta interceptor de logging). |
| `fetchImpl` | `typeof fetch \| undefined` | `globalThis.fetch` | Heredada de `HttpClientOptions`. Implementación personalizada de Fetch. |

### `CoHttpNestModule.forRoot(options?)`

| Parámetro | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `options` | `NestHttpModuleOptions` | `{}` | Opciones de configuración del módulo y del cliente. |

**Retorna:** `NestDynamicModuleLike` — `{ module: CoHttpNestModule, global: options.isGlobal ?? true, providers: [{ provide: CO_HTTP_CLIENT_TOKEN, useValue: client }], exports: [CO_HTTP_CLIENT_TOKEN] }`.

### `createNestHttpProvider(options?)`

| Parámetro | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `options` | `NestHttpModuleOptions` | `{}` | Opciones de configuración del cliente (`isGlobal` no aplica en el proveedor independiente). |

**Retorna:** `NestValueProvider<HttpClient>` — `{ provide: CO_HTTP_CLIENT_TOKEN, useValue: resolveNestClient(options) }`.

### `createNestHttpMiddleware(options?)`

Delega directamente en `createExpressHttpMiddleware(options)` de `@co-company/http/express`.

| Parámetro | Tipo | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `options` | `ExpressHttpAdapterOptions` | `{}` | Acepta `HttpClientOptions`, `client?: HttpClient`, `correlationHeader?: string` (por defecto `"X-Correlation-Id"`) y `validateUuid?: boolean` (por defecto `false`). |

**Retorna:** `(req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFn) => void`

**Comportamiento en tiempo de ejecución del middleware:**
1. Resuelve el `HttpClient` base de forma diferida en cada petición.
2. Lee el encabezado de correlación entrante sin distinción entre mayúsculas y minúsculas desde `req.headers` (primer elemento no vacío tras `trim()` si es `string[]`).
3. Valida el ID contra `/^[A-Za-z0-9._:/-]{1,128}$/` (y formato UUID `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i` cuando `validateUuid: true`). Genera un ID nuevo mediante `crypto.randomUUID()` (con respaldo en `crypto.getRandomValues()` y un valor basado en `Temporal`) si falta o no es válido.
4. Asigna `req.correlationId = correlationId`.
5. Invoca `res.setHeader?.(headerName, correlationId)`.
6. Adjunta `req.http = baseClient.extend({ generateCorrelationId: () => correlationId, correlationIdHeader: headerName })`, preservando el circuit breaker y la configuración del cliente padre.
7. Invoca `next()`.

### Resolución diferida y comportamiento de errores

- **Resolución diferida (`resolveNestClient`):** Si se pasa `options.client` o `isHttpClientConfigured()` ya es `true` cuando se invoca `forRoot()` / `createNestHttpProvider()`, el cliente se resuelve de inmediato. De lo contrario, se devuelve un `Proxy` dinámico alrededor de `HttpClient.prototype` para que cualquier llamada posterior a `configureHttpClient(...)` durante el arranque se refleje automáticamente en el primer acceso a propiedades o métodos.
- **Errores lanzados:** Ninguno de los helpers exportados (`CoHttpNestModule.forRoot`, `createNestHttpProvider`, `createNestHttpMiddleware`) lanza errores síncronos al registrarse. Las peticiones salientes ejecutadas mediante el `HttpClient` inyectado o adjuntado rechazan con clases de `@co-company/http/errors` (`HttpError`, `HttpTimeoutError`, `HttpAbortError`, `HttpNetworkError`, `CircuitBreakerOpenError`).

---

## Ejemplos

### 1. Inicio rápido — Módulo dinámico global e inyección en controlador

```ts
// app.module.ts
import { Module } from '@nestjs/common';
import { CoHttpNestModule } from '@co-company/http/nestjs';
import { OrdersController } from './orders.controller.js';

@Module({
  imports: [
    CoHttpNestModule.forRoot({
      baseUrl: 'https://orders.internal.example/v1',
      timeoutMs: 8_000,
      defaultHeaders: { 'X-Service': 'gateway-api' },
    }),
  ],
  controllers: [OrdersController],
})
export class AppModule {}
```

```ts
// orders.controller.ts
import { Controller, Get, Inject, Param } from '@nestjs/common';
import type { HttpClient } from '@co-company/http';
import { CO_HTTP_CLIENT_TOKEN } from '@co-company/http/nestjs';

interface OrderSummary {
  id: string;
  status: string;
  fetchedAt: string;
}

@Controller('orders')
export class OrdersController {
  constructor(@Inject(CO_HTTP_CLIENT_TOKEN) private readonly http: HttpClient) {}

  @Get(':id')
  async getOrder(@Param('id') id: string): Promise<OrderSummary> {
    const order = await this.http.get<{ id: string; status: string }>(`/orders/${id}`);
    return {
      ...order,
      fetchedAt: Temporal.Now.instant().toString(),
    };
  }
}
```

### 2. Proveedor independiente (`createNestHttpProvider`) y módulo local

Usa `createNestHttpProvider()` cuando quieras registrar el cliente dentro de un módulo de funcionalidad sin exponerlo globalmente, o reutilizar una instancia ya configurada de `HttpClient`.

```ts
// billing-http.module.ts
import { Module } from '@nestjs/common';
import { createHttpClient } from '@co-company/http';
import {
  CO_HTTP_CLIENT_TOKEN,
  createNestHttpProvider,
} from '@co-company/http/nestjs';

const billingClient = createHttpClient({
  baseUrl: 'https://billing.internal.example/v2',
  timeoutMs: 12_000,
  retry: { maxRetries: 3, baseDelayMs: 250, jitter: true },
});

@Module({
  providers: [
    // Reutiliza billingClient sin leer ni modificar el estado global de configureHttpClient
    createNestHttpProvider({ client: billingClient }),
  ],
  exports: [CO_HTTP_CLIENT_TOKEN],
})
export class BillingHttpModule {}
```

También puedes limitar el alcance con `CoHttpNestModule.forRoot({ isGlobal: false, baseUrl: '...' })`.

### 3. Middleware de correlación por petición (`createNestHttpMiddleware`)

Adjunta una instancia `req.http` acotada por correlación en cada petición de NestJS sobre Express para que las llamadas salientes propaguen el ID validado y compartan los circuit breakers.

```ts
// app.module.ts
import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { createNestHttpMiddleware } from '@co-company/http/nestjs';
import { CheckoutController } from './checkout.controller.js';

@Module({
  controllers: [CheckoutController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(
        createNestHttpMiddleware({
          baseUrl: 'https://payments.internal.example/v1',
          correlationHeader: 'X-Request-Id',
          validateUuid: true, // reemplaza encabezados que no sean UUID por uno nuevo
        }),
      )
      .forRoutes('*');
  }
}
```

```ts
// checkout.controller.ts
import { Controller, Post, Req } from '@nestjs/common';
import type { HttpClient } from '@co-company/http';

interface RequestWithHttp {
  http: HttpClient;
  correlationId?: string;
}

@Controller('checkout')
export class CheckoutController {
  @Post()
  async submit(@Req() req: RequestWithHttp) {
    // req.http envía automáticamente el encabezado X-Request-Id validado hacia upstream
    const receipt = await req.http.post<{ receiptId: string }>(
      '/charges',
      {
        amountCents: 4_500,
        requestedAt: Temporal.Now.instant().toString(),
      },
      { idempotencyKey: req.correlationId },
    );

    return {
      receiptId: receipt.receiptId,
      correlationId: req.correlationId,
    };
  }
}
```

### 4. Configuración global diferida y manejo de errores

Cuando `CoHttpNestModule.forRoot()` se evalúa antes de `configureHttpClient()`, el proxy devuelto delega automáticamente al cliente global una vez configurado durante el arranque.

```ts
// main.ts
import { NestFactory } from '@nestjs/core';
import { configureHttpClient } from '@co-company/http';
import { AppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
  configureHttpClient({
    baseUrl: 'https://api.internal.example',
    timeoutMs: 6_000,
    circuitBreaker: {
      failureThreshold: 5,
      windowMs: 30_000,
      cooldownMs: 15_000,
    },
  });

  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}

void bootstrap();
```

```ts
// inventory.service.ts
import {
  BadGatewayException,
  GatewayTimeoutException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  CircuitBreakerOpenError,
  HttpError,
  HttpTimeoutError,
  type HttpClient,
} from '@co-company/http';
import { CO_HTTP_CLIENT_TOKEN } from '@co-company/http/nestjs';

@Injectable()
export class InventoryService {
  constructor(@Inject(CO_HTTP_CLIENT_TOKEN) private readonly http: HttpClient) {}

  async getStock(sku: string): Promise<{ sku: string; available: number; checkedAt: string }> {
    try {
      const stock = await this.http.get<{ sku: string; available: number }>(`/stock/${sku}`);
      return { ...stock, checkedAt: Temporal.Now.instant().toString() };
    } catch (error) {
      if (error instanceof CircuitBreakerOpenError) {
        throw new ServiceUnavailableException(
          `Upstream de inventario pausado; reintenta en ${error.retryAfterMs}ms`,
        );
      }
      if (error instanceof HttpTimeoutError) {
        throw new GatewayTimeoutException(`Timeout de inventario tras ${error.timeoutMs}ms`);
      }
      if (error instanceof HttpError) {
        throw new BadGatewayException(`Inventario respondió HTTP ${error.status}`);
      }
      throw error;
    }
  }
}
```
