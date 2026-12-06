// The insurer pipeline and the seller's decision end to end, offline: real signed bank proofs (evidence service code),
// real pricing per cover level, menu signing and verification; the model replaced by scripted responses; posting
// captured, not sent.
import assert from 'node:assert/strict';
import type OpenAI from 'openai';
import type { Client } from '@hiero-ledger/sdk';
import { Wallet } from 'ethers';
import { attesterInfo } from '../../evidence/src/attester.js';
import { Chain } from '../src/chain.js';
import type { InsurerKey } from '../src/config.js';
import type { EvidenceClient } from '../src/evidence.js';
import { holdHash } from '../src/evidence.js';
import type { FraudCheckBuyer } from '../src/fraud.js';
import { dateToTs, type Mirror } from '../src/hedera.js';
import { Insurer } from '../src/insurer.js';
import { evmWallet } from '../src/keys.js';
import { DecisionMsg, QuoteMsg, type EvidenceMsg } from '../src/messages.js';
import type { Pools, PoolView } from '../src/pools.js';
import { quoteDomain, quoteSigner, signQuote, type QuoteStatement } from '../src/quote.js';
import { Seller } from '../src/seller.js';
import {
  evidenceStub,
  fakeOpenAI,
  fakeChain,
  finalAnswer,
  memoryStore,
  requestFor,
  ROWS,
  signedTrade,
  testConfig,
  toolUse,
  withPaymentAndHold,
} from './helpers.js';

const cfg = testConfig();
const store = memoryStore();
const trades = new Map();
const evidence = evidenceStub(trades) as unknown as EvidenceClient;
// 100 USDC in each pool, 20 already promised: 20% pool use, as in the plan's worked example.
const pool: PoolView = { balanceMicro: 100_000_000n, reservedMicro: 20_000_000n, utilization: 0.2, source: 'account', poolId: 'pool' };
const pools = { view: async () => pool } as unknown as Pools;
// The insurers' contract view: claimSucceeded confirms only the claims registered in `paidClaims`.
const contracts = fakeChain();
const published: { topic: string; body: Record<string, unknown> }[] = [];
const publish = async (topic: string, json: string) => {
  published.push({ topic, body: JSON.parse(json) });
  return { sequence: published.length, transactionId: `0.0.1@${published.length}` };
};
const lastQuote = () => QuoteMsg.parse(published.at(-1)!.body);
// The seller's wallet, as the insurers resolve the request's seller account and sign it into their quotes.
const sellerAddr = evmWallet(cfg.accounts.seller.key).address.toLowerCase();
const mirror = { evmAddress: async (a: string) => (a === cfg.accounts.seller.id ? sellerAddr : `0x${'00'.repeat(20)}`) } as unknown as Mirror;
const levels = (q: QuoteMsg) => q.offers.map((o) => [o.coverPct, o.feeBps, o.shareBps, o.startRateBps]);
const statementOf = (q: QuoteMsg, insurer: string, tradePaise = '50000'): QuoteStatement => ({
  tradeId: q.tradeId,
  insurer,
  seller: sellerAddr,
  tradeMicroUsdc: q.tradeMicroUsdc!,
  tradePaise,
  expiresAt: q.expiresAt!,
  offers: q.offers,
});

function insurer(key: InsurerKey, responses: unknown[], extra: { fraudBuyer?: FraudCheckBuyer } = {}) {
  const fake = fakeOpenAI(responses);
  const agent = new Insurer({
    cfg,
    key,
    store,
    evidence,
    pools,
    hedera: {} as Client,
    llm: fake.client as unknown as OpenAI,
    chain: contracts.chain,
    mirror,
    log: () => {},
    publish,
    ...extra,
  });
  return { agent, fake };
}

const offer = (coverPct: number, feeBps: number, maxSharePct: number) => ({ coverPct, feeBps, maxSharePct });

// ---- Sentinel offers a salaried buyer (group A) all three cover levels ----
const t1 = signedTrade('tz-a1', 500, ROWS.salaried);
trades.set(t1.tradeId, t1);
const req1 = requestFor(cfg, t1, '5600000');
const requestAt = new Date();
const sentinel = insurer('sentinel', [
  toolUse('get_pool_state'),
  finalAnswer({ decision: 'quote', offers: [offer(100, 40, 100), offer(150, 46, 100), offer(80, 33, 100)], reason: 'Salaried, money held 14 days, pool 20% used' }),
]);
await sentinel.agent.onRequest(req1, { consensusAt: requestAt, seq: 1 });
const q1 = lastQuote();
assert.equal(q1.decision, 'quote', JSON.stringify(q1));
assert.equal(q1.group, 'A');
assert.deepEqual(levels(q1), [
  [80, 33, 10000, 32],
  [100, 40, 10000, 38],
  [150, 46, 10000, 45],
], 'sorted by cover level; starting rates 0.32% / 0.38% / 0.45%');
assert.equal(q1.tradeMicroUsdc, '5600000');
assert.equal(q1.insurer, cfg.accounts.sentinel.id);
assert.equal(quoteSigner(quoteDomain(296), statementOf(q1, sentinel.agent.wallet.address), q1.signature!), sentinel.agent.wallet.address, 'one signature over the menu');
assert.equal(store.trace('sentinel', 'tz-a1')?.hash, q1.traceHash, 'the posted hash is the stored step list');
// What the model was asked.
const ask = sentinel.fake.requests[0] as {
  model: string;
  tool_choice: string;
  reasoning: { effort: string };
  store: boolean;
  text: { format: { type: string; strict: boolean; schema: { properties: { offers: { items: { properties: { coverPct: { enum: number[] } } } } } } } };
  tools: { name: string; strict: boolean }[];
  instructions: string;
  input: { content: string }[];
};
assert.equal(ask.model, 'gpt-6-luna');
assert.equal(ask.tool_choice, 'auto');
assert.equal(ask.reasoning.effort, 'low');
assert.equal(ask.store, false);
assert.equal(ask.text.format.type, 'json_schema');
assert.equal(ask.text.format.strict, true);
assert.deepEqual(ask.text.format.schema.properties.offers.items.properties.coverPct.enum, [80, 100, 150]);
assert.deepEqual(ask.tools.map((t) => t.name), ['get_buyer_history', 'get_pool_state', 'get_scorecard']);
assert.match(ask.instructions, /Sentinel/);
assert.match(ask.instructions, /80%, 100%, 150%/);
const asked = JSON.parse(ask.input[0].content);
assert.deepEqual(asked.coverLevels.map((l: { coverPct: number; startRateBps: number }) => [l.coverPct, l.startRateBps]), [
  [80, 32.4],
  [100, 38],
  [150, 45],
]);
assert.equal(asked.pricing.chanceHoldGoesBeyondTrade, 0.6);
assert.equal(asked.pricing.shareOfThatExtraNeverRecovered, 0.25);
assert.equal(JSON.stringify(ask).includes(t1.pass!.attestation.statement.buyerId), false, 'the private buyer ID never reaches the model');

// Already answered: a replay posts nothing.
const before = published.length;
await sentinel.agent.onRequest(req1, { consensusAt: requestAt, seq: 1 });
assert.equal(published.length, before);

// ---- Alpha reads Sentinel's menu and undercuts at 100% and 150%; Vanguard quotes; a forged Vanguard menu ----
store.saveMessage({ topic: 'quotes', seq: 1, tradeId: 'tz-a1', payer: cfg.accounts.sentinel.id, consensusTs: dateToTs(new Date(requestAt.getTime() + 5000)), body: q1 });
const alpha = insurer('alpha', [
  toolUse('read_rival_quotes'),
  finalAnswer({ decision: 'quote', offers: [offer(100, 22, 40), offer(150, 28, 40)], reason: 'Clean salaried buyer; undercut Sentinel' }),
]);
await alpha.agent.onRequest(req1, { consensusAt: requestAt, seq: 1 });
const qa = lastQuote();
assert.deepEqual(levels(qa), [
  [100, 22, 4000, 23],
  [150, 28, 4000, 26],
]);
const rivalStep = store.trace('alpha', 'tz-a1')!.steps.find((s) => (s as { step: string }).step === 'tool read_rival_quotes') as { detail: { offers: unknown[] }[] };
assert.equal(rivalStep.detail[0].offers.length, 3, "Alpha saw Sentinel's whole menu");
store.saveMessage({ topic: 'quotes', seq: 2, tradeId: 'tz-a1', payer: cfg.accounts.alpha.id, consensusTs: dateToTs(new Date(requestAt.getTime() + 7000)), body: qa });

const vanguard = insurer('vanguard', [finalAnswer({ decision: 'quote', offers: [offer(100, 44, 100), offer(150, 50, 100)], reason: 'Salaried, no burst; standard rate' })]);
await vanguard.agent.onRequest(req1, { consensusAt: requestAt, seq: 1 });
const qv = lastQuote();
assert.deepEqual(levels(qv), [
  [100, 44, 10000, 44],
  [150, 50, 10000, 49],
]);
// Forge: a cheaper menu, signed by some other key, posted as Vanguard's.
const forger = Wallet.createRandom();
const forgedOffers = qv.offers.map((o) => ({ ...o, feeBps: 10 }));
const forged = {
  ...qv,
  offers: forgedOffers,
  signature: await signQuote(forger, quoteDomain(296), { ...statementOf(qv, vanguard.agent.wallet.address), offers: forgedOffers }),
};
store.saveMessage({ topic: 'quotes', seq: 3, tradeId: 'tz-a1', payer: cfg.accounts.vanguard.id, consensusTs: dateToTs(new Date(requestAt.getTime() + 8000)), body: forged });

// ---- The seller: 100% would cost 0.33% weighted, 150% 0.39%: 6 bps more, so it upgrades ----
const evm: Record<string, string> = {
  [cfg.accounts.sentinel.id]: sentinel.agent.wallet.address.toLowerCase(),
  [cfg.accounts.vanguard.id]: vanguard.agent.wallet.address.toLowerCase(),
  [cfg.accounts.alpha.id]: alpha.agent.wallet.address.toLowerCase(),
};
const notes: string[] = [];
const seller = new Seller({
  cfg,
  store,
  evidence,
  mirror: { evmAddress: async (a: string) => evm[a] } as unknown as Mirror,
  chain: new Chain(cfg),
  hedera: {} as Client,
  log: (l) => notes.push(l),
  publish,
});
seller.onRequest(req1, { consensusTs: dateToTs(requestAt) });
const decided = await seller.decide('tz-a1');
const dec = DecisionMsg.parse(published.at(-1)!.body);
assert.equal(dec.outcome, 'insured', JSON.stringify(decided?.notes));
assert.equal(dec.coverPct, 150);
assert.deepEqual(dec.chosen, [
  { insurer: cfg.accounts.alpha.id, feeBps: 28, shareBps: 4000 },
  { insurer: cfg.accounts.sentinel.id, feeBps: 46, shareBps: 6000 },
]);
assert.match(dec.reason, /150% cover/);
assert.equal(dec.payBy! - dec.at, cfg.escrow.paymentWindowMinutes * 60, 'the payment deadline rides on the decision');
assert.ok(notes.some((n) => /vanguard.taintzero.eth: signature does not match/.test(n)), 'the forged menu is rejected');
assert.ok(notes.some((n) => /waiting for contracts/.test(n)), 'no contracts: the step says so instead of pretending');

// ---- ENS: with identities on, a correctly signed quote from a name that fails its ENS check doesn't count ----
const ensChecked: string[] = [];
const ensSeller = new Seller({
  cfg,
  store,
  evidence,
  mirror: { evmAddress: async (a: string) => evm[a] } as unknown as Mirror,
  chain: new Chain(cfg),
  hedera: {} as Client,
  log: () => {},
  publish,
  ens: {
    verifySigner: async (name: string, signer: string) => {
      ensChecked.push(`${name}=${signer.toLowerCase()}`);
      return name.startsWith('alpha.') ? "alpha.taintzero.eth is not in taintzero.eth's insurer list" : undefined;
    },
  },
});
const ensView = await ensSeller.validQuotes(seller.get('tz-a1')!, true);
assert.ok(ensView.rejected.some((r) => /^alpha\.taintzero\.eth: ENS: .*insurer list/.test(r)), JSON.stringify(ensView.rejected));
assert.ok(!ensView.valid.some((c) => c.insurer === cfg.accounts.alpha.id), 'a pruned insurer is out of the market');
assert.ok(ensView.valid.some((c) => c.insurer === cfg.accounts.sentinel.id), 'a verified insurer still counts');
assert.ok(ensChecked.includes(`sentinel.taintzero.eth=${sentinel.agent.wallet.address.toLowerCase()}`), 'the signer checked is the quote signer');

// ---- Learning: the decision opens 150% policies; the bank holds ₹2,000 on a ₹500 trade ----
for (const a of [sentinel, alpha, vanguard]) a.agent.onDecision(dec, { consensusAt: new Date() });
const sp = store.policy('sentinel', 'tz-a1')!;
assert.deepEqual([sp.coverPct, sp.coverMicro, sp.shareBps, sp.feeBps], [150, '8400000', 6000, 46]);
assert.equal(store.policy('vanguard', 'tz-a1'), undefined, 'not chosen, no policy');
trades.set('tz-a1', withPaymentAndHold(t1, '412345678901', '30123456789', 2000));
const claimTx = `0x${'cc'.repeat(32)}`;
const holdMsg: EvidenceMsg = { v: 1, kind: 'evidence', tradeId: 'tz-a1', evidence: 'hold', attestationHash: holdHash(attesterInfo(), trades.get('tz-a1').hold.hold), claimTx, at: 0 };
// A hold with no paid claim, or a claim transaction the chain doesn't confirm, teaches nothing.
const { claimTx: _none, ...unpaid } = holdMsg;
await sentinel.agent.onEvidence(unpaid);
await sentinel.agent.onEvidence(holdMsg);
assert.equal(store.policy('sentinel', 'tz-a1')?.status, 'active', 'only a claim confirmed on-chain counts');
contracts.paidClaims.add(`${claimTx}:tz-a1`);
await sentinel.agent.onEvidence(holdMsg);
await alpha.agent.onEvidence(holdMsg);
assert.equal(store.policy('sentinel', 'tz-a1')?.status, 'claimed');
assert.equal(store.policy('sentinel', 'tz-a1')?.heldPaise, '200000');
const card = sentinel.agent.scorecard();
assert.ok(card.groups.A.pdNow > card.groups.A.pdStart, 'one claim raises the learned PD');
assert.ok(card.excessHold.now > card.excessHold.start, 'a hold beyond the trade raises the excess-hold chance');
assert.deepEqual(card.byCoverLevel['150%'], { policies: 1, claims: 1 });
assert.equal(card.claimsPaidUsdc, 5.04, 'pays the smaller of held (22.4 USDC) and cover (8.4 USDC), times its 60% share');
assert.equal(card.feesEarnedUsdc, 0.015456, '5.6 USDC × 0.46% × 60%');
assert.ok(store.pausedUntil('sentinel'), 'Sentinel pauses after a payout');
// The same buyer comes back: refused without asking the model.
const t2 = signedTrade('tz-a2', 500, ROWS.salaried);
trades.set(t2.tradeId, t2);
const again = insurer('sentinel', []);
await again.agent.onRequest(requestFor(cfg, t2, '5600000'), { consensusAt: new Date(), seq: 9 });
assert.match(lastQuote().reason, /Paused|claim was paid/);
assert.equal(again.fake.requests.length, 0);

// ---- Rented-mule pattern (group D) ----
const mule = signedTrade('tz-m1', 2000, ROWS.mule, '31111111111');
trades.set(mule.tradeId, mule);
const reqMule = requestFor(cfg, mule, '22400000');
// Vanguard doesn't cover D: refused in code, the model never asked.
const v2 = insurer('vanguard', []);
await v2.agent.onRequest(reqMule, { consensusAt: new Date(), seq: 4 });
assert.match(lastQuote().reason, /doesn't cover group D/);
assert.equal(v2.fake.requests.length, 0);

// Alpha buys Vanguard's check over x402 (stubbed here); it confirms the rented-mule pattern, so code refuses even
// though the model chose to quote.
const fraudBuyer = {
  buy: async () => ({ result: { pattern: 'burst_after_quiet', score: 94, basis: 'burst after quiet' }, transaction: '0.0.1005@1733300000.1', priceMicro: '10000' }),
} as unknown as FraudCheckBuyer;
const a2 = insurer('alpha', [toolUse('buy_fraud_check'), finalAnswer({ decision: 'quote', offers: [offer(80, 900, 10)], reason: 'Mule pattern; 80% only, priced high' })], { fraudBuyer });
await a2.agent.onRequest(reqMule, { consensusAt: new Date(), seq: 4 });
const qm = lastQuote();
assert.equal(qm.decision, 'refuse');
assert.match(qm.reason, /Fraud check confirms the rented-mule pattern/);
assert.deepEqual(JSON.parse((a2.fake.requests[0].input as { content: string }[])[0].content).coverLevels.map((l: { coverPct: number }) => l.coverPct), [80]);
const alphaSteps = store.trace('alpha', 'tz-m1')!.steps.map((s) => (s as { step: string }).step);
assert.ok(alphaSteps.includes('x402 payment'));
assert.ok(alphaSteps.includes('refused by code: fraud check confirmed'));

// Alpha may offer D only 80% cover: without a fraud check it asks for 80% and 150%; code drops the 150% offer and
// posts 80% at a high fee, so the seller shares the risk.
const mule3 = signedTrade('tz-m3', 2000, ROWS.mule, '31111111113');
trades.set(mule3.tradeId, mule3);
const a4 = insurer('alpha', [finalAnswer({ decision: 'quote', offers: [offer(80, 900, 10), offer(150, 900, 10)], reason: 'Mule pattern; 80% only, priced high' })]);
await a4.agent.onRequest(requestFor(cfg, mule3, '22400000'), { consensusAt: new Date(), seq: 4 });
assert.equal(lastQuote().decision, 'quote');
assert.deepEqual(levels(lastQuote()), [[80, 900, 1000, 807]]);
assert.ok(store.trace('alpha', 'tz-m3')!.steps.some((s) => (s as { step: string }).step === 'offers dropped by code'));

// Asked above the 10% cap: clamped to the band's top (10.49%), still above the cap → refused.
const mule2 = signedTrade('tz-m2', 2000, ROWS.mule, '31111111112');
trades.set(mule2.tradeId, mule2);
const a3 = insurer('alpha', [finalAnswer({ decision: 'quote', offers: [offer(80, 1200, 10)], reason: 'Mule pattern; priced out' })]);
await a3.agent.onRequest(requestFor(cfg, mule2, '22400000'), { consensusAt: new Date(), seq: 5 });
assert.equal(lastQuote().decision, 'refuse');
assert.match(lastQuote().reason, /above the 10% cap/);

// ---- Other refusals ----
// A request whose proof hash doesn't match the signed statement.
const t3 = signedTrade('tz-a3', 500, ROWS.salaried, '33333333331');
trades.set(t3.tradeId, t3);
const v3 = insurer('vanguard', []);
await v3.agent.onRequest({ ...requestFor(cfg, t3, '5600000'), passHash: `0x${'00'.repeat(32)}` }, { consensusAt: new Date(), seq: 6 });
assert.match(lastQuote().reason, /doesn't match the request/);

// Too late: the window has passed (e.g. replayed after a restart) → nothing posted.
const n = published.length;
const v4 = insurer('vanguard', []);
const t4 = signedTrade('tz-a4', 500, ROWS.settled, '33333333332');
trades.set(t4.tradeId, t4);
await v4.agent.onRequest(requestFor(cfg, t4, '5600000'), { consensusAt: new Date(Date.now() - 120_000), seq: 7 });
assert.equal(published.length, n);

// ---- Approval: cover above ₹2,000 needs a team member ----
// ₹1,500 trade: 80% and 100% are open; 150% (₹2,250) waits for approval.
const mid = signedTrade('tz-b0', 1500, ROWS.settled, '32222222221');
trades.set(mid.tradeId, mid);
const v5 = insurer('vanguard', [finalAnswer({ decision: 'quote', offers: [offer(100, 99, 100), offer(150, 110, 100)], reason: 'Settled account, standard rate' })]);
await v5.agent.onRequest(requestFor(cfg, mid, '16800000'), { consensusAt: new Date(), seq: 8 });
assert.deepEqual(lastQuote().offers.map((o) => o.coverPct), [100], 'the 150% offer is dropped until approved');
assert.equal(store.approvalFor('vanguard', 'tz-b0')?.status, 'pending');

// ₹3,000 trade: every level is above ₹2,000 → refused until approved, then quoted.
const big = signedTrade('tz-b1', 3000, ROWS.settled, '32222222222');
trades.set(big.tradeId, big);
const v6 = insurer('vanguard', [finalAnswer({ decision: 'quote', offers: [offer(100, 99, 100)], reason: 'Settled account, approved cover' })]);
const bigReq = requestFor(cfg, big, '33600000');
await v6.agent.onRequest(bigReq, { consensusAt: new Date(), seq: 9 });
assert.match(lastQuote().reason, /Needs team approval/);
assert.equal(v6.fake.requests.length, 0);
const approval = store.approvalFor('vanguard', 'tz-b1')!;
assert.equal(approval.status, 'pending');
store.decideApproval(approval.id, 'approved');
await v6.agent.onRequest(bigReq, { consensusAt: new Date(), seq: 9 }, { approved: true });
assert.equal(lastQuote().decision, 'quote', lastQuote().reason);
assert.deepEqual(levels(lastQuote()), [[100, 99, 10000, 99]]);

// ---- Closing: one PolicyManager.close per ended policy, by the first insurer the decision names ----
const ended = (agent: 'sentinel' | 'alpha') => ({ ...store.policy(agent, 'tz-a1')!, tradeId: 'tz-c1', status: 'active' as const, endAt: 1 });
store.savePolicy(ended('alpha'));
store.savePolicy(ended('sentinel'));
store.saveMessage({ topic: 'decisions', seq: 50, tradeId: 'tz-c1', payer: cfg.accounts.seller.id, consensusTs: dateToTs(new Date()), body: { ...dec, tradeId: 'tz-c1' } });
// Still inside the 3-day claim grace after the cover ended: nothing closes yet.
const nowS = Math.floor(Date.now() / 1000);
contracts.policies.set('tz-c1', { status: 'Active', startedAt: nowS - 7_200, endsAt: nowS - 3_600 });
await sentinel.agent.sweep();
assert.equal(store.policy('sentinel', 'tz-c1')?.status, 'active', 'a hold can still be claimed during the grace');
assert.equal(contracts.called('close').length, 0);
// Past the grace.
contracts.policies.set('tz-c1', { status: 'Active', startedAt: nowS - 5 * 86_400, endsAt: nowS - 4 * 86_400 });
await sentinel.agent.sweep();
await alpha.agent.sweep();
assert.equal(store.policy('alpha', 'tz-c1')?.status, 'closed');
assert.equal(store.policy('sentinel', 'tz-c1')?.status, 'closed');
assert.deepEqual(contracts.called('close').map((c) => c.args), [['alpha', 'tz-c1']], 'Alpha is named first, so only Alpha calls close');
// A policy that never started (refunded, expired or never locked) leaves learning alone.
const before2 = store.groupRecord('alpha', 'A');
store.savePolicy({ ...ended('alpha'), tradeId: 'tz-c2' });
contracts.policies.set('tz-c2', { status: 'Cancelled' });
await alpha.agent.sweep();
assert.equal(store.policy('alpha', 'tz-c2')?.status, 'cancelled');
assert.deepEqual(store.groupRecord('alpha', 'A'), before2, 'not counted as a policy without a claim');

console.log('agents: all checks passed');
