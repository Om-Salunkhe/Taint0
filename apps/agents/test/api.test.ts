// The API's token: required to listen beyond this machine, and then on every route but /health.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { apiServer } from '../src/api.js';
import { Seller } from '../src/seller.js';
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

// The settings and accounts the web app reads: config/agents.json values and who the agents are, nothing from the chain.
{
  const store = memoryStore();
  store.saveWorkflow('listing', 'reg-1', { listingId: 'reg-1', amountInr: 900, pricePaisePerUsdc: 9000, status: 'listed', proof: { id: 'p', url: 'u' }, group: 'A', buyerId: '0xsecret' });
  const cfg = { ...testConfig(), apiHost: '127.0.0.1' };
  const app = apiServer({ cfg, store, buyer: { wallet: '0xbuyer' }, seller: { wallet: '0xseller' } } as unknown as Deps);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const get = async (path: string) => (await fetch(`${url}${path}`)).json() as Promise<Record<string, any>>;

  const c = await get('/config');
  assert.deepEqual(c.coverLevels, cfg.pricing.coverTiers);
  assert.equal(c.durationBaseDays, cfg.pricing.durationBaseDays);
  assert.equal(c.seller.maxFeeBps, cfg.seller.maxFeeBps);
  assert.deepEqual(c.lockBpsByGroup, cfg.pricing.lockBpsByGroup);
  assert.equal(c.insurers[0].stopLinePct, cfg.insurers.sentinel.stopLinePct);
  assert.deepEqual(c.recovery, cfg.recovery);
  assert.equal(c.coverDuration, undefined, 'contract values come from the contracts, not the agents');

  const a = await get('/accounts');
  assert.equal(a.buyer.evmAddress, '0xbuyer');
  assert.equal(a.seller.accountId, cfg.accounts.seller.id);
  assert.equal(a.seller.usdcBalance, undefined, 'balances are read on-chain');

  const listings = (await get('/listings')) as unknown as Record<string, unknown>[];
  assert.equal(listings.length, 1);
  assert.equal(listings[0]!.buyerId, undefined, 'the buyer ID never leaves the agents');
  srv.close();
}

// The seller's UPI ID: given per trade, served only inside that trade's payment QR code, and only while the buyer pays.
{
  const store = memoryStore();
  const cfg = { ...testConfig(), apiHost: '127.0.0.1' };
  const vpa = 'asha.k@okaxis';
  // The real Seller methods for the UPI ID, on this store; the trade's phase is set by hand below.
  const payees = Object.assign(Object.create(Seller.prototype), { d: { store } }) as Seller;
  const trades = new Map<string, { tradeId: string; phase: string; request: { amountPaise: string } }>();
  let n = 0;
  const seller = {
    wallet: '0xseller',
    setPayee: payees.setPayee.bind(payees),
    payee: payees.payee.bind(payees),
    setCoverChoice: () => {},
    setLeadInsurer: () => {},
    get: (t: string) => trades.get(t),
  };
  const buyer = {
    wallet: '0xbuyer',
    startTrade: async (input: { amountInr: number; amountUsdc: number }) => ({ tradeId: `tz-u${++n}`, verificationUrl: 'https://verify.invalid', amountInr: input.amountInr, amountUsdc: input.amountUsdc, reduced: false }),
    get: () => undefined,
  };
  const app = apiServer({ cfg, store, buyer, seller, recovery: { get: () => undefined } } as unknown as Deps);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const post = (body: unknown) => fetch(`${url}/trades`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const get = async (path: string) => (await fetch(`${url}${path}`)).text();

  const sale = { amountInr: 1234.5, amountUsdc: 13, coverHours: 24 };
  assert.equal((await post(sale)).status, 400, 'the seller must say where to be paid');
  assert.equal((await post({ ...sale, sellerUpiId: 'not-a-upi-id' })).status, 400);
  const { tradeId } = (await (await post({ ...sale, sellerUpiId: vpa, sellerUpiName: 'Asha K' })).json()) as { tradeId: string };

  trades.set(tradeId, { tradeId, phase: 'quoting', request: { amountPaise: '123450' } });
  assert.equal(JSON.parse(await get(`/trades/${tradeId}`)).upiUri, undefined, 'no QR code before the USDC is in escrow');

  trades.set(tradeId, { tradeId, phase: 'insured', request: { amountPaise: '123450' } });
  const shown = await get(`/trades/${tradeId}`);
  assert.equal(JSON.parse(shown).upiUri, `upi://pay?pa=${vpa}&pn=Asha%20K&am=1234.50&cu=INR&tn=${tradeId}`);
  assert.equal(shown.split(vpa).length, 2, 'the UPI ID is in the QR link only');
  for (const path of ['/trades', '/accounts', '/config']) assert.ok(!(await get(path)).includes(vpa), `${path} never carries it`);

  trades.set(tradeId, { tradeId, phase: 'covered', request: { amountPaise: '123450' } });
  assert.equal(JSON.parse(await get(`/trades/${tradeId}`)).upiUri, undefined, 'gone once the payment is proven');
  srv.close();
}

console.log('api: all checks passed');
