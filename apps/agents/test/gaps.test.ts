// The six features after contracts v3: the buyer's review, cleared buyers allowed back, lock-aware prices, trading with
// a matched buyer's own wallet, the paid auto-match with notifications, and the letter for the seller's wallet only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Client } from '@hiero-ledger/sdk';
import { Wallet } from 'ethers';
import type OpenAI from 'openai';
import { apiServer } from '../src/api.js';
import { Buyer, type BuyerTrade } from '../src/buyer.js';
import { ContractsNotReady } from '../src/chain.js';
import type { EvidenceClient, EvidenceProof } from '../src/evidence.js';
import type { Mirror } from '../src/hedera.js';
import { letterAccessError, letterMessage } from '../src/letter.js';
import { allowedNotifyUrl, Matcher } from '../src/matching.js';
import type { Pools } from '../src/pools.js';
import { startingRateBps } from '../src/pricing.js';
import { Recovery } from '../src/recovery.js';
import { buyerStanding } from '../src/review.js';
import type { Seller } from '../src/seller.js';
import type { PolicyRecord } from '../src/store.js';
import { evidenceStub, fakeChain, memoryStore, ROWS, signedTrade, testConfig } from './helpers.js';

const cfg = testConfig();

// ---- 3. Prices count the lock: it pays the first part of a claim, before pool money ----
const sentinelA = { pd: 0.004, lgd: 0.5, rCap: 0.02, utilization: 0.2, marginBps: 10 };
assert.equal(startingRateBps(sentinelA), 38);
assert.equal(startingRateBps({ ...sentinelA, lockBps: 1000 }), 36, 'a 10% lock takes 10% off the first 100% of cover');
assert.equal(startingRateBps({ ...sentinelA, coverPct: 80, lockBps: 3000 }), 26.4, 'only 50% of an 80% cover is at the pool');
assert.equal(startingRateBps({ ...sentinelA, coverPct: 80, lockBps: 10_000 }), startingRateBps({ ...sentinelA, coverPct: 80, pd: 0 }), 'no loss left for the pool');

// ---- 2. A buyer's standing comes from the verdicts on earlier trades ----
const store = memoryStore();
const contracts = fakeChain();
const policy = (tradeId: string, buyerId: string, status: PolicyRecord['status']): PolicyRecord => ({
  agent: 'sentinel', tradeId, buyerId, group: 'A', coverPct: 100, tradeMicro: '1000000', tradePaise: '10000', coverMicro: '1000000', shareBps: 10_000, feeBps: 40, startAt: 1, endAt: 2, status,
});
const id = (n: number) => `0x${String(n).padStart(64, '0')}`;
assert.deepEqual(await buyerStanding(store, contracts.chain, id(1)), { ok: true, cleared: 0 }, 'a new buyer');
store.savePolicy(policy('tz-s1', id(1), 'claimed'));
assert.deepEqual(await buyerStanding(store, contracts.chain, id(1)), { ok: false, reason: 'A claim was paid on this buyer before' }, 'a claim with no verdict');
contracts.reviews.set('tz-s1', { state: 'Pending', deadline: 9 });
assert.match((await buyerStanding(store, contracts.chain, id(1)) as { reason: string }).reason, /still open/);
contracts.reviews.set('tz-s1', { state: 'Returned', deadline: 9 });
assert.deepEqual(await buyerStanding(store, contracts.chain, id(1)), { ok: true, cleared: 1 }, 'cleared: allowed back');
store.savePolicy(policy('tz-s2', id(1), 'closed'));
contracts.reviews.set('tz-s2', { state: 'Forfeited', deadline: 9 });
assert.match((await buyerStanding(store, contracts.chain, id(1)) as { reason: string }).reason, /Fraud was confirmed/, 'a forfeit without a claim still counts');
store.savePolicy(policy('tz-s3', id(2), 'claimed'));
const down = { reviewOf: async () => { throw new ContractsNotReady('BUYER_LOCK_ADDRESS'); } };
assert.equal((await buyerStanding(store, down, id(2))).ok, false, 'fails closed when the verdict cannot be read');

// ---- 1. The review: the team opens it or approves a forfeit; the agent proposes; past the deadline it is returned ----
const recovery = new Recovery({ cfg, store, evidence: {} as EvidenceClient, chain: contracts.chain, hedera: {} as Client, llm: {} as OpenAI, log: () => {} });
const opened = await recovery.openReview('tz-r1', 'asha (team)', 'Bank letter names the buyer account in a complaint');
assert.equal(contracts.called('openReview').length, 1);
const [, openHash] = contracts.called('openReview')[0].args as [string, string];
assert.match(openHash, /^0x[0-9a-f]{64}$/);
assert.equal(JSON.stringify(contracts.calls).includes('complaint'), false, 'only the hash goes on-chain');
assert.equal(opened.steps[0].reason, 'Bank letter names the buyer account in a complaint');
await recovery.proposeForfeit('tz-r1', 'asha (team)', 'Police confirmed the buyer received the stolen funds');
assert.equal(contracts.called('proposeForfeit').length, 1);
assert.match(recovery.reviewRecord('tz-r1')!.steps[1].note, /confirmForfeit/);
contracts.reviews.set('tz-r1', { state: 'Pending', deadline: 1_000 });
await recovery.sweepReviews(1_000);
assert.equal(contracts.called('finalizeReview').length, 0, 'not on the deadline');
await recovery.sweepReviews(1_001);
assert.deepEqual(contracts.called('finalizeReview').map((c) => c.args), [['recovery', 'tz-r1']], 'returned after the deadline');

// ---- 4 and 5. Matching: the buyer's own wallet, notifications, the paid auto-match ----
assert.equal(allowedNotifyUrl('https://hooks.example.com/tz'), true);
for (const bad of ['http://hooks.example.com', 'https://localhost/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://user:pw@example.com', 'https://intranet']) {
  assert.equal(allowedNotifyUrl(bad), false, bad);
}
const trades = new Map();
const scripted: EvidenceProof[] = [];
const stub = evidenceStub(trades, scripted);
const pools = { view: async () => ({ balanceMicro: 100_000_000n, reservedMicro: 0n, utilization: 0, source: 'account' }) } as unknown as Pools;
const startedTrades: Record<string, unknown>[] = [];
const fakeBuyer = {
  startTrade: async (input: Record<string, unknown>) => {
    startedTrades.push(input);
    return { tradeId: `tz-m${startedTrades.length}`, verificationUrl: 'https://verify.invalid/trade', amountInr: input.amountInr as number, amountUsdc: input.amountUsdc as number, reduced: false };
  },
} as unknown as Buyer;
const choices: [string, number][] = [];
const payees = new Map<string, unknown>();
const fakeSeller = { setCoverChoice: (t: string, c: number) => choices.push([t, c]), setPayee: (t: string, p: unknown) => payees.set(t, p) } as unknown as Seller;
const sent: { url: string; body: Record<string, unknown> }[] = [];
const matcher = new Matcher({
  cfg, store, evidence: stub as unknown as EvidenceClient, pools, chain: contracts.chain, buyer: fakeBuyer, seller: fakeSeller, log: () => {},
  post: async (url, body) => { sent.push({ url, body: body as Record<string, unknown> }); return { ok: true }; },
});
const at = new Date().toISOString();
const passed = { id: 'x', tradeId: 'x', check: 'pass_sbi' as const, status: 'success' as const, verificationUrl: 'https://verify.invalid/p', createdAt: at, updatedAt: at, pass: true };
const ownWallet = Wallet.createRandom().address;
await assert.rejects(matcher.register({ amountInr: 500, pricePaisePerUsdc: 10_000, buyerWallet: ownWallet, notifyUrl: 'http://example.com' }), /https/);
async function list(price: number, notifyUrl?: string) {
  scripted.push(passed);
  const { listingId } = await matcher.register({ amountInr: 500, pricePaisePerUsdc: price, buyerWallet: ownWallet, ...(notifyUrl ? { notifyUrl } : {}) });
  trades.set(listingId, signedTrade(listingId, 500, ROWS.salaried, `3012345${String(price).slice(-4)}`));
  await matcher.finish(listingId);
  return listingId;
}
const l1 = await list(10_000, 'https://hooks.example.com/tz');
assert.equal(matcher.get(l1)!.status, 'listed');
assert.ok(sent.some((s) => s.body.kind === 'listed' && s.url === 'https://hooks.example.com/tz'), 'the buyer is told it is listed');

// A seller picks the match: the trade uses the buyer's own wallet, at the buyer's price, and the buyer is told.
const started = await matcher.startFromMatch(l1, { amountUsdc: 2, coverHours: 1, coverPct: 100, payee: { vpa: 'seller@okaxis' } });
assert.equal(startedTrades[0].buyerWallet, ownWallet);
assert.equal(startedTrades[0].amountInr, 200);
assert.deepEqual(choices, [[started.tradeId, 100]]);
assert.deepEqual(payees.get(started.tradeId), { vpa: 'seller@okaxis' }, "the buyer pays the seller's UPI ID");
assert.equal(matcher.get(l1)!.status, 'matched');
const told = sent.find((s) => s.body.kind === 'matched')!;
assert.equal(told.body.url, 'https://verify.invalid/trade', "the buyer gets the trade's bank sign-in");
await assert.rejects(matcher.startFromMatch(l1, { amountUsdc: 2, coverHours: 1 }), /matched/, 'one trade per listing');
await assert.rejects(matcher.startFromMatch(await list(10_000), { amountUsdc: 6, coverHours: 1 }), /more than the buyer listed/);

// Auto-match: only buyers who paid the fee; the oldest open offer gets the best of them.
const l3 = await list(10_100);
const offer = await matcher.addOffer({ amountUsdc: 1, coverPct: 100, coverHours: 1, payee: { vpa: 'offer@okicici', name: 'Offer Seller' } });
assert.ok(!JSON.stringify(matcher.offers()).includes('offer@okicici'), 'listed offers never carry the UPI ID');
assert.equal(matcher.offer(offer.offerId)!.status, 'open', 'no paid listing yet');
await matcher.markFeePaid(l3, { transaction: '0.0.1@1' });
assert.equal(matcher.offer(offer.offerId)!.status, 'matched');
assert.equal(matcher.offer(offer.offerId)!.listingId, l3);
assert.equal(matcher.get(l3)!.tradeId, matcher.offer(offer.offerId)!.tradeId);
assert.deepEqual(payees.get(matcher.offer(offer.offerId)!.tradeId!), { vpa: 'offer@okicici', name: 'Offer Seller' }, 'the matched trade gets the offer\'s UPI ID');
assert.deepEqual(matcher.get(l3)!.notifications.map((n) => n.kind), ['listed', 'fee_paid', 'matched']);
await assert.rejects(matcher.addOffer({ amountUsdc: 1, coverPct: 90, coverHours: 1 }), /cover must be one of/);

// ---- A registration under 30 minutes old serves the trade: no second bank sign-in ----
const reuseCalls: Record<string, unknown>[] = [];
const sellerWalletAddr = new Wallet(cfg.accounts.seller.key).address;
const reuser = new Matcher({
  cfg, store, evidence: stub as unknown as EvidenceClient, pools, chain: contracts.chain,
  buyer: { ...fakeBuyer, startTradeFromProof: async (input: Record<string, unknown>) => { reuseCalls.push(input); return { tradeId: input.tradeId as string, amountInr: input.amountInr as number, amountUsdc: input.amountUsdc as number, reduced: false }; } } as unknown as Buyer,
  seller: { setCoverChoice: () => ({}), wallet: sellerWalletAddr } as unknown as Seller,
  log: () => {}, post: async () => ({ ok: true }),
});
scripted.push(passed);
const regFresh = await reuser.register({ amountInr: 100, pricePaisePerUsdc: 10_000, buyerWallet: ownWallet });
assert.equal(stub.started.at(-1)!.body.sellerWallet, sellerWalletAddr, 'the registration proof names the seller');
trades.set(regFresh.listingId, signedTrade(regFresh.listingId, 100, ROWS.salaried, '30123456711', ownWallet, sellerWalletAddr));
await reuser.finish(regFresh.listingId);
assert.ok((reuser.get(regFresh.listingId)!.passExpiresAt ?? 0) > Date.now() / 1000, 'the pass expiry is kept');
const board = await reuser.matches({ amountUsdc: 1, coverPct: 100, coverSeconds: 3 * 3600 }, undefined, (l) => l.listingId === regFresh.listingId);
assert.equal(board[0].proofFresh, true);
assert.deepEqual(board[0].offers!.map((o) => ('refused' in o ? o.insurer + ':no' : o.insurer + ':' + o.coverPct)), ['sentinel:100', 'vanguard:100', 'alpha:100'], 'every insurer’s terms');
const before = startedTrades.length;
const reused = await reuser.startFromMatch(regFresh.listingId, { amountUsdc: 1, coverHours: 3 });
assert.equal(reused.tradeId, regFresh.listingId, 'the trade takes the registration’s ID, which the pass is bound to');
assert.equal(reuseCalls.length, 1);
assert.equal(startedTrades.length, before, 'no new bank proof');
assert.equal(reuser.get(regFresh.listingId)!.notifications.at(-1)!.url, undefined, 'nothing to sign in to');
// A different amount, or an old proof, means a new bank proof for the trade.
scripted.push(passed);
const regOther = await reuser.register({ amountInr: 500, pricePaisePerUsdc: 10_000, buyerWallet: ownWallet });
trades.set(regOther.listingId, signedTrade(regOther.listingId, 500, ROWS.salaried, '30123456712', ownWallet, sellerWalletAddr));
await reuser.finish(regOther.listingId);
await reuser.startFromMatch(regOther.listingId, { amountUsdc: 1, coverHours: 3 });
assert.equal(startedTrades.length, before + 1, '₹100 of a ₹500 registration: a new proof');

// ---- 4. The buyer's agent with a matched buyer's own wallet: it never signs for that wallet ----
const buyerAgent = new Buyer({
  cfg, store, evidence: stub as unknown as EvidenceClient, chain: contracts.chain,
  mirror: { evmAddress: async () => Wallet.createRandom().address.toLowerCase(), tokenBalance: async () => 100_000_000n } as unknown as Mirror,
  hedera: {} as Client, log: () => {}, publish: async () => ({ sequence: 1, transactionId: 't' }),
});
scripted.push({ ...passed, pass: false });
const ext = await buyerAgent.startTrade({ amountInr: 100, amountUsdc: 1, coverHours: 1, buyerWallet: ownWallet });
assert.equal(stub.started.at(-1)!.body.buyerWallet, ownWallet, 'the pass is bound to the buyer’s own wallet');
const tb = buyerAgent.get(ext.tradeId)!;
assert.equal(tb.externalWallet, ownWallet);
store.saveWorkflow('buyer', ext.tradeId, { ...tb, phase: 'payment_proving' } satisfies BuyerTrade);
await buyerAgent.markIfSellerSilent(ext.tradeId);
assert.equal(contracts.called('markPaymentStarted').length, 0, 'only the buyer’s wallet can mark payment started');
assert.match(buyerAgent.get(ext.tradeId)!.notes.at(-1)!, /own wallet/);

// ---- 6. The letter: only the seller's wallet, with a fresh signature ----
const sellerKey = new Wallet(cfg.accounts.seller.key);
const now = Date.parse('2026-12-05T12:00:00Z');
const signedAt = new Date(now).toISOString();
const sig = await sellerKey.signMessage(letterMessage('tz-l1', signedAt));
assert.equal(letterAccessError({ tradeId: 'tz-l1', sellerWallet: sellerKey.address, signedAt, signature: sig }, now), undefined);
assert.match(letterAccessError({ tradeId: 'tz-l2', sellerWallet: sellerKey.address, signedAt, signature: sig }, now)!, /only the seller/, 'bound to the trade');
assert.match(letterAccessError({ tradeId: 'tz-l1', sellerWallet: sellerKey.address, signedAt, signature: sig }, now + 11 * 60_000)!, /expired/);
const other = await Wallet.createRandom().signMessage(letterMessage('tz-l1', signedAt));
assert.match(letterAccessError({ tradeId: 'tz-l1', sellerWallet: sellerKey.address, signedAt, signature: other }, now)!, /only the seller/);

const caseL = { tradeId: 'tz-l1', phase: 'letter_ready', pack: {}, packHash: id(5), letter: 'Dear Branch Manager, UTR 412345678901', replyDeadline: '2026-12-25', reminders: [], notes: [] };
const server = apiServer({
  cfg: { ...cfg, apiHost: '127.0.0.1' },
  store,
  buyer: { wallet: ownWallet, get: () => undefined },
  seller: { wallet: sellerKey.address, get: () => undefined },
  recovery: { get: (t: string) => (t === 'tz-l1' ? caseL : undefined) },
} as unknown as Parameters<typeof apiServer>[0]).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const shown = (await (await fetch(`${base}/recovery/tz-l1`)).json()) as Record<string, unknown>;
assert.equal(shown.letter, undefined, 'the case never carries the letter');
assert.equal(shown.letterReady, true);
const post = (body: unknown) => fetch(`${base}/recovery/tz-l1/letter`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const fresh = new Date().toISOString();
assert.equal((await post({ signedAt: fresh, signature: await Wallet.createRandom().signMessage(letterMessage('tz-l1', fresh)) })).status, 403);
const ok = await post({ signedAt: fresh, signature: await sellerKey.signMessage(letterMessage('tz-l1', fresh)) });
assert.equal(ok.status, 200);
assert.match(((await ok.json()) as { letter: string }).letter, /Branch Manager/);
server.close();

// The web app builds the same message for the wallet to sign.
const web = fs.readFileSync(new URL('../../web/src/lib/letter.ts', import.meta.url), 'utf8');
assert.ok(web.includes("`Taint Zero: show the dispute letter for trade ${tradeId}. Signed at ${signedAt}.`"), 'web letterMessage matches the agents');
assert.equal(letterMessage('t', 's'), 'Taint Zero: show the dispute letter for trade t. Signed at s.');

console.log('gaps: all checks passed');
