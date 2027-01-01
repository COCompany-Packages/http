# Registro de Cambios — `@co-company/http`

> **Idioma:** [English](./CHANGELOG.md) | **Español**

Todas las publicaciones automáticas en npm y cambios de `@co-company/http` se registran en este archivo.

<!-- releases -->

## [v1.3.0] - 2027-01-01

- **Paquete npm:** [`@co-company/http@1.3.0`](https://www.npmjs.com/package/@co-company/http/v/1.3.0)
- **Publicado en (UTC):** `2027-01-01T01:21:01.554092041Z`
- **Tipo de versión:** `minor` | **Pipeline:** GitHub Actions | **Commit:** `269622d`

### Nuevas funcionalidades
- feat: docs (`269622d`)

## [v1.2.1] - 2026-12-27

- **Paquete npm:** [`@co-company/http@1.2.1`](https://www.npmjs.com/package/@co-company/http/v/1.2.1)
- **Publicado en (UTC):** `2026-12-27T23:31:12.292791016Z`
- **Tipo de versión:** `patch` | **Pipeline:** GitHub Actions | **Commit:** `3231260`

### Correcciones
- fix: bugs (`ac979e4`)

### Mantenimiento y otros cambios
- Merge branch 'main' of https://github.com/COCompany-Packages/http (`3231260`)

## [v1.2.0] - 2026-12-26

- **Paquete npm:** [`@co-company/http@1.2.0`](https://www.npmjs.com/package/@co-company/http/v/1.2.0)
- **Publicado en (UTC):** `2026-12-26T21:00:39.196580078Z`
- **Tipo de versión:** `minor` | **Pipeline:** GitHub Actions | **Commit:** `6f1c855`

### Nuevas funcionalidades
- feat: http global object, adapters update (`6f1c855`)

## [v1.1.1] - 2026-12-24

- **Paquete npm:** [`@co-company/http@1.1.1`](https://www.npmjs.com/package/@co-company/http/v/1.1.1)
- **Publicado en (UTC):** `2026-12-24T20:30:51.386761963Z`
- **Tipo de versión:** `patch` | **Pipeline:** GitHub Actions | **Commit:** `315aef1`

### Mantenimiento y otros cambios
- docs: documentation for any functions (`315aef1`)

## [v1.1.0] - 2026-12-23

- **Paquete npm:** [`@co-company/http@1.1.0`](https://www.npmjs.com/package/@co-company/http/v/1.1.0)
- **Publicado en (UTC):** `2026-12-23T19:42:59.869746094Z`
- **Tipo de versión:** `minor` | **Pipeline:** GitHub Actions | **Commit:** `8e59918`

### Nuevas funcionalidades
- feat: integration (`8e59918`)

## [Sin publicar]

### Arquitectura del paquete
- Cliente `HttpClient` basado en Fetch (`@co-company/http`) con reintentos exponenciales + *jitter*, `Retry-After` (TC39 `Temporal`), `X-Correlation-Id`, `Idempotency-Key`, OAuth2 `client_credentials` (`@co-company/http/oauth2`) y errores tipados (`@co-company/http/errors`).
- API extensible de interceptores personalizados (`createInterceptor`, `createRequestInterceptor`, `createResponseInterceptor`, `createErrorInterceptor`, `composeInterceptors`, registro dinámico `client.use()`/`useRequest()`/`useResponse()`/`useError()`/`removeInterceptor()`, filtros `match` por ruta/método/host, transformación de respuestas y recuperación o reemplazo de errores).
- `CircuitBreaker` de 3 estados (`@co-company/http/circuit-breaker`) con ventana deslizante `Temporal`, cooldown, configuración por host/ruta y eventos observables vía `@co-company/logger`.
- Adaptadores de frameworks verificados con pruebas E2E reales: Angular (`>=22.0.0 <24.0.0`), Express, NestJS, Fastify, Hono y Koa.
- Controles de calidad: pruebas con Vitest, ESLint (`no-console: "error"`) y documentación API con TypeDoc (`npm run docs:api`).
