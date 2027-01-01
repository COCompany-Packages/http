# Changelog — `@co-company/http`

> **Language:** **English** | [Español](./CHANGELOG.es.md)

All automated npm releases and changes for `@co-company/http` are recorded in this file.

<!-- releases -->

## [v1.3.0] - 2027-01-01

- **npm package:** [`@co-company/http@1.3.0`](https://www.npmjs.com/package/@co-company/http/v/1.3.0)
- **Published at (UTC):** `2027-01-01T01:21:01.554092041Z`
- **Release type:** `minor` | **Pipeline:** GitHub Actions | **Commit:** `269622d`

### Features
- feat: docs (`269622d`)

## [v1.2.1] - 2026-12-27

- **npm package:** [`@co-company/http@1.2.1`](https://www.npmjs.com/package/@co-company/http/v/1.2.1)
- **Published at (UTC):** `2026-12-27T23:31:12.292791016Z`
- **Release type:** `patch` | **Pipeline:** GitHub Actions | **Commit:** `3231260`

### Fixes
- fix: bugs (`ac979e4`)

### Maintenance & Other Changes
- Merge branch 'main' of https://github.com/COCompany-Packages/http (`3231260`)

## [v1.2.0] - 2026-12-26

- **npm package:** [`@co-company/http@1.2.0`](https://www.npmjs.com/package/@co-company/http/v/1.2.0)
- **Published at (UTC):** `2026-12-26T21:00:39.196580078Z`
- **Release type:** `minor` | **Pipeline:** GitHub Actions | **Commit:** `6f1c855`

### Features
- feat: http global object, adapters update (`6f1c855`)

## [v1.1.1] - 2026-12-24

- **npm package:** [`@co-company/http@1.1.1`](https://www.npmjs.com/package/@co-company/http/v/1.1.1)
- **Published at (UTC):** `2026-12-24T20:30:51.386761963Z`
- **Release type:** `patch` | **Pipeline:** GitHub Actions | **Commit:** `315aef1`

### Maintenance & Other Changes
- docs: documentation for any functions (`315aef1`)

## [v1.1.0] - 2026-12-23

- **npm package:** [`@co-company/http@1.1.0`](https://www.npmjs.com/package/@co-company/http/v/1.1.0)
- **Published at (UTC):** `2026-12-23T19:42:59.869746094Z`
- **Release type:** `minor` | **Pipeline:** GitHub Actions | **Commit:** `8e59918`

### Features
- feat: integration (`8e59918`)

## [Unreleased]

### Package Architecture
- Fetch-based `HttpClient` (`@co-company/http`) with exponential backoff + jitter retries, `Retry-After` (TC39 `Temporal`), `X-Correlation-Id`, `Idempotency-Key`, OAuth2 `client_credentials` (`@co-company/http/oauth2`), and structured errors (`@co-company/http/errors`).
- Extensible custom interceptors API (`createInterceptor`, `createRequestInterceptor`, `createResponseInterceptor`, `createErrorInterceptor`, `composeInterceptors`, dynamic `client.use()`/`useRequest()`/`useResponse()`/`useError()`/`removeInterceptor()`, route/method/host `match` filtering, response transformation, and error replacement/fallback recovery).
- Three-state `CircuitBreaker` (`@co-company/http/circuit-breaker`) with sliding `Temporal` window, cooldown, per-host/per-route policies, and observable events via `@co-company/logger`.
- Framework adapters with verified end-to-end integration tests: Angular (`>=22.0.0 <24.0.0`), Express, NestJS, Fastify, Hono, and Koa.
- Quality gates: Vitest test suite, ESLint (`no-console: "error"`), and TypeDoc API documentation (`npm run docs:api`).
