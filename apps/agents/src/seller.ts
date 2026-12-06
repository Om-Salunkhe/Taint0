// The seller's agent. Fixed rules, no model: it moves money, so it follows the seller's settings (highest fee, daily
// limit, approval size). For a request naming it: wait for the quote window, check every quote's signature against
// the insurer's registered address, take the cheapest valid quotes and split by their largest share, post the
// decision, create the policy and lock the USDC until the payment deadline. Then the payment proof (seller side):
// a match releases the USDC, a signed mismatch refunds it, and no release by the deadline expires the trade. If the
// bank later holds the money: the hold proof, the claim, and the hold record (posted only once the claim is paid);
// when the hold is lifted, the seller repays what the claim paid.

import type { Client } from '@hiero-ledger/sdk';
import type { Meta } from './bus.js';
import { ContractsNotReady, type Chain, type Pick as PolicyPick } from './chain.js';
import type { Config, FileConfig, InsurerKey } from './config.js';
import type { EnsDirectory } from './ens.js';
import {
  holdHash,
  verifyFailedPayment,
  verifyHold,
  verifyPass,
  verifyPayment,
  verifyWalletPass,
  attestationHash,
  type Attestation,
  type EvidenceClient,
} from './evidence.js';
import { submitMessage, tsToDate, type Mirror } from './hedera.js';
import { evmWallet } from './keys.js';
import { encode, shortReason, type DecisionMsg, type EvidenceMsg, type QuoteMsg, type RequestMsg } from './messages.js';
import { payoutMicro } from './pricing.js';
import { quoteDomain, quoteSigner, type QuoteStatement } from './quote.js';
import type { Store } from './store.js';
import type { Payee } from './upi.js';

type Publish = (topicId: string, json: string) => Promise<{ sequence: number; transactionId: string }>;
const message = (err: unknown) => (err as Error).message;

/** Unix seconds of the start of the IST calendar day holding `t`, as PolicyManager.istDayStart. */
export const istDayStart = (t: number) => Math.floor((t + 19_800) / 86_400) * 86_400 - 19_800;

/** One offer from one insurer's signed menu. */
export interface Candidate {
  insurer: string;
  coverPct: number;
  feeBps: number;
  shareBps: number;
  consensusTs: string;
  quote: QuoteStatement;
  signature: string;
  offerIndex: number;
}

/**
 * At one cover level: cheapest first (earlier on ties); fill the cover from each offer's largest share. The seller's
 * lead insurer, when it quoted within the fee limit, goes first and the others fill the rest. Pure.
 */
export function selectQuotes(offers: Candidate[], maxFeeBps: number, lead?: string) {
  const eligible = offers
    .filter((q) => q.feeBps <= maxFeeBps)
    .sort((a, b) => Number(b.insurer === lead) - Number(a.insurer === lead) || a.feeBps - b.feeBps || a.consensusTs.localeCompare(b.consensusTs));
  let left = 10_000;
  const chosen: (Candidate & { takeBps: number })[] = [];
  for (const q of eligible) {
    if (left <= 0) break;
    if (chosen.some((c) => c.insurer === q.insurer)) continue;
    const take = Math.min(q.shareBps, left);
    chosen.push({ ...q, takeBps: take });
    left -= take;
  }
  const weightedFeeBps = chosen.reduce((s, c) => s + (c.feeBps * c.takeBps) / 10_000, 0);
  return { chosen, coveredBps: 10_000 - left, weightedFeeBps };
}

/**
 * The seller's rule for the cover level: the preferred level (100%) fully covered at the lowest weighted fee;
 * upgraded to the higher level (150%) when that costs at most `upgradeMaxExtraBps` more; the higher level when the
 * preferred one can't be filled; the fallback level (80%) only when neither can. When the seller chose a level
 * (`wanted`), only that level will do. A lead insurer (`lead`, the insurer's account) is taken first at every level.
 * Pure, for tests.
 */
export function chooseCover(offers: Candidate[], s: FileConfig['seller'], wanted?: number, lead?: string) {
  const at = (coverPct: number) => ({ coverPct, ...selectQuotes(offers.filter((o) => o.coverPct === coverPct), s.maxFeeBps, lead) });
  const full = (x: { coveredBps: number }) => x.coveredBps === 10_000;
  if (wanted) {
    const chosen = at(wanted);
    return full(chosen) ? { ...chosen, why: `the seller chose ${wanted}%` } : undefined;
  }
  const base = at(s.preferredCoverPct);
  const up = at(s.upgradeCoverPct);
  if (full(base)) {
    if (full(up) && up.weightedFeeBps - base.weightedFeeBps <= s.upgradeMaxExtraBps) {
      return { ...up, why: `${up.coverPct}% for ${(up.weightedFeeBps - base.weightedFeeBps).toFixed(1)} bps more than ${base.coverPct}%` };
    }
    return { ...base, why: `${base.coverPct}% at the lowest fee` };
  }
  if (full(up)) return { ...up, why: `no full ${base.coverPct}% cover; ${up.coverPct}% is` };
  const low = at(s.fallbackCoverPct);
  if (full(low)) return { ...low, why: `only ${low.coverPct}% cover on offer; the seller keeps ${100 - low.coverPct}% of the risk` };
  return undefined;
}

export interface SellerTrade {
  tradeId: string;
  phase:
    | 'quoting'
    | 'awaiting_seller_approval'
    | 'insured'
    | 'declined'
    | 'payment_proving'
    | 'paid'
    | 'refunded'
    | 'expired'
    | 'hold_proving'
    | 'cancelled'
    | 'hold_proven'
    | 'claimed'
    | 'repaid';
  request: RequestMsg;
  requestTs: string;
  decision?: DecisionMsg;
  /** The UTR the seller typed (seller's own data, kept here only). */
  utr?: string;
  paymentProof?: { id: string; url: string; status: string };
  holdProof?: { id: string; url: string; status: string };
  /** Set once PolicyManager.createPolicy succeeded: the fees are held there until release. */
  policyCreated?: boolean;
  /** Set once Escrow.lock succeeded: the USDC is in escrow until `decision.payBy`. */
  locked?: boolean;
  /** Set when the first `expire` was refused and a second try waits for the markPaymentStarted extension. */
  expireRetried?: boolean;
  /** The paid claim: its transaction and what it paid, which is the seller's debt until repaid. */
  claim?: { tx: string; paidMicro: string };
  repay?: { tx: string; amountMicro: string; at: string };
  chain: string[];
  notes: string[];
  approved?: boolean;
}

export class Seller {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly expiryTimers = new Map<string, NodeJS.Timeout>();
  readonly accountId: string;

  constructor(
    private readonly d: {
      cfg: Config;
      store: Store;
      evidence: EvidenceClient;
      mirror: Mirror;
      chain: Chain;
      hedera: Client;
      log: (line: string) => void;
      /** Posts to a topic; defaults to a real Hedera submit with the seller's client. Replaced only in tests. */
      publish?: Publish;
      /** ENS identities: when set, a quote counts only if its signer is a verified identity of the insurer's ENS name. */
      ens?: Pick<EnsDirectory, 'verifySigner'>;
    },
  ) {
    this.accountId = d.cfg.accounts.seller.id;
  }

  /** The seller's wallet: quotes name it, and it pays the fees and the escrowed USDC. */
  get wallet() {
    return evmWallet(this.d.cfg.accounts.seller.key).address;
  }

  private publish(topicId: string, json: string) {
    return this.d.publish ? this.d.publish(topicId, json) : submitMessage(this.d.hedera, topicId, json);
  }

  get(tradeId: string) {
    return this.d.store.workflow<SellerTrade>('seller', tradeId);
  }

  private save(t: SellerTrade) {
    this.d.store.saveWorkflow('seller', t.tradeId, t);
  }

  private note(t: SellerTrade, line: string) {
    t.notes.push(`${new Date().toISOString()} ${line}`);
    this.d.log(`[seller] ${t.tradeId} ${line}`);
  }

  /** Restarts quote and expiry timers after a restart. */
  resume() {
    const ext = this.d.cfg.escrow.markPaymentStartedExtensionMinutes * 60;
    for (const t of this.d.store.workflows<SellerTrade>('seller')) {
      if (t.phase === 'quoting') this.schedule(t);
      if (t.locked && t.decision?.payBy && (t.phase === 'insured' || t.phase === 'payment_proving')) {
        this.scheduleExpiry(t.tradeId, t.decision.payBy + (t.expireRetried ? ext : 0));
      }
    }
  }

  /** The cover level the seller picked for a trade; it must be set before the decision. */
  setCoverChoice(tradeId: string, coverPct: number) {
    const tiers = this.d.cfg.pricing.coverTiers;
    if (!tiers.includes(coverPct)) throw new Error(`cover must be one of ${tiers.join(', ')}%`);
    if (this.get(tradeId)?.decision?.outcome === 'insured') throw new Error('the trade is already insured');
    this.d.store.saveWorkflow('choice', tradeId, { coverPct });
    return { tradeId, coverPct };
  }

  coverChoice(tradeId: string): number | undefined {
    return this.d.store.workflow<{ coverPct: number }>('choice', tradeId)?.coverPct;
  }

  /** The insurer the seller wants to lead a trade's cover (its key); the others fill what it doesn't take. */
  setLeadInsurer(tradeId: string, insurer: InsurerKey) {
    if (this.get(tradeId)?.decision?.outcome === 'insured') throw new Error('the trade is already insured');
    this.d.store.saveWorkflow('lead', tradeId, { insurer });
    return { tradeId, insurer };
  }

  leadInsurer(tradeId: string): InsurerKey | undefined {
    return this.d.store.workflow<{ insurer: InsurerKey }>('lead', tradeId)?.insurer;
  }

  /**
   * Where the buyer pays for a trade: the UPI ID the seller gave when opening it. Kept apart from the seller workflow,
   * so GET /trades never carries it; only the payment QR code (upiUri) does, while the buyer has to pay.
   */
  setPayee(tradeId: string, payee: Payee) {
    this.d.store.saveWorkflow('payee', tradeId, payee);
  }

  payee(tradeId: string): Payee | undefined {
    return this.d.store.workflow<Payee>('payee', tradeId);
  }

  onRequest(req: RequestMsg, meta: Pick<Meta, 'consensusTs'>) {
    if (req.seller !== this.accountId || this.get(req.tradeId)) return;
    const t: SellerTrade = { tradeId: req.tradeId, phase: 'quoting', request: req, requestTs: meta.consensusTs, chain: [], notes: [] };
    this.note(t, `request seen; collecting quotes for ${this.d.cfg.quoteWindowSeconds}s`);
    this.save(t);
    this.schedule(t);
  }

  private schedule(t: SellerTrade) {
    const { cfg } = this.d;
    const at = tsToDate(t.requestTs).getTime() + (cfg.quoteWindowSeconds + cfg.mirrorLagSeconds) * 1000;
    clearTimeout(this.timers.get(t.tradeId));
    const timer = setTimeout(
      () => void this.decide(t.tradeId).catch((err) => this.d.log(`[seller] ${t.tradeId} decision failed: ${err.message}`)),
      Math.max(0, at - Date.now()),
    );
    timer.unref();
    this.timers.set(t.tradeId, timer);
  }

  /** Checks every quote received in the window (or any still-valid quote when `late`, e.g. after an approval). */
  async validQuotes(t: SellerTrade, late = false): Promise<{ valid: Candidate[]; rejected: string[] }> {
    const { cfg, store, mirror } = this.d;
    const windowEnd = tsToDate(t.requestTs).getTime() + cfg.quoteWindowSeconds * 1000;
    const domain = quoteDomain(cfg.chainId, cfg.contracts.policyManager);
    const nowS = Math.floor(Date.now() / 1000);
    const valid: Candidate[] = [];
    const rejected: string[] = [];
    const latest = new Map<string, { q: QuoteMsg; ts: string }>();
    for (const m of store.messages('quotes', t.tradeId)) {
      if (!late && tsToDate(m.consensusTs).getTime() > windowEnd) continue;
      latest.set(m.payer, { q: m.body as QuoteMsg, ts: m.consensusTs });
    }
    for (const { q, ts } of latest.values()) {
      if (q.decision !== 'quote') continue;
      const bad = await (async () => {
        if (!q.signature || !q.offers.length || !q.tradeMicroUsdc || !q.expiresAt) return 'incomplete quote';
        if (q.tradeMicroUsdc !== t.request.amountMicroUsdc) return 'priced on another trade amount';
        if (q.expiresAt <= nowS) return 'quote expired';
        if (new Set(q.offers.map((o) => o.coverPct)).size !== q.offers.length) return 'two offers for one cover level';
        const expected = await mirror.evmAddress(q.insurer);
        // The signed statement names this seller and the request's rupee amount: a quote for anyone else, or priced on
        // another amount, fails the signature check.
        const statement: QuoteStatement = {
          tradeId: t.tradeId,
          insurer: expected,
          seller: this.wallet,
          tradeMicroUsdc: q.tradeMicroUsdc,
          tradePaise: t.request.amountPaise,
          expiresAt: q.expiresAt,
          offers: q.offers.map((o) => ({ coverPct: o.coverPct, feeBps: o.feeBps, shareBps: o.shareBps, startRateBps: o.startRateBps, lockBps: o.lockBps })),
        };
        if (quoteSigner(domain, statement, q.signature).toLowerCase() !== expected) return 'signature does not match the insurer';
        // The insurer's identity is its ENS name, not a local list: the signer must be a verified owned account of
        // that name (ENSIP-28), linked to its ERC-8004 entry (ENSIP-25), in the root's insurer list and not paused.
        // Fails closed: an unreachable ENS rejects the quote.
        if (this.d.ens) {
          const why = await this.d.ens.verifySigner(q.ens, expected).catch((err: Error) => `ENS unreachable (${err.message.slice(0, 60)})`);
          if (why) return `ENS: ${why}`;
        }
        q.offers.forEach((o, offerIndex) =>
          valid.push({
            insurer: q.insurer,
            coverPct: o.coverPct,
            feeBps: o.feeBps,
            shareBps: o.shareBps,
            consensusTs: ts,
            quote: statement,
            signature: q.signature!,
            offerIndex,
          }),
        );
        return undefined;
      })();
      if (bad) rejected.push(`${q.ens}: ${bad}`);
    }
    return { valid, rejected };
  }

  async decide(tradeId: string, opts: { late?: boolean } = {}) {
    const { cfg, store } = this.d;
    const t = this.get(tradeId);
    if (!t || !['quoting', 'awaiting_seller_approval', 'declined'].includes(t.phase)) return t;
    if (t.phase === 'declined' && !opts.late) return t;
    const { valid, rejected } = await this.validQuotes(t, opts.late);
    for (const r of rejected) this.note(t, `quote rejected: ${r}`);
    const wanted = this.coverChoice(tradeId);
    const leadKey = this.leadInsurer(tradeId);
    const pick = chooseCover(valid, cfg.seller, wanted, leadKey && cfg.accounts[leadKey].id);
    const amountInr = Number(t.request.amountPaise) / 100;

    let outcome: 'insured' | 'declined' = 'insured';
    let reason: string;
    if (!pick) {
      outcome = 'declined';
      reason = valid.length
        ? wanted
          ? `No full ${wanted}% cover at or under the seller's ${(cfg.seller.maxFeeBps / 100).toFixed(2)}% fee limit`
          : `No cover level fully offered at or under the seller's ${(cfg.seller.maxFeeBps / 100).toFixed(2)}% fee limit`
        : 'No valid quote in the window';
    } else {
      const since = new Date(new Date().toISOString().slice(0, 10)).getTime();
      const usedToday = store
        .workflows<SellerTrade>('seller')
        .filter((x) => x.tradeId !== tradeId && x.decision?.outcome === 'insured' && x.decision.at * 1000 >= since)
        .reduce((s, x) => s + Number(x.request.amountPaise) / 100, 0);
      if (usedToday + amountInr > cfg.seller.dailyLimitInr) {
        outcome = 'declined';
        reason = `Seller's daily limit ₹${cfg.seller.dailyLimitInr} reached`;
      } else if (amountInr > cfg.seller.approvalAboveInr && !t.approved) {
        t.phase = 'awaiting_seller_approval';
        this.note(t, `₹${amountInr} is above the seller's approval size ₹${cfg.seller.approvalAboveInr}; waiting for the seller`);
        this.save(t);
        return t;
      } else {
        reason = `${pick.coverPct}% cover from ${pick.chosen.length} insurer(s) at ${(pick.weightedFeeBps / 100).toFixed(2)}% weighted: ${pick.why}`;
      }
    }

    const at = Math.floor(Date.now() / 1000);
    const insured = outcome === 'insured' && pick;
    const decision: DecisionMsg = {
      v: 1,
      kind: 'decision',
      tradeId,
      seller: this.accountId,
      outcome,
      ...(insured
        ? { coverPct: pick.coverPct, endsAt: at + t.request.coverSeconds, payBy: at + cfg.escrow.paymentWindowMinutes * 60 }
        : {}),
      chosen: insured ? pick.chosen.map((c) => ({ insurer: c.insurer, feeBps: c.feeBps, shareBps: c.takeBps })) : [],
      reason: shortReason(reason!, 120),
      at,
    };
    const r = await this.publish(cfg.topics.decisions, encode(decision));
    t.decision = decision;
    t.phase = outcome;
    this.note(t, `decision ${outcome} posted (decisions #${r.sequence}): ${decision.reason}`);
    // The policy takes the highest lock among the offers taken.
    const lockBps = insured ? Math.max(0, ...pick.chosen.map((c) => c.quote.offers[c.offerIndex].lockBps)) : 0;
    if (lockBps) this.note(t, `buyer lock ${lockBps / 100}%: kept back at release until the cover period and claim grace end; a claim takes it first`);
    this.save(t);

    if (insured) {
      await this.createPolicy(
        t,
        pick.coverPct,
        pick.chosen.map((c) => ({ quote: c.quote, signature: c.signature, offerIndex: c.offerIndex, takeShareBps: c.takeBps })),
      );
    }
    return t;
  }

  approve(tradeId: string) {
    const t = this.get(tradeId);
    if (!t || t.phase !== 'awaiting_seller_approval') return t;
    t.approved = true;
    this.save(t);
    return this.decide(tradeId, { late: true });
  }

  private async createPolicy(t: SellerTrade, coverPct: number, picks: PolicyPick[]) {
    const { chain, evidence } = this.d;
    try {
      if (!chain.ready) throw new ContractsNotReady('ESCROW_ADDRESS / POLICY_MANAGER_ADDRESS');
      const info = await evidence.attester();
      const ev = await evidence.trade(t.tradeId);
      const pass = verifyPass(info, t.tradeId, ev?.pass?.attestation);
      if (!pass.ok) throw new Error(`bank proof: ${pass.reason}`);
      // The policy's buyer is the wallet the pass is bound to; the escrow pays the USDC there.
      const walletPass = verifyWalletPass(info, t.tradeId, pass.value, ev?.pass?.walletPass, undefined, this.wallet);
      if (!walletPass.ok) throw new Error(`wallet pass: ${walletPass.reason}`);
      const range = await chain.coverDurationRange();
      const cover = t.request.coverSeconds;
      if (cover < range.min || cover > range.max) {
        throw new Error(`cover length ${cover}s is outside what PolicyManager accepts (${range.min}s to ${range.max}s)`);
      }
      const tx1 = await chain.createPolicy(t.tradeId, coverPct, cover, picks, walletPass.value);
      t.chain.push(`createPolicy ${tx1}`);
      t.policyCreated = true;
      this.save(t);
      // Escrow locks exactly the policy's amount for the policy's buyer, until the decision's deadline.
      const amount = BigInt(t.request.amountMicroUsdc);
      try {
        const tx2 = await chain.lock(t.tradeId, walletPass.value.statement.buyerWallet, amount, t.decision!.payBy!);
        t.chain.push(`lock ${tx2}`);
      } catch (err) {
        // The fees sit in PolicyManager until the lock window closes; then cancel returns them.
        this.note(t, `lock failed: ${message(err)}; the policy is cancelled once its lock window closes`);
        const p = await chain.getPolicy(t.tradeId);
        this.scheduleCancel(t.tradeId, p.lockDeadline + 1);
        return this.save(t);
      }
      t.locked = true;
      this.note(t, `policy created and USDC locked in escrow until ${new Date(t.decision!.payBy! * 1000).toISOString()}`);
      this.scheduleExpiry(t.tradeId, t.decision!.payBy!);
    } catch (err) {
      this.note(t, err instanceof ContractsNotReady ? err.message : `contract step failed: ${message(err)}`);
    }
    this.save(t);
  }

  private scheduleCancel(tradeId: string, atS: number) {
    const timer = setTimeout(
      () => void this.cancel(tradeId).catch((err) => this.d.log(`[seller] ${tradeId} cancel failed: ${message(err)}`)),
      Math.max(0, atS * 1000 - Date.now()),
    );
    timer.unref();
  }

  /** A policy created but never locked: after its lock window, cancel returns the fees and frees the cover. */
  async cancel(tradeId: string) {
    const t = this.get(tradeId);
    if (!t?.policyCreated || t.locked) return t;
    try {
      const tx = await this.d.chain.cancel('seller', tradeId);
      t.chain.push(`cancel ${tx}`);
      t.phase = 'cancelled';
      this.note(t, 'policy cancelled: fees back to the seller, cover freed');
    } catch (err) {
      this.note(t, err instanceof ContractsNotReady ? err.message : `cancel failed: ${message(err)}`);
    }
    this.save(t);
    return t;
  }

  private scheduleExpiry(tradeId: string, atS: number) {
    clearTimeout(this.expiryTimers.get(tradeId));
    const timer = setTimeout(
      () => void this.expire(tradeId).catch((err) => this.d.log(`[seller] ${tradeId} expire failed: ${message(err)}`)),
      Math.max(0, atS * 1000 - Date.now()),
    );
    timer.unref();
    this.expiryTimers.set(tradeId, timer);
  }

  /**
   * The deadline passed with no release: `expire` sends the USDC and the fee back to the seller. When the buyer marked
   * payment started, Escrow refuses until the extension ends, so a refused first try is retried once after it.
   */
  async expire(tradeId: string) {
    const { cfg, store, chain } = this.d;
    const t = this.get(tradeId);
    if (!t?.locked || (t.phase !== 'insured' && t.phase !== 'payment_proving')) return t;
    // The buyer may have refunded on a failed match, which cancels the policy: then there is nothing left to expire.
    const status = await chain.getPolicy(tradeId).then((p) => p.status, () => undefined);
    if (status === 'Cancelled') {
      t.phase = 'refunded';
      this.note(t, 'the buyer refunded the escrow: USDC and fee are back with the seller');
      this.save(t);
      return t;
    }
    if (store.messages('evidence', tradeId).some((m) => (m.body as EvidenceMsg).evidence === 'payment')) {
      this.note(t, 'payment matched before the deadline; nothing to expire');
      this.save(t);
      return t;
    }
    try {
      const tx = await chain.expire('seller', tradeId);
      t.chain.push(`expire ${tx}`);
      t.phase = 'expired';
      this.note(t, 'no payment by the deadline: USDC and fee back to the seller');
    } catch (err) {
      const ext = cfg.escrow.markPaymentStartedExtensionMinutes;
      if (err instanceof ContractsNotReady) {
        this.note(t, err.message);
      } else if (!t.expireRetried && ext > 0) {
        t.expireRetried = true;
        this.note(t, `expire refused (${message(err)}); the buyer may have marked payment started, so trying again in ${ext} minutes`);
        this.scheduleExpiry(tradeId, t.decision!.payBy! + ext * 60);
      } else {
        this.note(t, `expire failed: ${message(err)}`);
      }
    }
    this.save(t);
    return t;
  }

  /** Starts the seller's UPI proof for the seller's bank (`SELLER_BANK`). Returns the page the seller opens to sign in. */
  async syncPayment(tradeId: string) {
    const t = this.get(tradeId);
    if (!t) throw new Error('unknown trade');
    if (t.decision?.outcome !== 'insured') throw new Error('trade is not insured');
    const outcome = await postPaymentEvidence({ ...this.d, publish: (topic, json) => this.publish(topic, json) }, 'seller', tradeId, this.d.log, 60_000);
    const after = this.get(tradeId)!;
    if (outcome.status === 'matched') {
      after.phase = 'paid';
      clearTimeout(this.expiryTimers.get(tradeId));
      this.note(after, 'payment matched');
    } else {
      this.note(after, `payment not matched: ${outcome.status === 'mismatch' ? outcome.failed.join('; ') : 'no match yet'}`);
    }
    this.save(after);
    return { tradeId, phase: after.phase, outcome: outcome.status };
  }

  async startPaymentProof(tradeId: string, utr?: string) {
    const t = this.get(tradeId);
    if (!t) throw new Error('unknown trade');
    if (t.decision?.outcome !== 'insured') throw new Error('trade is not insured');
    const amountInr = Number(t.request.amountPaise) / 100;
    const check = this.d.cfg.sellerBank === 'kotak' ? 'upi_received_kotak' : 'upi_received_sbi';
    const p = await this.d.evidence.startProof(tradeId, { check, amountInr, ...(utr ? { utr } : {}) });
    t.utr = utr ?? t.utr;
    t.paymentProof = { id: p.id, url: p.verificationUrl, status: p.status };
    t.phase = 'payment_proving';
    this.note(t, 'payment proof started');
    this.save(t);
    void this.finishPayment(tradeId, p.id).catch((err) => this.d.log(`[seller] ${tradeId} payment proof failed: ${err.message}`));
    return { verificationUrl: p.verificationUrl, proofId: p.id };
  }

  private async finishPayment(tradeId: string, proofId: string) {
    const { evidence } = this.d;
    const p = await evidence.waitProof(proofId, 20 * 60_000);
    const t = this.get(tradeId)!;
    t.paymentProof = { ...t.paymentProof!, status: p.status };
    if (p.status !== 'success' || !p.pass) {
      this.note(t, `payment proof ${p.status}${p.rules ? `: ${p.rules.filter((r) => r.kind === 'required' && !r.pass).map((r) => r.rule).join('; ')}` : ''}`);
      t.phase = 'insured';
      return this.save(t);
    }
    this.save(t);
    const outcome = await postPaymentEvidence({ ...this.d, publish: (topic, json) => this.publish(topic, json) }, 'seller', tradeId, this.d.log);
    const after = this.get(tradeId)!;
    if (outcome.status === 'matched') {
      after.phase = 'paid';
      clearTimeout(this.expiryTimers.get(tradeId));
      this.note(after, 'payment matched on both sides');
    } else if (outcome.status === 'mismatch') {
      // Only the buyer may refund early; the expiry timer still returns the USDC if it doesn't.
      after.phase = 'insured';
      this.note(after, `payment didn't match: ${outcome.failed.join('; ') || 'see the evidence service'}; waiting for the buyer's refund or the deadline`);
    } else {
      after.phase = 'insured';
      this.note(after, 'payment not matched yet');
    }
    this.save(after);
  }

  /** Starts the hold proof (`hold_demo`) for a hold naming this trade's UTR. */
  async startHoldProof(tradeId: string, utr: string) {
    const t = this.get(tradeId);
    if (!t) throw new Error('unknown trade');
    if (t.decision?.outcome !== 'insured') throw new Error('trade is not insured');
    const amountInr = Number(t.request.amountPaise) / 100;
    const p = await this.d.evidence.startProof(tradeId, { check: 'hold_demo', amountInr, utr });
    t.utr = utr;
    t.holdProof = { id: p.id, url: p.verificationUrl, status: p.status };
    t.phase = 'hold_proving';
    this.note(t, 'hold proof started');
    this.save(t);
    void this.finishHold(tradeId, p.id).catch((err) => this.d.log(`[seller] ${tradeId} hold proof failed: ${err.message}`));
    return { verificationUrl: p.verificationUrl, proofId: p.id };
  }

  private async finishHold(tradeId: string, proofId: string) {
    const { evidence } = this.d;
    const p = await evidence.waitProof(proofId, 20 * 60_000);
    const t = this.get(tradeId)!;
    t.holdProof = { ...t.holdProof!, status: p.status };
    if (p.status !== 'success' || !p.pass) {
      this.note(t, `hold proof ${p.status}${p.rules ? `: ${p.rules.filter((r) => r.kind === 'required' && !r.pass).map((r) => r.rule).join('; ')}` : ''}`);
      t.phase = 'paid';
      return this.save(t);
    }
    t.phase = 'hold_proven';
    this.save(t);
    await this.claim(tradeId);
  }

  /**
   * Claims on a proven hold: checks the hold against the payment match and the policy period, calls
   * PolicyManager.claim, and only once the claim is paid posts the hold, with the claim's transaction, so insurers and
   * the recovery agent act on paid claims only. Without contracts the trade stays `hold_proven`; call it again later.
   */
  async claim(tradeId: string) {
    const { evidence, cfg, chain } = this.d;
    const t = this.get(tradeId);
    if (!t) throw new Error('unknown trade');
    if (t.phase !== 'hold_proven') throw new Error(`trade is ${t.phase}, not hold_proven`);
    const info = await evidence.attester();
    const ev = await evidence.trade(tradeId);
    const payment = verifyPayment(info, tradeId, ev?.payment?.attestation);
    if (!payment.ok) {
      this.note(t, `hold can't be claimed: ${payment.reason}`);
      return this.save(t);
    }
    const hold = verifyHold(info, tradeId, ev?.hold?.hold, payment.value.statement.utrHash);
    if (!hold.ok) {
      this.note(t, `hold can't be claimed: ${hold.reason}`);
      return this.save(t);
    }
    let tx: string;
    try {
      // The cover period is the policy's on-chain one (it starts at release); bank tables show the date only, so the
      // hold may be dated from the start of the IST day of release.
      const policy = await chain.getPolicy(tradeId);
      if (policy.status !== 'Active') {
        this.note(t, `policy is ${policy.status}; no claim`);
        return this.save(t);
      }
      const holdDate = hold.value.statement.holdDate;
      if (holdDate < istDayStart(policy.startedAt) || holdDate > policy.endsAt) {
        this.note(t, 'hold date is outside the policy period; no claim');
        return this.save(t);
      }
      tx = await chain.claim(tradeId, hold.value);
    } catch (err) {
      this.note(t, err instanceof ContractsNotReady ? `${err.message}; the claim, and the hold record, wait for it` : `claim failed: ${message(err)}`);
      return this.save(t);
    }
    const paid = payoutMicro(
      BigInt(hold.value.statement.amountPaise),
      BigInt(t.request.amountPaise),
      BigInt(t.request.amountMicroUsdc),
      t.decision!.coverPct!,
    );
    t.chain.push(`claim ${tx}`);
    t.claim = { tx, paidMicro: paid.toString() };
    t.phase = 'claimed';
    this.note(t, `claim paid: ${Number(paid) / 1e6} USDC, the smaller of the amount held and the cover`);
    this.save(t);

    const msg: EvidenceMsg = {
      v: 1,
      kind: 'evidence',
      tradeId,
      evidence: 'hold',
      attestationHash: holdHash(info, hold.value),
      holdDate: hold.value.statement.holdDate,
      claimTx: tx,
      ...(ev?.hold?.reclaim && { reclaimProofHash: ev.hold.reclaim.proofHash }),
      at: Math.floor(Date.now() / 1000),
    };
    const r = await this.publish(cfg.topics.evidence, encode(msg));
    const after = this.get(tradeId)!;
    this.note(after, `hold and paid claim posted (evidence #${r.sequence})`);
    this.save(after);
    return after;
  }

  /**
   * The bank lifted the hold, so the seller has the money back: pays the pools back what the claim paid, which clears
   * the seller's debt. Called when the recovery agent finds the hold lifted, or again by hand if a contract step failed.
   */
  async repay(tradeId: string) {
    const t = this.get(tradeId);
    if (!t) throw new Error('unknown trade');
    if (t.phase !== 'claimed' || !t.claim) throw new Error(`trade is ${t.phase}; nothing to repay`);
    try {
      const tx = await this.d.chain.repay(BigInt(t.claim.paidMicro));
      t.chain.push(`repay ${tx}`);
      t.repay = { tx, amountMicro: t.claim.paidMicro, at: new Date().toISOString() };
      t.phase = 'repaid';
      this.note(t, `hold lifted: repaid ${Number(t.claim.paidMicro) / 1e6} USDC to the pools`);
    } catch (err) {
      this.note(t, err instanceof ContractsNotReady ? err.message : `repay failed: ${message(err)}`);
    }
    this.save(t);
    return t;
  }
}

/** What the both-sides UPI match came to. A mismatch carries the failed match the evidence service signed. */
export type PaymentOutcome =
  | { status: 'matched' }
  | { status: 'mismatch'; attestation: Attestation; failed: string[] }
  | { status: 'pending' };

/**
 * Posts the both-sides payment match once (buyer or seller, whoever sees it first) and releases the USDC if contracts
 * exist. A match the evidence service signed as failed comes back as a mismatch, for the buyer's refund.
 */
export async function postPaymentEvidence(
  d: { cfg: Config; store: Store; evidence: EvidenceClient; chain: Chain; hedera: Client; publish?: Publish },
  role: 'buyer' | 'seller',
  tradeId: string,
  log: (line: string) => void,
  waitMs = 30 * 60_000,
): Promise<PaymentOutcome> {
  const until = Date.now() + waitMs;
  const info = await d.evidence.attester();
  const publish: Publish = d.publish ?? ((topic, json) => submitMessage(d.hedera, topic, json));
  while (Date.now() < until) {
    if (d.store.messages('evidence', tradeId).some((m) => (m.body as EvidenceMsg).evidence === 'payment')) return { status: 'matched' };
    const ev = await d.evidence.trade(tradeId);
    const payment = verifyPayment(info, tradeId, ev?.payment?.attestation);
    if (payment.ok) {
      const msg: EvidenceMsg = {
        v: 1,
        kind: 'evidence',
        tradeId,
        evidence: 'payment',
        attestationHash: attestationHash(info, payment.value),
        ...(ev?.payment?.reclaim && { reclaimProofHash: ev.payment.reclaim.proofHash }),
        at: Math.floor(Date.now() / 1000),
      };
      const r = await publish(d.cfg.topics.evidence, encode(msg));
      log(`[${role}] ${tradeId} payment match posted (evidence #${r.sequence})`);
      try {
        const tx = await d.chain.release(role, tradeId, payment.value);
        log(`[${role}] ${tradeId} USDC released (${tx})`);
      } catch (err) {
        log(`[${role}] ${tradeId} ${err instanceof ContractsNotReady ? err.message : `release failed: ${message(err)}`}`);
      }
      return { status: 'matched' };
    }
    if (ev?.payment && !ev.payment.pass) {
      const failed = ev.payment.rules.filter((r) => !r.pass).map((r) => r.rule);
      log(`[${role}] ${tradeId} payment did not match: ${failed.join('; ')}`);
      const signed = verifyFailedPayment(info, tradeId, ev.payment.attestation);
      if (signed.ok) return { status: 'mismatch', attestation: signed.value, failed };
      log(`[${role}] ${tradeId} the failed match can't be used for a refund: ${signed.reason}`);
      return { status: 'pending' };
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  log(`[${role}] ${tradeId} no payment match yet (the other side's proof is missing)`);
  return { status: 'pending' };
}
