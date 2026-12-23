# Changelog — `@co-company/http`

> **Language:** **English** | [Español](./CHANGELOG.es.md)

All automated npm releases and changes for `@co-company/http` are recorded in this file.

<!-- releases -->

## [Unreleased]

### Package Architecture
- Fetch-based `HttpClient` (`@co-company/http`) with exponential backoff + jitter retries, `Retry-After` (TC39 `Temporal`), `X-Correlation-Id`, `Idempotency-Key`, OAuth2 `client_credentials` (`@co-company/http/oauth2`), and structured errors (`@co-company/http/errors`).
- Extensible custom interceptors API (`createInterceptor`, `createRequestInterceptor`, `createResponseInterceptor`, `createErrorInterceptor`, `composeInterceptors`, dynamic `client.use()`/`useRequest()`/`useResponse()`/`useError()`/`removeInterceptor()`, route/method/host `match` filtering, response transformation, and error replacement/fallback recovery).
- Three-state `CircuitBreaker` (`@co-company/http/circuit-breaker`) with sliding `Temporal` window, cooldown, per-host/per-route policies, and observable events via `@co-company/logger`.
- Framework adapters with verified end-to-end integration tests: Angular (`>=22.0.0 <24.0.0`), Express, NestJS, Fastify, Hono, and Koa.
- Quality gates: Vitest test suite, ESLint (`no-console: "error"`), and TypeDoc API documentation (`npm run docs:api`).
