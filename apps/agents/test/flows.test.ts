// The contract-facing flows, offline, against a recording stand-in for the contracts: the payment deadline and lock,
// expiry and its retry after markPaymentStarted, the buyer's refund on a signed mismatch, claiming before the hold is posted,
// the recovery case on a paid claim only, re-checks and repayment, and the buyer's silent-seller rule. Statements are
// signed by the real evidence-service code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type OpenAI from 'openai';
import type { Client } from '@hiero-ledger/sdk';
import { Interface, TypedDataEncoder, Wallet, type InterfaceAbi } from 'ethers';
import { attesterInfo } from '../../evidence/src/attester.js';
import type { EvidenceProof, TradeEvidence } from '../../evidence/src/types.js';
import { Buyer, markPaymentStartedAt, type BuyerTrade } from '../src/buyer.js';
import { BUYER_LOCK_ABI, ESCROW_ABI, POLICY_MANAGER_ABI, POOL_ABI } from '../src/chain.js';
import type { TopicName } from '../src/config.js';
import { holdRecheckOutcome, verifyFailedPayment, verifyWalletPass, type EvidenceClient } from '../src/evidence.js';
import { dateToTs, type Mirror } from '../src/hedera.js';
import { DecisionMsg, EvidenceMsg, RequestMsg } from '../src/messages.js';
import { payoutMicro } from '../src/pricing.js';
import { QUOTE_TYPES, quoteDomain, signQuote } from '../src/quote.js';
import { Insurer } from '../src/insurer.js';
import { Recovery } from '../src/recovery.js';
import { Seller } from '../src/seller.js';
import {
  evidenceStub,
  fakeChain,
  holdProof,
  memoryStore,
  requestFor,
  ROWS,
  signedTrade,
  testConfig,
  textResponse,
  until,
  withMismatchedPayment,
  withPaymentAndHold,
} from './helpers.js';

const cfg = testConfig();
const store = memoryStore();
const trades = new Map<string, TradeEvidence>();
const scripted: EvidenceProof[] = [];
const stub = evidenceStub(trades, scripted);
const evidence = stub as unknown as EvidenceClient;
const contracts = fakeChain();
const info = attesterInfo();

// Posting lands the message in the store, as the topic poller would.
let seq = 0;
const published: { topic: TopicName; body: Record<string, unknown> }[] = [];
const publish = async (topicId: string, json: string) => {
  const topic = (Object.entries(cfg.topics).find(([, id]) => id === topicId)![0]) as TopicName;
  const body = JSON.parse(json);
  seq += 1;
  published.push({ topic, body });
  store.saveMessage({ topic, seq, tradeId: body.tradeId, payer: cfg.accounts.seller.id, consensusTs: dateToTs(new Date()), body });
  return { sequence: seq, transactionId: `0.0.1@${seq}` };
};
const posted = (topic: TopicName, tradeId: string) => published.filter((p) => p.topic === topic && p.body.tradeId === tradeId).map((p) => p.body);

const sentinel = new Wallet(cfg.accounts.sentinel.key);
const buyerWallet = new Wallet(cfg.accounts.buyer.key);
const evm: Record<string, string> = {
  [cfg.accounts.sentinel.id]: sentinel.address.toLowerCase(),
  [cfg.accounts.buyer.id]: buyerWallet.address.toLowerCase(),
};
const seller = new Seller({
  cfg,
  store,
  evidence,
  mirror: { evmAddress: async (a: string) => evm[a] } as unknown as Mirror,
  chain: contracts.chain,
  hedera: {} as Client,
  log: () => {},
  publish,
});
const successProof = (check: EvidenceProof['check']): EvidenceProof => {
  const at = new Date().toISOString();
  return { id: 'scripted', tradeId: 'x', check, status: 'success', verificationUrl: 'https://verify.invalid/p', createdAt: at, updatedAt: at, pass: true };
};

/**
 * A salaried buyer's ₹500 trade with a wallet pass for the buyer's wallet, one signed Sentinel quote at 100% cover,
 * and the seller's decision (which creates the policy and locks the USDC).
 */
async function insure(tradeId: string, account: string, coverSeconds = 3_600) {
  const t = signedTrade(tradeId, 500, ROWS.salaried, account, buyerWallet.address, seller.wallet);
  trades.set(tradeId, t);
  const req = requestFor(cfg, t, '5600000', coverSeconds);
  const requestAt = new Date(Date.now() - 1000);
  seller.onRequest(req, { consensusTs: dateToTs(requestAt) });
  const offers = [{ coverPct: 100, feeBps: 40, shareBps: 10000, startRateBps: 38, lockBps: 1000 }];
  const expiresAt = Math.floor(Date.now() / 1000) + 120;
  const signature = await signQuote(sentinel, quoteDomain(cfg.chainId), {
    tradeId,
    insurer: sentinel.address,
    seller: seller.wallet,
    tradeMicroUsdc: '5600000',
    tradePaise: req.amountPaise,
    expiresAt,
    offers,
  });
  seq += 1;
  store.saveMessage({
    topic: 'quotes',
    seq,
    tradeId,
    payer: cfg.accounts.sentinel.id,
    consensusTs: dateToTs(new Date(requestAt.getTime() + 500)),
    body: { v: 1, kind: 'quote', tradeId, insurer: cfg.accounts.sentinel.id, ens: 'sentinel.taintzero.eth', decision: 'quote', group: 'A', offers, tradeMicroUsdc: '5600000', expiresAt, reason: 'Salaried', traceHash: `0x${'ab'.repeat(32)}`, signature },
  });
  await seller.decide(tradeId);
  return t;
}

// ---- The agents' ABIs against the deployed contracts: same functions, same argument types ----
for (const [name, abi] of [['Escrow', ESCROW_ABI], ['PolicyManager', POLICY_MANAGER_ABI], ['InsurancePool', POOL_ABI], ['BuyerLock', BUYER_LOCK_ABI]] as const) {
  const file = new URL(`../../../packages/contracts/deployments/abi/${name}.json`, import.meta.url);
  const json = JSON.parse(readFileSync(file, 'utf8')) as InterfaceAbi | { abi: InterfaceAbi };
  const deployed = new Interface('abi' in (json as object) ? (json as { abi: InterfaceAbi }).abi : (json as InterfaceAbi));
  new Interface(abi).forEachFunction((f) => assert.ok(deployed.getFunction(f.selector), `${name}.${f.format()} is not in the deployed ABI`));
}

// The signed quote's type string is the one PolicyManager hashes.
const solidity = readFileSync(new URL('../../../packages/contracts/contracts/PolicyManager.sol', import.meta.url), 'utf8');
assert.ok(solidity.includes(`"${TypedDataEncoder.from(QUOTE_TYPES as unknown as Record<string, { name: string; type: string }[]>).encodeType('Quote')}"`), 'Quote typehash matches PolicyManager');

// ---- Pure rules ----
assert.equal(payoutMicro(40_000n, 50_000n, 5_600_000n, 100), 4_480_000n, '₹400 held on a ₹500 trade pays 80% of 5.6 USDC');
assert.equal(payoutMicro(200_000n, 50_000n, 5_600_000n, 150), 8_400_000n, '₹2,000 held pays at most the 150% cover');
assert.equal(markPaymentStartedAt(10_000, 5, 1_000), 9_700, 'five minutes before the deadline');
assert.equal(markPaymentStartedAt(10_000, 5, 9_800), 9_800, 'already inside the lead time: now');
assert.equal(markPaymentStartedAt(10_000, 5, 10_000), undefined, 'the deadline has passed');

// ---- 1. Happy path: lock until the deadline, payment, claim before the hold is posted, recovery, repayment ----
const t1 = await insure('tz-f1', '30123456789');
const s1 = seller.get('tz-f1')!;
const dec1 = DecisionMsg.parse(posted('decisions', 'tz-f1')[0]);
assert.equal(dec1.outcome, 'insured', JSON.stringify(s1.notes));
assert.equal(dec1.payBy! - dec1.at, cfg.escrow.paymentWindowMinutes * 60);
const created = contracts.called('createPolicy')[0].args as [string, number, number, unknown[], { statement: { buyerWallet: string } }];
assert.deepEqual(created.slice(0, 3), ['tz-f1', 100, 3_600], 'cover length in seconds, not an end time');
assert.equal(created[4].statement.buyerWallet.toLowerCase(), buyerWallet.address.toLowerCase(), 'the wallet pass');
const locked = contracts.called('lock')[0].args as [string, string, bigint, number];
assert.equal(locked[1].toLowerCase(), buyerWallet.address.toLowerCase(), "lock pays the pass's wallet");
assert.deepEqual([locked[0], locked[2], locked[3]], ['tz-f1', 5_600_000n, dec1.payBy], 'the policy amount, until the decision deadline');
assert.equal(s1.locked, true);
assert.ok(contracts.calls.findIndex((c) => c.fn === 'createPolicy') < contracts.calls.findIndex((c) => c.fn === 'lock'), 'policy first, then lock');

const utr = '412345678901';
trades.set('tz-f1', withPaymentAndHold(t1, utr, '30123456789', 400));
scripted.push(successProof('upi_received_sbi'));
await seller.startPaymentProof('tz-f1', utr);
await until(() => seller.get('tz-f1')?.phase === 'paid', 'payment matched');
assert.equal(contracts.called('release').length, 1);
assert.equal(EvidenceMsg.parse(posted('evidence', 'tz-f1')[0]).evidence, 'payment');
await seller.expire('tz-f1');
assert.equal(contracts.called('expire').length, 0, 'a paid trade never expires');

// The hold: the claim runs first; only the paid claim's hold is posted, with its transaction. The claim window is the
// policy's on-chain cover period, which started at release.
const nowS = Math.floor(Date.now() / 1000);
contracts.policies.set('tz-f1', { status: 'Active', startedAt: nowS - 2 * 86_400, endsAt: nowS + 3_600 });
scripted.push(holdProof('tz-f1', 500, utr, 'Active', 400));
await seller.startHoldProof('tz-f1', utr);
await until(() => posted('evidence', 'tz-f1').some((m) => m.evidence === 'hold'), 'hold posted');
const claimed = seller.get('tz-f1')!;
assert.equal(claimed.phase, 'claimed');
assert.equal(claimed.claim!.paidMicro, '4480000', 'the smaller of ₹400 held and the 100% cover');
const holdMsg = EvidenceMsg.parse(posted('evidence', 'tz-f1').find((m) => m.evidence === 'hold'));
assert.equal(holdMsg.claimTx, claimed.claim!.tx, 'the hold carries the paid claim');
assert.ok(contracts.calls.findIndex((c) => c.fn === 'claim') >= 0);

// Recovery: no case until the claim checks out on-chain.
const letters: unknown[] = [];
const recovery = new Recovery({
  cfg,
  store,
  evidence,
  chain: contracts.chain,
  hedera: {} as Client,
  llm: {
    responses: {
      create: async (params: unknown) => {
        letters.push(params);
        return textResponse('Dear Branch Manager, ...');
      },
    },
  } as unknown as OpenAI,
  log: () => {},
  publish,
  onHoldLifted: (id) => seller.repay(id),
});
await recovery.onEvidence(holdMsg);
assert.equal(recovery.get('tz-f1'), undefined, 'claim not confirmed on-chain: no case');
contracts.paidClaims.add(`${holdMsg.claimTx}:tz-f1`);
await recovery.onEvidence(holdMsg);
const case1 = recovery.get('tz-f1')!;
assert.equal(case1.phase, 'letter_ready');
assert.equal(case1.claimTx, holdMsg.claimTx);
assert.equal(letters.length, 1);
assert.equal((letters[0] as { store: boolean }).store, false, "the letter's facts are not kept by OpenAI");
assert.ok(posted('evidence', 'tz-f1').some((m) => m.evidence === 'recovery'), 'the evidence pack hash is posted');

// Reminders ask for a re-check once per date.
recovery.sweep('2999-01-01');
recovery.sweep('2999-01-01');
assert.equal(recovery.get('tz-f1')!.remindersSent!.length, cfg.recovery.reminderDays.length);
assert.equal(recovery.get('tz-f1')!.notes.filter((n) => /re-check due/.test(n)).length, 1);

// A re-check that still shows the hold changes nothing; one that shows it lifted gets the pools repaid.
scripted.push(holdProof('tz-f1', 500, utr, 'Active', 400));
await recovery.recheck('tz-f1');
await until(() => recovery.get('tz-f1')!.rechecks!.at(-1)?.outcome === 'held', 'hold still active');
assert.equal(contracts.called('repay').length, 0);
scripted.push(holdProof('tz-f1', 500, utr, 'Lifted', 400));
await recovery.recheck('tz-f1');
await until(() => recovery.get('tz-f1')!.phase === 'repaid', 'repaid');
assert.deepEqual(contracts.called('repay')[0].args, [4_480_000n], 'repays exactly what the claim paid');
assert.equal(seller.get('tz-f1')!.phase, 'repaid');
assert.deepEqual(stub.started.at(-1)?.body, { check: 'hold_demo', amountInr: 500, utr }, "the re-check reads the seller's hold again");

// ---- 2. Expiry: refused once while the buyer's extension runs, then done ----
await insure('tz-f2', '30123456782');
contracts.failNext.set('expire', 'Escrow: deadline extended');
await seller.expire('tz-f2');
assert.equal(seller.get('tz-f2')!.phase, 'insured');
assert.equal(seller.get('tz-f2')!.expireRetried, true);
await seller.expire('tz-f2');
assert.equal(seller.get('tz-f2')!.phase, 'expired');
assert.deepEqual(contracts.called('expire').map((c) => c.args), [['seller', 'tz-f2'], ['seller', 'tz-f2']]);

// A payment match already on the topic (posted by the buyer's agent) means no expiry.
await insure('tz-f4', '30123456784');
seq += 1;
store.saveMessage({ topic: 'evidence', seq, tradeId: 'tz-f4', payer: cfg.accounts.buyer.id, consensusTs: dateToTs(new Date()), body: { v: 1, kind: 'evidence', tradeId: 'tz-f4', evidence: 'payment', attestationHash: `0x${'ef'.repeat(32)}`, at: 0 } });
await seller.expire('tz-f4');
assert.equal(contracts.called('expire').length, 2, 'no third expire');

// ---- 3. A signed mismatch: only the buyer's agent refunds ----
const t3 = await insure('tz-f3', '30123456783');
const mismatched = withMismatchedPayment(t3, '412345678903', '30123456783');
assert.equal(mismatched.payment!.pass, false);
assert.equal(verifyFailedPayment(info, 'tz-f3', mismatched.payment!.attestation).ok, true);
assert.equal(verifyFailedPayment(info, 'tz-f1', trades.get('tz-f1')!.payment!.attestation).ok, false, 'a passed match is no refund');
trades.set('tz-f3', mismatched);
scripted.push(successProof('upi_received_sbi'));
await seller.startPaymentProof('tz-f3', '412345678903');
await until(() => !!seller.get('tz-f3')?.notes.some((n) => /didn't match/.test(n)), 'the seller sees the mismatch');
assert.equal(seller.get('tz-f3')!.phase, 'insured');
assert.equal(contracts.called('refundOnMismatch').length, 0, 'the seller never refunds');

const buyer = new Buyer({
  cfg,
  store,
  evidence,
  chain: contracts.chain,
  mirror: { evmAddress: async () => seller.wallet.toLowerCase() } as unknown as Mirror,
  hedera: {} as Client,
  log: () => {},
  publish,
});
store.saveWorkflow('buyer', 'tz-f3', {
  tradeId: 'tz-f3',
  phase: 'requested',
  amountInr: 500,
  amountMicroUsdc: '5600000',
  coverSeconds: 3_600,
  seller: cfg.accounts.seller.id,
  passProof: { id: 'p', url: 'https://verify.invalid/p', status: 'success' },
  request: requestFor(cfg, t3, '5600000'),
  notes: [],
} satisfies BuyerTrade);
scripted.push(successProof('upi_sent_sbi'));
await buyer.startPayment('tz-f3', '412345678903');
await until(() => contracts.called('refundOnMismatch').length === 1, 'the buyer refunds');
const refund = contracts.called('refundOnMismatch')[0].args as [string, { statement: { pass: boolean } }];
assert.deepEqual([refund[0], refund[1].statement.pass], ['tz-f3', false]);
assert.equal(contracts.called('release').length, 1, 'no release on a mismatch');

// ---- 3b. The buyer says "sent" with no proof; a failed check of the seller's bank alone is no refund ----
const ts1 = await insure('tz-s1', '30123456791');
store.saveWorkflow('buyer', 'tz-s1', {
  tradeId: 'tz-s1',
  phase: 'requested',
  amountInr: 500,
  amountMicroUsdc: '5600000',
  coverSeconds: 3_600,
  seller: cfg.accounts.seller.id,
  passProof: { id: 'p', url: 'https://verify.invalid/p', status: 'success' },
  request: requestFor(cfg, ts1, '5600000'),
  notes: [],
} satisfies BuyerTrade);
// The seller's bank check has already come back failed.
trades.set('tz-s1', withMismatchedPayment(ts1, '412345678911', '30123456791'));
const sent = await buyer.markSent('tz-s1');
assert.equal(sent.phase, 'payment_proving');
assert.ok(buyer.get('tz-s1')!.sentAt);
await until(() => !!buyer.get('tz-s1')?.notes.some((n) => /prove the payment from their own bank/.test(n)), 'the buyer is told to prove it');
assert.equal(buyer.get('tz-s1')!.phase, 'requested', 'the buyer can still prove the payment');
assert.equal(contracts.called('refundOnMismatch').length, 1, 'no refund without the buyer’s own proof');

const expiries = contracts.called('expire').length;
contracts.policies.set('tz-f3', { status: 'Cancelled' });
await seller.expire('tz-f3');
assert.equal(seller.get('tz-f3')!.phase, 'refunded', 'the seller sees the refund at its deadline');
assert.equal(contracts.called('expire').length, expiries);

// ---- The buyer takes its lock back only once it is due ----
const lockState = { amount: 500_000n, releasableAt: 2_000 };
(contracts.chain as unknown as { lockedOf: () => Promise<typeof lockState> }).lockedOf = async () => lockState;
await buyer.sweepLocks(1_999);
assert.equal(contracts.called('releaseLocked').length, 0, 'not before the claim window ends');
await buyer.sweepLocks(2_000);
assert.ok(contracts.called('releaseLocked').length >= 1);
assert.equal(buyer.get('tz-f3')!.lockReleased, true);
(contracts.chain as unknown as { lockedOf: () => Promise<typeof lockState> }).lockedOf = async () => ({ amount: 0n, releasableAt: 0 });

// ---- The buyer agent starts a trade on a registration proof: no new sign-in, same request ----
trades.set('reg-r1', signedTrade('reg-r1', 100, ROWS.salaried, '30123456799', buyerWallet.address, seller.wallet));
scripted.push(successProof('pass_sbi'));
const regProof = await stub.startProof('reg-r1', { check: 'pass_sbi', amountInr: 100 });
const proofsBefore = stub.started.length;
const fromProof = await buyer.startTradeFromProof({ tradeId: 'reg-r1', proof: { id: regProof.id, url: regProof.verificationUrl }, amountInr: 100, amountUsdc: 1, coverHours: 3 });
assert.equal(fromProof.verificationUrl, undefined);
await until(() => buyer.get('reg-r1')?.phase === 'requested', 'request posted from the registration proof');
assert.equal(stub.started.length, proofsBefore, 'no new bank proof started');
assert.equal(posted('requests', 'reg-r1').length, 1);
await assert.rejects(buyer.startTradeFromProof({ tradeId: 'reg-r1', proof: { id: regProof.id, url: '' }, amountInr: 100, amountUsdc: 1, coverHours: 3 }), /already uses/);

// ---- Margins: the insurer's sweep withdraws what is owed, and nothing when nothing is ----
const insurer = new Insurer({ cfg, key: 'sentinel', store: memoryStore(), chain: contracts.chain, log: () => {} } as unknown as ConstructorParameters<typeof Insurer>[0]);
await insurer.sweep();
assert.equal(contracts.called('withdrawMargin').length, 0);
(contracts.chain as unknown as { marginOwed: () => Promise<bigint> }).marginOwed = async () => 5_000n;
await insurer.sweep();
assert.deepEqual(contracts.called('withdrawMargin').map((c) => c.args), [['sentinel']]);

// ---- v2 rules: the cover length, a lock that fails, the wallet pass ----
const createdBefore = contracts.called('createPolicy').length;
await insure('tz-f6', '30123456786', 900);
assert.equal(contracts.called('createPolicy').length, createdBefore, 'a 15-minute cover is under the 1-hour minimum');
assert.ok(seller.get('tz-f6')!.notes.some((n) => /outside what PolicyManager accepts/.test(n)));

contracts.failNext.set('lock', 'Escrow: LockMismatch');
contracts.policies.set('tz-f5', { status: 'Created', lockDeadline: nowS + 1_800 });
await insure('tz-f5', '30123456785');
assert.equal(seller.get('tz-f5')!.policyCreated, true);
assert.equal(seller.get('tz-f5')!.locked, undefined);
await seller.cancel('tz-f5');
assert.deepEqual(contracts.called('cancel').map((c) => c.args), [['seller', 'tz-f5']], 'an unlocked policy is cancelled for its fees');
assert.equal(seller.get('tz-f5')!.phase, 'cancelled');

const tw = trades.get('tz-f1')!;
assert.equal(verifyWalletPass(info, 'tz-f1', tw.pass!.attestation, tw.pass!.walletPass, buyerWallet.address).ok, true);
assert.equal(verifyWalletPass(info, 'tz-f1', tw.pass!.attestation, tw.pass!.walletPass, sentinel.address).ok, false, 'bound to the wallet');
assert.equal(verifyWalletPass(info, 'tz-f9', tw.pass!.attestation, tw.pass!.walletPass).ok, false, 'bound to the trade');
assert.equal(verifyWalletPass(info, 'tz-f1', tw.pass!.attestation, undefined).ok, false);
assert.equal(verifyWalletPass(info, 'tz-f1', tw.pass!.attestation, tw.pass!.walletPass, undefined, seller.wallet).ok, true);
assert.equal(verifyWalletPass(info, 'tz-f1', tw.pass!.attestation, tw.pass!.walletPass, undefined, sentinel.address).ok, false, 'names the seller');

// ---- The seller's cover choice: only that level will do ----
assert.throws(() => seller.setCoverChoice('tz-f1', 100), /already insured/);
assert.throws(() => seller.setCoverChoice('tz-f7', 90), /cover must be one of/);
seller.setCoverChoice('tz-f7', 150);
await insure('tz-f7', '30123456787');
assert.equal(seller.get('tz-f7')!.decision!.outcome, 'declined', 'only 100% is offered, and the seller chose 150%');
assert.match(seller.get('tz-f7')!.decision!.reason, /No full 150% cover/);
seller.setCoverChoice('tz-f8', 100);
await insure('tz-f8', '30123456788');
assert.match(seller.get('tz-f8')!.decision!.reason, /the seller chose 100%/);

// ---- Hold re-checks: what counts as lifted ----
assert.equal(holdRecheckOutcome(info, 'tz-f1', holdProof('tz-f1', 500, utr, 'Lifted')), 'lifted');
assert.equal(holdRecheckOutcome(info, 'tz-f1', holdProof('tz-f1', 500, utr, 'Active')), 'held');
assert.equal(holdRecheckOutcome(info, 'tz-f9', holdProof('tz-f1', 500, utr, 'Lifted')), 'unclear', 'another trade');
assert.equal(holdRecheckOutcome(info, 'tz-f1', { ...holdProof('tz-f1', 500, utr, 'Lifted'), status: 'error' }), 'unclear');
assert.equal(holdRecheckOutcome(info, 'tz-f1', holdProof('tz-f1', 500, utr, 'Lifted', 500, '412345678999')), 'unclear', "a lifted hold on another UTR isn't this one");

// ---- The buyer: binds the pass to its wallet and the seller's; posts the pass's hash; marks payment started only while the seller is silent ----
scripted.push({ ...successProof('pass_sbi'), pass: false });
await buyer.startTrade({ amountInr: 500, amountUsdc: 5.6, coverHours: 1 });
assert.equal(String(stub.started.at(-1)!.body.buyerWallet).toLowerCase(), buyerWallet.address.toLowerCase(), 'pass_sbi is bound to the buyer wallet');
assert.equal(String(stub.started.at(-1)!.body.sellerWallet).toLowerCase(), seller.wallet.toLowerCase(), 'pass_sbi names the seller');

// With no spare USDC for the premium, the sale shrinks before the bank proof, at the same rupee rate.
const shortBuyer = new Buyer({
  cfg,
  store,
  evidence,
  chain: contracts.chain,
  mirror: { evmAddress: async () => seller.wallet.toLowerCase(), tokenBalance: async () => 5_000_000n } as unknown as Mirror,
  hedera: {} as Client,
  log: () => {},
  publish,
});
scripted.push({ ...successProof('pass_sbi'), pass: false });
const short = await shortBuyer.startTrade({ amountInr: 500, amountUsdc: 5, coverHours: 1 });
assert.equal(short.reduced, true);
assert.equal(stub.started.at(-1)!.body.amountInr, short.amountInr, 'the proof is for the reduced rupee amount');
assert.equal(shortBuyer.get(short.tradeId)!.amountMicroUsdc, '4854368', '5 USDC ÷ 1.03');
assert.equal(short.amountInr, 485.43);
const tb = signedTrade('tz-b1', 500, ROWS.salaried, '30123456791');
trades.set('tz-b1', tb);
scripted.push({ ...successProof('pass_sbi') });
const passProof = await stub.startProof('tz-b1', { check: 'pass_sbi', amountInr: 500 });
const bt: BuyerTrade = {
  tradeId: 'tz-b1',
  phase: 'proving',
  amountInr: 500,
  amountMicroUsdc: '5600000',
  coverSeconds: 900,
  seller: cfg.accounts.seller.id,
  passProof: { id: passProof.id, url: passProof.verificationUrl, status: 'pending' },
  notes: [],
};
store.saveWorkflow('buyer', 'tz-b1', bt);
await buyer.finishPass('tz-b1');
const reqB = RequestMsg.parse(posted('requests', 'tz-b1')[0]);
const passB = EvidenceMsg.parse(posted('evidence', 'tz-b1')[0]);
assert.equal(passB.evidence, 'pass');
assert.equal(passB.attestationHash, reqB.passHash, 'the pass record is the hash the request carries');

store.saveWorkflow('buyer', 'tz-b1', { ...buyer.get('tz-b1')!, phase: 'payment_proving' });
await buyer.markIfSellerSilent('tz-b1');
await buyer.markIfSellerSilent('tz-b1');
assert.deepEqual(contracts.called('markPaymentStarted').map((c) => c.args), [['tz-b1']], 'once');
store.saveWorkflow('buyer', 'tz-b2', { ...bt, tradeId: 'tz-b2', phase: 'payment_proving' });
seq += 1;
store.saveMessage({ topic: 'evidence', seq, tradeId: 'tz-b2', payer: cfg.accounts.seller.id, consensusTs: dateToTs(new Date()), body: { v: 1, kind: 'evidence', tradeId: 'tz-b2', evidence: 'payment', attestationHash: `0x${'ef'.repeat(32)}`, at: 0 } });
await buyer.markIfSellerSilent('tz-b2');
assert.equal(contracts.called('markPaymentStarted').length, 1, 'the seller answered: no extension');

console.log('flows: all checks passed');
