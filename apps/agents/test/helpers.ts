// Test fixtures: a Config with fresh throwaway keys, an in-memory store, and statements signed by the real evidence
// service code (apps/evidence/src/attester.ts), so a format drift between the two apps fails these tests.

import { Wallet } from 'ethers';
import { attesterInfo, evaluate, matchPayment, type VerifiedProof } from '../../evidence/src/attester.js';
import type { EvidenceProof, TradeEvidence } from '../../evidence/src/types.js';
import type { Chain, PolicyView, ReviewView } from '../src/chain.js';
import { loadFileConfig, ROLES, type Config, type Role } from '../src/config.js';
import { attestationHash, riskHash } from '../src/evidence.js';
import type { RequestMsg } from '../src/messages.js';
import { Store } from '../src/store.js';

export function testConfig(): Config {
  const file = loadFileConfig();
  const accounts = Object.fromEntries(ROLES.map((r, i) => [r, { id: `0.0.${1001 + i}`, key: Wallet.createRandom().privateKey }])) as Record<Role, { id: string; key: string }>;
  return {
    ...file,
    network: 'testnet',
    mirrorUrl: 'http://mirror.invalid',
    usdcTokenId: '0.0.429274',
    topics: { requests: '0.0.2001', quotes: '0.0.2002', decisions: '0.0.2003', evidence: '0.0.2004' },
    accounts,
    evidenceUrl: 'http://evidence.invalid',
    sellerBank: 'sbi',
    facilitatorUrl: 'http://facilitator.invalid',
    fraudCheckUrl: 'http://fraud.invalid',
    fraudPort: 0,
    apiPort: 0,
    apiHost: '127.0.0.1',
    insurerModel: 'gpt-6-luna',
    recoveryModel: 'gpt-6-luna',
    jsonRpcUrl: 'http://rpc.invalid',
    chainId: 296,
    contracts: { pools: { sentinel: undefined, vanguard: undefined, alpha: undefined } },
    dataFile: ':memory:',
  };
}

export const memoryStore = () => new Store(':memory:');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const istDaysAgo = (n: number) => new Date(Date.now() + 330 * 60_000 - n * 24 * 3600_000);
export const fmt = (n: number) => {
  const d = istDaysAgo(n);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
};
export const today = () => {
  const d = istDaysAgo(0);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

const proof = (tradeId: string, extractedParameters: Record<string, string>): VerifiedProof[] => [
  { timestampS: Math.floor(Date.now() / 1000), context: { tzTradeId: tradeId }, extractedParameters },
];

/** Statement rows for a buyer profile: salaried (group A), settled without salary (B), or the rented-mule pattern (D). */
export const ROWS = {
  salaried: {
    row_1: `${fmt(2)} NEFT SALARY ACME LTD 85,000.00 Cr 91,000.00`,
    row_2: `${fmt(5)} UPI/DR/412300001111/SHOP/YESB/upi -3,000.00 6,000.00`,
    row_3: `${fmt(10)} ATM WDL 2,000.00 9,000.00`,
    row_4: `${fmt(20)} UPI/CR/412300002222/FRIEND ₹1,000.00 11,000.00`,
  },
  settled: {
    row_1: `${fmt(4)} UPI/DR/412300003333/SHOP -500.00 20,000.00`,
    row_2: `${fmt(30)} UPI/CR/412300004444/FAMILY 20,500.00 Cr 20,500.00`,
  },
  mule: {
    row_1: `${fmt(1)} UPI/CR/412300007777/SOMEONE 50,000.00 Cr 56,000.00`,
    row_2: `${fmt(30)} UPI/CR/412300006666/FRIEND 6,000.00 Cr 6,000.00`,
  },
};

/**
 * A buyer's pass for `tradeId`, signed by the evidence service's attester, as GET /v1/trades/:id returns it. With
 * `buyerWallet` and `sellerWallet`, it carries the wallet pass for them, as PolicyManager.createPolicy takes it.
 */
export function signedTrade(tradeId: string, amountInr: number, rows: Record<string, string>, account = '30123456789', buyerWallet?: string, sellerWallet?: string): TradeEvidence {
  const input = { tradeId, amountInr, ...(buyerWallet ? { buyerWallet } : {}), ...(sellerWallet ? { sellerWallet } : {}) };
  const e = evaluate('pass_sbi', input, proof(tradeId, { account_number: account, account_holder_name: 'ASHA RAO', ...rows }), new Date());
  return {
    tradeId,
    amountInr,
    proofs: { pass_sbi: { proofId: 'p1', pass: e.pass, attestation: e.attestation } },
    pass: {
      pass: e.pass,
      ageVerified: e.attestation.statement.ageVerified,
      salary: e.attestation.statement.salary,
      attestation: e.attestation,
      ...(e.riskFeatures ? { riskFeatures: e.riskFeatures } : {}),
      ...(e.walletPass ? { walletPass: e.walletPass } : {}),
    },
  };
}

/** Adds a both-sides payment match and an active hold for `utr` to a signed trade. */
export function withPaymentAndHold(t: TradeEvidence, utr: string, buyerAccount = '30123456789', heldInr = t.amountInr): TradeEvidence {
  const amt = t.amountInr.toFixed(2);
  const held = heldInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pass = evaluate('pass_sbi', { tradeId: t.tradeId, amountInr: t.amountInr }, proof(t.tradeId, { account_number: buyerAccount }), new Date());
  const sent = evaluate('upi_sent_sbi', { tradeId: t.tradeId, amountInr: t.amountInr, utr }, proof(t.tradeId, {
    account_number: buyerAccount,
    row_1: `${today()} UPI/DR/${utr}/SELLER/SBIN/upi ${amt} 10,000.00`,
  }), new Date());
  const received = evaluate('upi_received_sbi', { tradeId: t.tradeId, amountInr: t.amountInr, utr }, proof(t.tradeId, {
    account_number: '40123456789',
    row_1: `${today()} UPI/CR/${utr}/BUYER/SBIN/upi ${amt} 25,000.00`,
  }), new Date());
  const match = matchPayment(t.tradeId, pass.match, sent.match, received.match);
  const hold = evaluate('hold_demo', { tradeId: t.tradeId, amountInr: t.amountInr, utr }, proof(t.tradeId, {
    account_number: '40123456789',
    row_1: `HOLD-7F3A9C21 | ${utr} | ₹${held} | ${today()} | Active`,
  }), new Date());
  return {
    ...t,
    payment: { pass: match.pass, rules: match.rules, attestation: match.attestation },
    hold: { pass: hold.pass, attestation: hold.attestation, ...(hold.hold ? { hold: hold.hold } : {}) },
  };
}

/** A payment both sides proved, but from an account other than the Proof 1 account: the match is signed as failed. */
export function withMismatchedPayment(t: TradeEvidence, utr: string, passAccount = '30123456789', payerAccount = '39999999999'): TradeEvidence {
  const amt = t.amountInr.toFixed(2);
  const pass = evaluate('pass_sbi', { tradeId: t.tradeId, amountInr: t.amountInr }, proof(t.tradeId, { account_number: passAccount }), new Date());
  const sent = evaluate('upi_sent_sbi', { tradeId: t.tradeId, amountInr: t.amountInr, utr }, proof(t.tradeId, {
    account_number: payerAccount,
    row_1: `${today()} UPI/DR/${utr}/SELLER/SBIN/upi ${amt} 10,000.00`,
  }), new Date());
  const received = evaluate('upi_received_sbi', { tradeId: t.tradeId, amountInr: t.amountInr, utr }, proof(t.tradeId, {
    account_number: '40123456789',
    row_1: `${today()} UPI/CR/${utr}/BUYER/SBIN/upi ${amt} 25,000.00`,
  }), new Date());
  const match = matchPayment(t.tradeId, pass.match, sent.match, received.match);
  return { ...t, payment: { pass: match.pass, rules: match.rules, attestation: match.attestation } };
}

/**
 * A finished `hold_demo` proof, as GET /v1/proofs/:id returns it, for a hold row that is Active or Lifted. The row
 * names `rowUtr`, the UTR asked for unless given.
 */
export function holdProof(tradeId: string, amountInr: number, utr: string, status: 'Active' | 'Lifted', heldInr = amountInr, rowUtr = utr): EvidenceProof {
  const held = heldInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const e = evaluate('hold_demo', { tradeId, amountInr, utr }, proof(tradeId, {
    account_number: '40123456789',
    row_1: `HOLD-7F3A9C21 | ${rowUtr} | ₹${held} | ${today()} | ${status}`,
  }), new Date());
  const at = new Date().toISOString();
  return {
    id: 'scripted',
    tradeId,
    check: 'hold_demo',
    status: 'success',
    verificationUrl: 'https://verify.invalid/hold',
    createdAt: at,
    updatedAt: at,
    pass: e.pass,
    rules: e.rules,
    attestation: e.attestation,
    ...(e.hold ? { hold: e.hold } : {}),
  };
}

/**
 * An evidence client stub that serves signed trades (the agents verify them as they would the real service's). Each
 * startProof takes the next scripted result, which waitProof then returns; `started` records what was started.
 */
export function evidenceStub(trades: Map<string, TradeEvidence>, scripted: EvidenceProof[] = []) {
  const results = new Map<string, EvidenceProof>();
  const started: { tradeId: string; body: Record<string, unknown> }[] = [];
  return {
    started,
    attester: async () => attesterInfo(),
    trade: async (id: string) => trades.get(id),
    startProof: async (tradeId: string, body: Record<string, unknown>) => {
      const next = scripted.shift();
      if (!next) throw new Error('evidence stub: no proof result scripted');
      const id = `proof-${started.length + 1}`;
      started.push({ tradeId, body });
      results.set(id, { ...next, id, tradeId });
      return { ...next, id, tradeId, status: 'pending' as const };
    },
    waitProof: async (id: string) => {
      const r = results.get(id);
      if (!r) throw new Error(`evidence stub: unknown proof ${id}`);
      return r;
    },
  };
}

/**
 * A stand-in for the contracts that records every call. `ready` as if every address were set; `paidClaims` holds
 * "tx:tradeId" pairs that claimSucceeded confirms; `policies` is what getPolicy returns per trade (status None
 * otherwise); `failNext` makes the next call to a function throw (as a revert). Settings as v2 deploys them: claim
 * grace 3 days, cover length 1 hour to 90 days.
 */
export function fakeChain() {
  const calls: { fn: string; args: unknown[] }[] = [];
  const paidClaims = new Set<string>();
  const policies = new Map<string, Partial<PolicyView>>();
  const none: PolicyView = { status: 'None', seller: '', buyer: '', lockDeadline: 0, startedAt: 0, endsAt: 0, cover: 0n, claimPaid: 0n, writtenOff: false };
  const failNext = new Map<string, string>();
  /** BuyerLock verdicts per trade; None when not set. */
  const reviews = new Map<string, ReviewView>();
  let n = 0;
  const call = (fn: string) => async (...args: unknown[]) => {
    calls.push({ fn, args });
    const err = failNext.get(fn);
    if (err) {
      failNext.delete(fn);
      throw new Error(err);
    }
    n += 1;
    return `0x${n.toString(16).padStart(64, '0')}`;
  };
  const chain = {
    ready: true,
    createPolicy: call('createPolicy'),
    lock: call('lock'),
    markPaymentStarted: call('markPaymentStarted'),
    release: call('release'),
    refundOnMismatch: call('refundOnMismatch'),
    expire: call('expire'),
    claim: call('claim'),
    cancel: call('cancel'),
    close: call('close'),
    repay: call('repay'),
    marginOwed: async () => 0n,
    reviewOf: async (tradeId: string) => reviews.get(tradeId) ?? { state: 'None' as const, deadline: 0 },
    openReview: call('openReview'),
    proposeForfeit: call('proposeForfeit'),
    finalizeReview: call('finalizeReview'),
    lockedOf: async () => ({ amount: 0n, releasableAt: 0 }),
    releaseLocked: call('releaseLocked'),
    buyerOwed: async () => 0n,
    withdrawBuyer: call('withdrawBuyer'),
    withdrawMargin: call('withdrawMargin'),
    writeOff: call('writeOff'),
    claimSucceeded: async (tx: string, tradeId: string) => paidClaims.has(`${tx}:${tradeId}`),
    getPolicy: async (tradeId: string): Promise<PolicyView> => ({ ...none, ...policies.get(tradeId) }),
    claimGrace: async () => 3 * 86_400,
    coverDurationRange: async () => ({ min: 3_600, max: 90 * 86_400 }),
  };
  return { chain: chain as unknown as Chain, calls, paidClaims, policies, failNext, reviews, called: (fn: string) => calls.filter((c) => c.fn === fn) };
}

/** Waits until `check` holds (background steps run on promises and timers), or fails after `ms`. */
export async function until(check: () => boolean, what: string, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

export function requestFor(cfg: Config, t: TradeEvidence, amountMicroUsdc: string, coverSeconds = 900): RequestMsg {
  const info = attesterInfo();
  const pass = t.pass!.attestation;
  const risk = t.pass!.riskFeatures;
  return {
    v: 1,
    kind: 'request',
    tradeId: t.tradeId,
    seller: cfg.accounts.seller.id,
    amountPaise: String(Math.round(t.amountInr * 100)),
    amountMicroUsdc,
    coverSeconds,
    passHash: attestationHash(info, pass),
    ...(risk ? { riskHash: riskHash(info, risk) } : {}),
    signals: {
      salary: pass.statement.salary,
      ageVerified: pass.statement.ageVerified,
      ...(risk ? { risk: { balanceMultiple: risk.statement.balanceMultiple, burstSharePct: risk.statement.burstSharePct, quietDays: risk.statement.quietDays } } : {}),
    },
    at: Math.floor(Date.now() / 1000),
  };
}

/** A scripted stand-in for the OpenAI client: returns the given responses in order and records each request. */
export function fakeOpenAI(responses: unknown[]) {
  const requests: Record<string, unknown>[] = [];
  return {
    requests,
    client: {
      responses: {
        create: async (params: Record<string, unknown>) => {
          requests.push(params);
          const r = responses.shift();
          if (!r) throw new Error('fake model: no more responses scripted');
          return r;
        },
      },
    },
  };
}

const usage = { input_tokens: 100, output_tokens: 10, input_tokens_details: { cached_tokens: 0 } };

export const toolUse = (name: string, id = `call_${name}`) => ({
  status: 'completed',
  output: [{ type: 'function_call', name, call_id: id, arguments: '{}' }],
  usage,
});

export const textResponse = (text: string) => ({
  status: 'completed',
  output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }],
  usage,
});

export const finalAnswer = (answer: unknown) => textResponse(JSON.stringify(answer));
