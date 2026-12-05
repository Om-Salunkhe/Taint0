// The API's token: required to listen beyond this machine, and then on every route but /health.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { apiServer } from '../src/api.js';
import { memoryStore, testConfig } from './helpers.js';

type Deps = Parameters<typeof apiServer>[0];
const build = (apiHost: string, apiToken?: string) =>
  apiServer({ cfg: { ...testConfig(), apiHost, apiToken }, store: memoryStore() } as unknown as Deps);

assert.throws(() => build('0.0.0.0'), /Set API_TOKEN/, 'no open API on a public interface');
assert.doesNotThrow(() => build('127.0.0.1'));

const token = 'test-token-'.padEnd(32, 'x');
const server = build('0.0.0.0', token).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const status = async (path: string, authorization?: string, method = 'GET') =>
  (await fetch(`${base}${path}`, { method, headers: authorization ? { authorization } : {} })).status;

assert.equal(await status('/health'), 200, 'health stays open for the host');
assert.equal(await status('/trades'), 401);
assert.equal(await status('/trades', 'Bearer wrong'), 401);
assert.equal(await status('/trades', token), 401, 'the Bearer scheme is part of it');
assert.equal(await status('/recovery/tz-1/write-off', undefined, 'POST'), 401);
assert.equal(await status('/no-such-route', `Bearer ${token}`), 404, 'the right token gets through');
server.close();
console.log('api: all checks passed');
