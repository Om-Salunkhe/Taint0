// HTTP contract check with fastify's inject (no network, no Reclaim calls). Run: npm test
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Settings must be in place before the app (and its env) loads.
const dir = mkdtempSync(join(tmpdir(), 'evidence-test-'));
process.env.EVIDENCE_DATA_FILE = join(dir, 'evidence.json');
process.env.CORS_ORIGINS = 'http://localhost:3000';
delete process.env.RECLAIM_ORG_SECRET;

const { buildApp } = await import('../src/app.js');
const app = await buildApp({ logger: false });

try {
  const health = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(health.statusCode, 200);

  const checks = await app.inject({ method: 'GET', url: '/v1/checks' });
  assert.equal(checks.statusCode, 200);
  const ids = checks.json().map((c: { id: string }) => c.id);
  assert.deepEqual(ids, ['pass_sbi', 'details_sbi', 'age_email_sbi', 'upi_sent_sbi', 'upi_received_sbi', 'upi_received_icici', 'upi_received_kotak', 'hold_demo']);
  assert.equal(JSON.stringify(checks.json()).includes('prompt'), false, 'prompts stay server-side');

  const attester = await app.inject({ method: 'GET', url: '/v1/attester' });
  assert.equal(attester.statusCode, 200);
  assert.match(attester.json().signer, /^0x[0-9a-fA-F]{40}$/);
  assert.equal(attester.json().domain.chainId, 296);
  assert.equal(attester.json().riskFeatures.primaryType, 'RiskFeatures');
  assert.equal(attester.json().hold.primaryType, 'HoldAttestation');

  // hold_demo without DEMO_BANK_URL: not configured here, and nothing is started.
  const noBank = await app.inject({ method: 'POST', url: '/v1/trades/t2/proofs', payload: { check: 'hold_demo', amountInr: 100, utr: '412345678901' } });
  assert.equal(noBank.statusCode, 503);
  assert.equal(noBank.json().error.code, 'CHECK_NOT_CONFIGURED');

  // Validation: unknown check, bad amount, bad UTR, bad trade ID. (Unknown fields are stripped, not rejected.)
  const post = (url: string, payload: unknown) => app.inject({ method: 'POST', url, payload: payload as object });
  for (const [url, body] of [
    ['/v1/trades/t1/proofs', { check: 'nope', amountInr: 100 }],
    ['/v1/trades/t1/proofs', { check: 'pass_sbi', amountInr: -5 }],
    ['/v1/trades/t1/proofs', { check: 'upi_sent_sbi', amountInr: 100, utr: 'not a utr!' }],
    ['/v1/trades/bad%20id/proofs', { check: 'pass_sbi', amountInr: 100 }],
  ] as const) {
    const r = await post(url, body);
    assert.equal(r.statusCode, 400, `${url} ${JSON.stringify(body)} → ${r.body}`);
    assert.equal(r.json().error.code, 'BAD_REQUEST');
  }

  // Valid body, but no RECLAIM_ORG_SECRET here: the session can't be created, and no trade is left behind.
  const noSecret = await post('/v1/trades/t1/proofs', { check: 'pass_sbi', amountInr: 100 });
  assert.equal(noSecret.statusCode, 502);
  assert.equal(noSecret.json().error.code, 'SESSION_CREATE_FAILED');

  // 404s share the error shape.
  for (const url of ['/v1/trades/t1', '/v1/proofs/unknown', '/v1/nothing']) {
    const r = await app.inject({ method: 'GET', url });
    assert.equal(r.statusCode, 404, url);
    assert.equal(r.json().error.code, 'NOT_FOUND');
  }

  // A callback for a session this service didn't start is acknowledged and ignored.
  const cb = await post('/reclaim/callback', { sessionId: 'unknown' });
  assert.equal(cb.statusCode, 200);

  // CORS: allowed origin gets headers; others don't.
  const pre = await app.inject({ method: 'OPTIONS', url: '/v1/checks', headers: { origin: 'http://localhost:3000' } });
  assert.equal(pre.statusCode, 204);
  assert.equal(pre.headers['access-control-allow-origin'], 'http://localhost:3000');
  const other = await app.inject({ method: 'GET', url: '/v1/checks', headers: { origin: 'https://evil.example' } });
  assert.equal(other.headers['access-control-allow-origin'], undefined);

  console.log('api: all checks passed');
} finally {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
