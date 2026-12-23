import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const tmp = mkdtempSync(join(tmpdir(), 'co-http-integration-'));

try {
  // 1. Verify dual ESM + CJS dist exports directly
  const esmRoot = await import(pathToFileURL(resolve(ROOT, 'dist/esm/index.js')).href);
  const esmClient = await import(pathToFileURL(resolve(ROOT, 'dist/esm/client/index.js')).href);
  const esmErrors = await import(pathToFileURL(resolve(ROOT, 'dist/esm/errors/index.js')).href);
  const esmRetry = await import(pathToFileURL(resolve(ROOT, 'dist/esm/retry/index.js')).href);
  const esmInterceptors = await import(pathToFileURL(resolve(ROOT, 'dist/esm/interceptors/index.js')).href);
  const esmOAuth2 = await import(pathToFileURL(resolve(ROOT, 'dist/esm/oauth2/index.js')).href);
  const esmBreaker = await import(pathToFileURL(resolve(ROOT, 'dist/esm/circuit-breaker/index.js')).href);
  const esmAngular = await import(pathToFileURL(resolve(ROOT, 'dist/esm/adapters/angular.js')).href);
  const esmExpress = await import(pathToFileURL(resolve(ROOT, 'dist/esm/adapters/express.js')).href);

  assert.equal(typeof esmRoot.createHttpClient, 'function');
  assert.equal(typeof esmClient.HttpClient, 'function');
  assert.equal(typeof esmErrors.isHttpError, 'function');
  assert.equal(typeof esmErrors.isCircuitBreakerOpenError, 'function');
  assert.equal(typeof esmRetry.parseRetryAfterMs, 'function');
  assert.equal(typeof esmBreaker.CircuitBreaker, 'function');
  assert.equal(typeof esmInterceptors.createBearerAuthInterceptor, 'function');
  assert.equal(typeof esmOAuth2.OAuth2ClientCredentialsProvider, 'function');
  assert.equal(typeof esmAngular.provideCoHttpClient, 'function');
  assert.equal(typeof esmExpress.createExpressHttpMiddleware, 'function');

  // Quick ESM runtime smoke check with mocked fetch
  const client = esmRoot.createHttpClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  const esmData = await client.get('/ping');
  assert.deepEqual(esmData, { ok: true });

  const require = createRequire(import.meta.url);
  const cjsRoot = require(resolve(ROOT, 'dist/cjs/index.cjs'));
  const cjsRetry = require(resolve(ROOT, 'dist/cjs/retry/index.cjs'));
  assert.equal(typeof cjsRoot.HttpClient, 'function');
  assert.equal(cjsRetry.parseRetryAfterMs('5'), 5000);

  // 2. Pack tarball and verify package contents
  const cacheDir = join(tmp, 'npm-cache');
  const packOut = execSync(`npm pack --pack-destination "${tmp}" --cache "${cacheDir}"`, {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim();
  const tgzName = packOut.split(/\r?\n/).pop();
  assert.ok(tgzName && existsSync(join(tmp, tgzName)), `Packed tarball not found: ${packOut}`);

  // Verify package.json exports targets exist on disk
  const pkg = require(resolve(ROOT, 'package.json'));
  for (const [subpath, target] of Object.entries(pkg.exports)) {
    for (const key of ['types', 'import', 'require']) {
      if (target[key]) {
        assert.ok(existsSync(resolve(ROOT, target[key])), `Missing export ${subpath} (${key}): ${target[key]}`);
      }
    }
  }

  writeFileSync(join(tmp, 'verified.txt'), tgzName);
  console.log(`Integration smoke test passed for @co-company/http (${tgzName}).`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
