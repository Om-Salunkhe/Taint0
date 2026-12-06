// Messages, quotes, the fraud score, quote selection, the topic bus's checks, and the store's learning record.
import assert from 'node:assert/strict';
import { Wallet } from 'ethers';
import { Bus, payerProblem } from '../src/bus.js';
import { loadFileConfig } from '../src/config.js';
import { fraudScore, usdToMicro } from '../src/fraud.js';
import { Mirror } from '../src/hedera.js';
import { hederaKey, evmWallet } from '../src/keys.js';
import { encode, EvidenceMsg, QuoteMsg, RequestMsg, shortReason } from '../src/messages.js';
import { parseAnswer } from '../src/model.js';
import { quoteDomain, quoteSigner, signQuote } from '../src/quote.js';
import { chooseCover, selectQuotes, type Candidate } from '../src/seller.js';
import { memoryStore, testConfig } from './helpers.js';

const cfg = testConfig();
const p = loadFileConfig().pricing;

// ---- keys: one ECDSA key works for Hedera and EVM ----
const w = Wallet.createRandom();
assert.equal(evmWallet(w.privateKey).address, w.address);
assert.equal(hederaKey(w.privateKey.slice(2)).publicKey.toEvmAddress().toLowerCase(), w.address.slice(2).toLowerCase());

// ---- messages ----
const hash = `0x${'ab'.repeat(32)}`;
const quote: QuoteMsg = {
  v: 1,
  kind: 'quote',
  tradeId: 'tz-abc',
  insurer: '0.0.1003',
  ens: 'sentinel.taintzero.eth',
  decision: 'quote',
  group: 'A',
  offers: [
    { coverPct: 80, feeBps: 33, shareBps: 10000, startRateBps: 32, lockBps: 3000 },
    { coverPct: 100, feeBps: 40, shareBps: 10000, startRateBps: 38, lockBps: 3000 },
    { coverPct: 150, feeBps: 46, shareBps: 10000, startRateBps: 45, lockBps: 3000 },
  ],
  tradeMicroUsdc: '5600000',
  expiresAt: 1_800_000_000,
  reason: 'Salaried, money held 14 days, pool 20% used',
  traceHash: hash,
  signature: `0x${'cd'.repeat(65)}`,
};
assert.equal(QuoteMsg.safeParse(quote).success, true);
assert.ok(Buffer.byteLength(encode(quote)) < 1024, `a three-level menu with signature is ${Buffer.byteLength(encode(quote))} bytes`);
assert.equal(QuoteMsg.safeParse({ ...quote, offers: [...quote.offers, quote.offers[0]] }).success, false, 'at most three offers');
assert.throws(() => encode({ ...quote, reason: 'x'.repeat(2000) }), /limit is 1024/);
assert.equal(QuoteMsg.safeParse({ ...quote, reason: 'x'.repeat(81) }).success, false, 'reason over 80 characters is invalid');
assert.equal(RequestMsg.safeParse({ v: 1, kind: 'request', tradeId: 'bad id!' }).success, false);
assert.equal(shortReason('Short reason'), 'Short reason');
const long = shortReason('Salaried account with money held for fourteen days, low pool use, and a clean buyer record overall');
assert.ok(long.length <= 80 && !long.endsWith(' '), long);

// ---- quotes: sign and verify ----
const insurer = Wallet.createRandom();
const domain = quoteDomain(296);
const sellerAddr = Wallet.createRandom().address;
const stmt = { tradeId: 'tz-abc', insurer: insurer.address, seller: sellerAddr, tradeMicroUsdc: '5600000', tradePaise: '50000', expiresAt: 1_800_000_000, offers: quote.offers };
const sig = await signQuote(insurer, domain, stmt);
assert.equal(quoteSigner(domain, stmt, sig), insurer.address);
assert.equal(quoteSigner(domain, { ...stmt, insurer: insurer.address.toLowerCase() }, sig), insurer.address, 'address case does not matter');
const cheaper = stmt.offers.map((o) => (o.coverPct === 150 ? { ...o, feeBps: 30 } : o));
assert.notEqual(quoteSigner(domain, { ...stmt, offers: cheaper }, sig), insurer.address, 'a changed fee on any level breaks it');
assert.notEqual(quoteSigner(domain, { ...stmt, offers: stmt.offers.slice(1) }, sig), insurer.address, 'dropping a level breaks it');
assert.notEqual(quoteSigner(quoteDomain(296, `0x${'11'.repeat(20)}`), stmt, sig), insurer.address, 'bound to the domain');
assert.notEqual(quoteSigner(domain, { ...stmt, seller: Wallet.createRandom().address }, sig), insurer.address, 'bound to the seller');
assert.notEqual(quoteSigner(domain, { ...stmt, tradePaise: '60000' }, sig), insurer.address, 'bound to the rupee amount');

// ---- model answers ----
assert.deepEqual(parseAnswer('{"decision":"quote","offers":[{"coverPct":100,"feeBps":40,"maxSharePct":100}],"reason":"ok"}'), {
  ok: true,
  answer: { decision: 'quote', offers: [{ coverPct: 100, feeBps: 40, maxSharePct: 100 }], reason: 'ok' },
});
assert.equal(parseAnswer('not json').ok, false);
assert.equal(parseAnswer('{"decision":"quote","offers":[{"coverPct":100,"feeBps":0,"maxSharePct":100}],"reason":"x"}').ok, false, 'a quote needs a fee');
assert.equal(parseAnswer('{"decision":"quote","offers":[],"reason":"x"}').ok, false, 'a quote needs an offer');
assert.equal(parseAnswer('{"decision":"maybe","offers":[],"reason":"x"}').ok, false);
const refusal = parseAnswer('{"decision":"refuse","offers":[{"coverPct":80,"feeBps":5,"maxSharePct":5}],"reason":"Burst after quiet days"}');
assert.deepEqual(refusal, { ok: true, answer: { decision: 'refuse', offers: [], reason: 'Burst after quiet days' } }, 'a refusal carries no offers');

// ---- fraud score ----
assert.equal(fraudScore({ salary: true, ageVerified: false, risk: { balanceMultiple: 1, burstSharePct: 0, quietDays: 11 } }, false, p).pattern, 'none');
const mule = fraudScore({ salary: false, ageVerified: false, risk: { balanceMultiple: 1, burstSharePct: 90, quietDays: 13 } }, false, p);
assert.equal(mule.pattern, 'burst_after_quiet');
assert.ok(mule.score >= 90, String(mule.score));
assert.equal(fraudScore({ salary: true, ageVerified: true }, true, p).pattern, 'flagged');
assert.equal(fraudScore({ salary: false, ageVerified: false }, false, p).pattern, 'unknown');
assert.equal(usdToMicro('$0.01'), 10_000n);

// ---- seller's choice: cheapest first, split by largest share, under the fee limit ----
const cand = (insurer: string, feeBps: number, shareBps: number, ts: string, coverPct = 100): Candidate => ({
  insurer,
  coverPct,
  feeBps,
  shareBps,
  consensusTs: ts,
  quote: { tradeId: 't', insurer, seller: '0x', tradeMicroUsdc: '1', tradePaise: '1', expiresAt: 1, offers: [] },
  signature: '0x',
  offerIndex: 0,
});
const pick = selectQuotes([cand('vanguard', 44, 10000, '3'), cand('alpha', 23, 4000, '2'), cand('sentinel', 38, 10000, '1')], 300);
assert.deepEqual(pick.chosen.map((c) => [c.insurer, c.takeBps]), [['alpha', 4000], ['sentinel', 6000]]);
assert.equal(pick.coveredBps, 10000);
assert.ok(Math.abs(pick.weightedFeeBps - 32) < 1e-9);
assert.equal(selectQuotes([cand('alpha', 400, 10000, '1')], 300).coveredBps, 0, 'over the seller fee limit');
assert.deepEqual(selectQuotes([cand('a', 50, 10000, '2'), cand('b', 50, 10000, '1')], 300).chosen[0].insurer, 'b', 'ties go to the earlier quote');
// The seller's lead insurer goes first, even when dearer; the cheapest others fill the rest.
const led = selectQuotes([cand('vanguard', 44, 7000, '3'), cand('alpha', 23, 4000, '2'), cand('sentinel', 38, 10000, '1')], 300, 'vanguard');
assert.deepEqual(led.chosen.map((c) => [c.insurer, c.takeBps]), [['vanguard', 7000], ['alpha', 3000]]);
assert.deepEqual(selectQuotes([cand('vanguard', 400, 10000, '1'), cand('alpha', 23, 10000, '2')], 300, 'vanguard').chosen.map((c) => c.insurer), ['alpha'], 'a lead over the fee limit is skipped');

// ---- the seller's cover rule (100% preferred; 150% if ≤ 10 bps more; 80% only as a fallback) ----
const seller = loadFileConfig().seller;
const menu = (f100: number, f150: number, f80 = 30) => [
  cand('sentinel', f100, 10000, '1', 100),
  cand('sentinel', f150, 10000, '1', 150),
  cand('sentinel', f80, 10000, '1', 80),
];
assert.equal(chooseCover(menu(38, 45), seller)?.coverPct, 150, '7 bps more for 50% more cover: upgrade');
assert.equal(chooseCover(menu(38, 60), seller)?.coverPct, 100, '22 bps more: stay at 100%');
assert.equal(chooseCover([cand('alpha', 900, 10000, '1', 80)], seller)?.coverPct, undefined, 'over the fee limit even at 80%');
assert.equal(chooseCover([cand('alpha', 250, 10000, '1', 80)], seller)?.coverPct, 80, 'only 80% on offer: fallback');
assert.equal(chooseCover([cand('vanguard', 120, 10000, '1', 150), cand('vanguard', 50, 10000, '1', 80)], seller)?.coverPct, 150, 'no 100%: 150% before 80%');
assert.equal(chooseCover([cand('vanguard', 40, 5000, '1', 100)], seller), undefined, 'half the cover is not cover');

// ---- the bus: schema and payer checks ----
assert.equal(payerProblem(cfg, 'requests', {} as never, cfg.accounts.buyer.id), undefined);
assert.match(payerProblem(cfg, 'requests', {} as never, cfg.accounts.alpha.id)!, /not the buyer/);
assert.equal(payerProblem(cfg, 'quotes', { ...quote, insurer: cfg.accounts.sentinel.id }, cfg.accounts.sentinel.id), undefined);
assert.match(payerProblem(cfg, 'quotes', { ...quote, insurer: cfg.accounts.sentinel.id }, cfg.accounts.alpha.id)!, /paid by/);
assert.match(payerProblem(cfg, 'quotes', { ...quote, insurer: '0.0.999' }, '0.0.999')!, /unregistered/);

const store = memoryStore();
const lines: string[] = [];
const bus = new Bus(cfg, new Mirror('http://mirror.invalid'), store, (l) => lines.push(l));
const seen: string[] = [];
bus.on('quotes', (q) => void seen.push(q.ens));
const meta = (seq: number, payer: string) => ({ topic: 'quotes' as const, seq, payer, consensusTs: `1800000000.00000000${seq}`, consensusAt: new Date() });
bus.accept('quotes', JSON.stringify({ ...quote, insurer: cfg.accounts.sentinel.id }), meta(1, cfg.accounts.sentinel.id));
bus.accept('quotes', JSON.stringify({ ...quote, insurer: cfg.accounts.sentinel.id }), meta(2, cfg.accounts.alpha.id));
bus.accept('quotes', 'not json', meta(3, cfg.accounts.sentinel.id));
bus.accept('quotes', JSON.stringify({ ...quote, offers: [{ ...quote.offers[0], feeBps: -1 }], insurer: cfg.accounts.sentinel.id }), meta(4, cfg.accounts.sentinel.id));
await bus.stop();
assert.deepEqual(seen, ['sentinel.taintzero.eth'], 'only the valid, correctly paid quote is handled');
assert.equal(store.messages('quotes', 'tz-abc').length, 1);
assert.equal(lines.length, 3, lines.join('\n'));

// ---- store: policies, reserved cover, learning record ----
const pol = (tradeId: string, coverPct: number, tradeMicro: string, shareBps: number) => ({
  agent: 'alpha' as const,
  tradeId,
  group: 'B' as const,
  coverPct,
  tradeMicro,
  tradePaise: '50000',
  coverMicro: ((BigInt(tradeMicro) * BigInt(coverPct)) / 100n).toString(),
  shareBps,
  feeBps: 67,
  startAt: 1,
  endAt: 2,
  status: 'active' as const,
});
store.savePolicy(pol('t1', 150, '10000000', 5000));
store.savePolicy(pol('t2', 100, '4000000', 10000));
assert.equal(store.reservedMicro('alpha'), 7_500_000n + 4_000_000n, '150% cover reserves 1.5× the trade');
store.savePolicy({ ...store.policy('alpha', 't1')!, status: 'claimed', closedAt: 3, heldPaise: '200000' });
store.savePolicy({ ...store.policy('alpha', 't2')!, status: 'closed', closedAt: 3 });
assert.deepEqual(store.groupRecord('alpha', 'B'), { policies: 2, claims: 1 });
assert.deepEqual(store.excessRecord('alpha'), { claims: 1, beyondTrade: 1 }, '₹2,000 held on a ₹500 trade');
assert.equal(store.reservedMicro('alpha'), 0n);
store.saveX402({ payer: '0.0.1005', payee: '0.0.1004', tradeId: 't1', amountMicro: '10000', txId: '0.0.1005@1.2' });
assert.equal(store.x402Spent('0.0.1005', '2000-01-01T00:00:00.000Z'), 10_000n);

// ---- Evidence messages carry the Reclaim proof hash; older messages without it still parse ----
const ev0 = { v: 1, kind: 'evidence', tradeId: 'tz-1', evidence: 'payment', attestationHash: '0x' + '11'.repeat(32), at: 1 } as const;
assert.equal(EvidenceMsg.safeParse(ev0).success, true, 'without the field');
const ev1 = { ...ev0, evidence: 'hold' as const, holdDate: 1, claimTx: '0x' + '22'.repeat(32), reclaimProofHash: '0x' + '33'.repeat(32) };
assert.equal(EvidenceMsg.parse(ev1).reclaimProofHash, ev1.reclaimProofHash);
assert.ok(encode(EvidenceMsg.parse(ev1)).length < 1024, 'fits the topic limit');
assert.equal(EvidenceMsg.safeParse({ ...ev0, reclaimProofHash: 'nope' }).success, false);

console.log('units: all checks passed');
