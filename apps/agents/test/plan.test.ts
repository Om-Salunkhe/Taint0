// Duration pricing, the premium taken from the sale, the payment link and the matching agent.
import assert from 'node:assert/strict';
import type { EvidenceClient } from '../src/evidence.js';
import { Matcher, rankMatches, type Listing } from '../src/matching.js';
import type { Pools } from '../src/pools.js';
import { fitSale } from '../src/premium.js';
import { durationFactor, startingRateBps } from '../src/pricing.js';
import { chooseCover, type Candidate, type Seller } from '../src/seller.js';
import type { Buyer } from '../src/buyer.js';
import { upiPaymentUri } from '../src/upi.js';
import { evidenceStub, fakeChain, memoryStore, ROWS, signedTrade, testConfig } from './helpers.js';

const cfg = testConfig();
const day = 86_400;

// ---- Longer cover costs more ----
assert.equal(cfg.pricing.durationBaseDays, 7);
assert.equal(durationFactor(3_600, 7), 1, 'short cover is not discounted');
assert.equal(durationFactor(7 * day, 7), 1);
assert.equal(durationFactor(14 * day, 7), 2);
const sentinel = { pd: 0.004, lgd: 0.5, rCap: 0.02, utilization: 0.2, marginBps: 10, durationBaseDays: 7 };
assert.deepEqual([7, 14, 30].map((d) => startingRateBps({ ...sentinel, coverSeconds: d * day })), [38, 76, 162.86]);
assert.equal(startingRateBps(sentinel), 38, 'no length given: the base rate');

// ---- The seller's chosen level ----
const offer = (coverPct: number, feeBps: number) => ({ insurer: '0.0.1', coverPct, feeBps, shareBps: 10_000, consensusTs: '1' }) as Candidate;
const offers = [offer(80, 30), offer(100, 40), offer(150, 90)];
assert.equal(chooseCover(offers, cfg.seller)!.coverPct, 100, 'the rule: 150% costs too much more');
assert.equal(chooseCover(offers, cfg.seller, 150)!.coverPct, 150);
assert.equal(chooseCover(offers, cfg.seller, 80)!.coverPct, 80);
assert.equal(chooseCover([offer(100, 40)], cfg.seller, 80), undefined, 'never a level the seller did not choose');
assert.equal(chooseCover([offer(150, cfg.seller.maxFeeBps + 1)], cfg.seller, 150), undefined, 'the fee limit still holds');

// ---- Premium from the sale ----
const ask = { amountMicro: 100_000_000n, amountPaise: 1_000_000n, maxFeeBps: 300 };
assert.deepEqual(fitSale({ ...ask, balanceMicro: 103_000_000n }), { amountMicro: 100_000_000n, amountPaise: 1_000_000n, reduced: false });
const cut = fitSale({ ...ask, balanceMicro: 100_000_000n });
assert.equal(cut.reduced, true);
assert.ok(cut.amountMicro + (cut.amountMicro * 300n) / 10_000n <= 100_000_000n, 'amount and highest premium fit the balance');
assert.equal(cut.amountPaise, (1_000_000n * cut.amountMicro) / 100_000_000n, 'the same rupee rate');
assert.throws(() => fitSale({ ...ask, balanceMicro: 0n }), /no USDC to sell/);

// ---- The payment link ----
assert.equal(
  upiPaymentUri({ vpa: 'asha@oksbi', name: 'Asha Rao', amountPaise: '48543', tradeId: 'tz-1' }),
  'upi://pay?pa=asha@oksbi&pn=Asha%20Rao&am=485.43&cu=INR&tn=tz-1',
);
assert.equal(upiPaymentUri({ vpa: 'a@b', name: 'x&am=1', amountPaise: '100', tradeId: 't' }).match(/&am=/g)!.length, 1, 'a name cannot add fields');

// ---- Matching: ranking ----
const listing = (listingId: string, extra: Partial<Listing> = {}): Listing => ({
  listingId,
  amountInr: 1_000,
  pricePaisePerUsdc: 10_000,
  buyerWallet: '0x' + '11'.repeat(20),
  status: 'listed',
  proof: { id: 'p', url: 'u' },
  notifications: [],
  group: 'A',
  expiresAt: 2_000,
  ...extra,
});
const fees: Record<string, number> = { A: 38, B: 99, C: 167 };
const ranked = rankMatches(
  [
    listing('safe'),
    listing('pays-more', { group: 'B', pricePaisePerUsdc: 10_150 }),
    listing('too-dear-to-insure', { group: 'C', pricePaisePerUsdc: 11_000 }),
    listing('expired', { expiresAt: 500 }),
    listing('too-small', { amountInr: 50 }),
    listing('proving', { status: 'proving' }),
  ],
  { amountUsdc: 5, coverPct: 100, nowS: 1_000, maxFeeBps: 100 },
  (l) => ({ insurer: 'sentinel', feeBps: fees[l.group!], lockBps: 0 }),
  () => 0,
);
assert.deepEqual(ranked.map((m) => m.listingId), ['pays-more', 'safe'], 'best price after the fee first; unusable listings left out');

// ---- Matching: a listing comes only from a signed bank proof ----
const trades = new Map();
const scripted: Parameters<typeof evidenceStub>[1] = [];
const stub = evidenceStub(trades, scripted);
const store = memoryStore();
const pools = { view: async () => ({ balanceMicro: 100_000_000n, reservedMicro: 0n, utilization: 0, source: 'account' }) } as unknown as Pools;
const contracts = fakeChain();
const noTrades = { startTrade: async () => { throw new Error('not in this test'); } } as unknown as Buyer;
const matcher = new Matcher({ cfg, store, evidence: stub as unknown as EvidenceClient, pools, chain: contracts.chain, buyer: noTrades, seller: { setCoverChoice: () => ({}) } as unknown as Seller, log: () => {} });
const at = new Date().toISOString();
const proof = { id: 'x', tradeId: 'x', check: 'pass_sbi' as const, status: 'success' as const, verificationUrl: 'https://verify.invalid/p', createdAt: at, updatedAt: at, pass: true };
scripted.push(proof);
const { listingId } = await matcher.register({ amountInr: 500, pricePaisePerUsdc: 10_000, buyerWallet: '0x' + '22'.repeat(20) });
assert.equal(stub.started.at(-1)!.body.check, 'pass_sbi');
trades.set(listingId, signedTrade(listingId, 500, ROWS.salaried, '30123456790'));
await matcher.finish(listingId);
assert.equal(matcher.get(listingId)!.status, 'listed', matcher.get(listingId)!.reason);
assert.equal(matcher.get(listingId)!.group, 'A');
const found = await matcher.matches({ amountUsdc: 5, coverPct: 100, coverSeconds: 3_600 });
assert.deepEqual(found.map((m) => [m.listingId, m.group, m.fee.insurer]), [[listingId, 'A', 'alpha']]);
assert.equal(JSON.stringify(found).includes(matcher.get(listingId)!.buyerId!), false, 'the private buyer ID stays private');
scripted.push({ ...proof, pass: false });
const bad = await matcher.register({ amountInr: 500, pricePaisePerUsdc: 10_000, buyerWallet: '0x' + '22'.repeat(20) });
await matcher.finish(bad.listingId);
assert.equal(matcher.get(bad.listingId)!.status, 'rejected');

console.log('plan: all checks passed');
