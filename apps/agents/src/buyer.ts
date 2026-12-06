// The buyer's agent. Fixed rules, no model. It starts the buyer's bank proof (`pass_sbi`), checks the signed result
// itself, and posts the trade request and the pass's hash; after the buyer pays by UPI it starts the buyer's payment
// proof (`upi_sent_sbi`) and posts the both-sides match when it lands. If the seller is still silent shortly before
// the payment deadline, it calls Escrow.markPaymentStarted for more time. It never holds the buyer's money.

import { randomBytes } from 'node:crypto';
import type { Client } from '@hiero-ledger/sdk';
import { ContractsNotReady, type Chain } from './chain.js';
import type { Config } from './config.js';
import { attestationHash, riskHash, verifyPass, verifyRisk, type Attestation, type EvidenceClient } from './evidence.js';
import { submitMessage } from './hedera.js';
import { evmWallet } from './keys.js';
import { encode, type DecisionMsg, type EvidenceMsg, type RequestMsg } from './messages.js';
import { postPaymentEvidence } from './seller.js';
import type { Mirror } from './hedera.js';
import { fitSale } from './premium.js';
import type { Store } from './store.js';

type Publish = (topicId: string, json: string) => Promise<{ sequence: number; transactionId: string }>;

export interface BuyerTrade {
  tradeId: string;
  phase: 'proving' | 'proof_failed' | 'requested' | 'payment_proving' | 'paid';
  amountInr: number;
  amountMicroUsdc: string;
  coverSeconds: number;
  buyerName?: string;
  seller: string;
  passProof: { id: string; url: string; status: string; failed?: string[] };
  paymentProof?: { id: string; url: string; status: string };
  /** When the buyer said the UPI payment was sent (unix seconds), without a proof of their own. */
  sentAt?: number;
  request?: RequestMsg;
  /** When the agent calls markPaymentStarted if the seller is still silent (unix seconds); set once the buyer has paid. */
  markAt?: number;
  /** Set once markPaymentStarted went through. */
  marked?: boolean;
  /** Set once the unused lock came back. */
  lockReleased?: boolean;
  /**
   * A matched buyer's own wallet: the escrow pays the USDC there. Calls only that wallet may make (markPaymentStarted,
   * refundOnMismatch, withdrawBuyer) are the buyer's to make; this agent tells them instead.
   */
  externalWallet?: string;
  notes: string[];
}

/** When to call markPaymentStarted: the lead time before the deadline, or now if that has passed but the deadline hasn't. */
export function markPaymentStartedAt(payBy: number, leadMinutes: number, nowS: number): number | undefined {
  if (nowS >= payBy) return undefined;
  return Math.max(nowS, payBy - leadMinutes * 60);
}

export class Buyer {
  private readonly markTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly d: {
      cfg: Config;
      store: Store;
      evidence: EvidenceClient;
      chain: Chain;
      /** Looks up the seller's wallet, which the buyer's pass names. */
      mirror: Mirror;
      hedera: Client;
      log: (line: string) => void;
      /** Posts to a topic; defaults to a real Hedera submit with the buyer's client. Replaced only in tests. */
      publish?: Publish;
    },
  ) {}

  private publish(topicId: string, json: string) {
    return this.d.publish ? this.d.publish(topicId, json) : submitMessage(this.d.hedera, topicId, json);
  }

  get(tradeId: string) {
    return this.d.store.workflow<BuyerTrade>('buyer', tradeId);
  }

  private save(t: BuyerTrade) {
    this.d.store.saveWorkflow('buyer', t.tradeId, t);
  }

  private note(t: BuyerTrade, line: string) {
    t.notes.push(`${new Date().toISOString()} ${line}`);
    this.d.log(`[buyer] ${t.tradeId} ${line}`);
  }

  /**
   * Takes back what is due to the buyer: each trade's unused lock once its claim window has ended, and anything a review
   * credited. Run every minute. A lock under review or forfeited is refused by the contract and left alone.
   */
  async sweepLocks(nowS = Math.floor(Date.now() / 1000)) {
    const { chain, log } = this.d;
    try {
      for (const t of this.d.store.workflows<BuyerTrade>('buyer')) {
        if (t.lockReleased || !t.request) continue;
        const { amount, releasableAt } = await chain.lockedOf(t.tradeId);
        if (amount === 0n || !releasableAt || nowS < releasableAt) continue;
        try {
          const tx = await chain.releaseLocked(t.tradeId);
          t.lockReleased = true;
          this.note(t, `lock of ${Number(amount) / 1e6} USDC released to the buyer (${tx})`);
          this.save(t);
        } catch (err) {
          log(`[buyer] ${t.tradeId} lock not released: ${(err as Error).message}`);
        }
      }
      const owed = await chain.buyerOwed(this.wallet);
      if (owed > 0n) log(`[buyer] withdrew ${Number(owed) / 1e6} USDC credited by the lock (${await chain.withdrawBuyer()})`);
    } catch (err) {
      if (!(err instanceof ContractsNotReady)) log(`[buyer] lock sweep failed: ${(err as Error).message}`);
    }
  }

  /** Restarts markPaymentStarted timers after a restart. */
  resume() {
    for (const t of this.d.store.workflows<BuyerTrade>('buyer')) {
      if (t.markAt && !t.marked && t.phase === 'payment_proving') this.scheduleMark(t.tradeId, t.markAt);
    }
  }

  /** The buyer's wallet: the pass is bound to it, and the escrow pays the USDC to it. */
  get wallet() {
    return evmWallet(this.d.cfg.accounts.buyer.key).address;
  }

  /**
   * Opens a trade: starts the bank proof, bound to the buyer's wallet and naming the seller's, and returns the page
   * where the buyer signs in.
   */
  async startTrade(input: { amountInr: number; amountUsdc: number; coverHours: number; buyerName?: string; seller?: string; buyerWallet?: string }) {
    const external = input.buyerWallet && input.buyerWallet.toLowerCase() !== this.wallet.toLowerCase() ? input.buyerWallet : undefined;
    const tradeId = `tz-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    const seller = input.seller ?? this.d.cfg.accounts.seller.id;
    const sellerWallet = await this.d.mirror.evmAddress(seller);
    // The premium has to fit before the bank proof, which fixes the rupee amount.
    const asked = { amountMicro: BigInt(Math.round(input.amountUsdc * 1_000_000)), amountPaise: BigInt(Math.round(input.amountInr * 100)) };
    let sale = { ...asked, reduced: false };
    let unchecked: string | undefined;
    let balanceMicro: bigint | undefined;
    try {
      balanceMicro = await this.d.mirror.tokenBalance(seller, this.d.cfg.usdcTokenId);
    } catch (err) {
      unchecked = (err as Error).message;
    }
    if (balanceMicro !== undefined) sale = fitSale({ ...asked, balanceMicro, maxFeeBps: this.d.cfg.seller.maxFeeBps });
    const amountInr = Number(sale.amountPaise) / 100;
    const p = await this.d.evidence.startProof(tradeId, {
      check: 'pass_sbi',
      amountInr,
      buyerWallet: external ?? this.wallet,
      sellerWallet,
      ...(input.buyerName ? { buyerName: input.buyerName } : {}),
    });
    const t: BuyerTrade = {
      tradeId,
      phase: 'proving',
      amountInr,
      amountMicroUsdc: sale.amountMicro.toString(),
      coverSeconds: Math.round(input.coverHours * 3600),
      buyerName: input.buyerName,
      seller,
      ...(external ? { externalWallet: external } : {}),
      passProof: { id: p.id, url: p.verificationUrl, status: p.status },
      notes: [],
    };
    this.note(t, 'bank proof started; waiting for the buyer to sign in');
    if (sale.reduced) this.note(t, `sale reduced to ${Number(sale.amountMicro) / 1e6} USDC for ₹${amountInr}, leaving room for the premium`);
    if (unchecked) this.note(t, `seller's balance not checked: ${unchecked}`);
    this.save(t);
    void this.finishPass(tradeId).catch((err) => this.d.log(`[buyer] ${tradeId} bank proof failed: ${err.message}`));
    return { tradeId, verificationUrl: p.verificationUrl, amountInr, amountUsdc: Number(sale.amountMicro) / 1e6, reduced: sale.reduced };
  }

  /**
   * Starts a trade on a bank proof the buyer already gave: a registration under 30 minutes old that names this seller,
   * for exactly this rupee amount. The trade takes the registration's ID, which the signed pass is bound to, so no new
   * bank sign-in is needed. The contracts still check the pass is fresh, for this trade, buyer and seller, and unused.
   */
  async startTradeFromProof(input: {
    tradeId: string;
    proof: { id: string; url: string };
    amountInr: number;
    amountUsdc: number;
    coverHours: number;
    buyerWallet?: string;
    seller?: string;
  }) {
    if (this.get(input.tradeId)) throw new Error('a trade already uses this bank proof');
    const external = input.buyerWallet && input.buyerWallet.toLowerCase() !== this.wallet.toLowerCase() ? input.buyerWallet : undefined;
    const t: BuyerTrade = {
      tradeId: input.tradeId,
      phase: 'proving',
      amountInr: input.amountInr,
      amountMicroUsdc: BigInt(Math.round(input.amountUsdc * 1_000_000)).toString(),
      coverSeconds: Math.round(input.coverHours * 3600),
      seller: input.seller ?? this.d.cfg.accounts.seller.id,
      ...(external ? { externalWallet: external } : {}),
      passProof: { id: input.proof.id, url: input.proof.url, status: 'success' },
      notes: [],
    };
    this.note(t, "using the buyer's registration bank proof (under 30 minutes old); no new sign-in");
    this.save(t);
    void this.finishPass(input.tradeId).catch((err) => this.d.log(`[buyer] ${input.tradeId} bank proof failed: ${err.message}`));
    return { tradeId: input.tradeId, verificationUrl: undefined as string | undefined, amountInr: input.amountInr, amountUsdc: input.amountUsdc, reduced: false };
  }

  /** Waits for the bank proof, checks it, then posts the request and the pass's hash. Exposed for tests. */
  async finishPass(tradeId: string) {
    const { evidence, cfg } = this.d;
    const t = this.get(tradeId)!;
    const p = await evidence.waitProof(t.passProof.id, 20 * 60_000);
    t.passProof.status = p.status;
    if (p.status !== 'success' || !p.pass) {
      t.phase = 'proof_failed';
      t.passProof.failed = p.rules?.filter((r) => r.kind === 'required' && !r.pass).map((r) => r.rule) ?? [p.error?.code ?? p.status];
      this.note(t, `bank proof ${p.status}: ${t.passProof.failed.join('; ')}`);
      return this.save(t);
    }
    // Check the signed result here before asking anyone to insure it.
    const info = await evidence.attester();
    const ev = await evidence.trade(tradeId);
    const pass = verifyPass(info, tradeId, ev?.pass?.attestation);
    if (!pass.ok) {
      t.phase = 'proof_failed';
      this.note(t, `bank proof rejected: ${pass.reason}`);
      return this.save(t);
    }
    const risk = verifyRisk(info, tradeId, pass.value, ev?.pass?.riskFeatures);
    if (!risk.ok) {
      t.phase = 'proof_failed';
      this.note(t, `risk numbers rejected: ${risk.reason}`);
      return this.save(t);
    }
    const passHash = attestationHash(info, pass.value);
    const req: RequestMsg = {
      v: 1,
      kind: 'request',
      tradeId,
      seller: t.seller,
      amountPaise: String(Math.round(t.amountInr * 100)),
      amountMicroUsdc: t.amountMicroUsdc,
      coverSeconds: t.coverSeconds,
      passHash,
      ...(risk.value ? { riskHash: riskHash(info, risk.value) } : {}),
      signals: {
        salary: pass.value.statement.salary,
        ageVerified: pass.value.statement.ageVerified,
        ...(risk.value
          ? {
              risk: {
                balanceMultiple: risk.value.statement.balanceMultiple,
                burstSharePct: risk.value.statement.burstSharePct,
                quietDays: risk.value.statement.quietDays,
              },
            }
          : {}),
      },
      at: Math.floor(Date.now() / 1000),
    };
    const r = await this.publish(cfg.topics.requests, encode(req));
    t.request = req;
    t.phase = 'requested';
    this.note(t, `request posted (requests #${r.sequence}); insurers have ${cfg.quoteWindowSeconds}s to quote`);
    this.save(t);
    // The pass on the evidence record, beside the payment, hold and recovery records: its hash, never its contents.
    const passMsg: EvidenceMsg = {
      v: 1,
      kind: 'evidence',
      tradeId,
      evidence: 'pass',
      attestationHash: passHash,
      ...(ev?.pass?.reclaim && { reclaimProofHash: ev.pass.reclaim.proofHash }),
      at: Math.floor(Date.now() / 1000),
    };
    try {
      const e = await this.publish(cfg.topics.evidence, encode(passMsg));
      this.note(t, `pass record posted (evidence #${e.sequence})`);
    } catch (err) {
      this.note(t, `pass record not posted: ${(err as Error).message}`);
    }
    this.save(t);
  }

  /** After paying by UPI: starts the buyer's payment proof. Returns the page where the buyer signs in. */
  async startPayment(tradeId: string, utr?: string) {
    const t = this.get(tradeId);
    if (!t) throw new Error('unknown trade');
    if (t.phase !== 'requested' && t.phase !== 'payment_proving') throw new Error(`trade is ${t.phase}`);
    const p = await this.d.evidence.startProof(tradeId, { check: 'upi_sent_sbi', amountInr: t.amountInr, ...(utr ? { utr } : {}) });
    t.paymentProof = { id: p.id, url: p.verificationUrl, status: p.status };
    t.phase = 'payment_proving';
    this.note(t, 'payment proof started');
    this.save(t);
    void this.finishPayment(tradeId, p.id).catch((err) => this.d.log(`[buyer] ${tradeId} payment proof failed: ${err.message}`));
    return { verificationUrl: p.verificationUrl, proofId: p.id };
  }

  /** The seller's decision for this trade, as posted on the decisions topic. */
  private decision(tradeId: string): DecisionMsg | undefined {
    // The latest: the seller may decline and then decide again (another cover level, /requote).
    return this.d.store.messages('decisions', tradeId).at(-1)?.body as DecisionMsg | undefined;
  }

  private async finishPayment(tradeId: string, proofId: string) {
    const p = await this.d.evidence.waitProof(proofId, 20 * 60_000);
    const t = this.get(tradeId)!;
    t.paymentProof = { ...t.paymentProof!, status: p.status };
    if (p.status !== 'success' || !p.pass) {
      this.note(t, `payment proof ${p.status}${p.rules ? `: ${p.rules.filter((r) => r.kind === 'required' && !r.pass).map((r) => r.rule).join('; ')}` : ''}`);
      t.phase = 'requested';
      return this.save(t);
    }
    this.save(t);
    await this.awaitMatch(tradeId);
  }

  /**
   * The buyer says the UPI payment is sent, with no proof of its own: the seller's bank proof decides, checking the
   * amount and that the sender's name is the buyer's. The agent then waits for the match as after a proof.
   */
  async markSent(tradeId: string) {
    const t = this.get(tradeId);
    if (!t) throw new Error('unknown trade');
    if (t.phase !== 'requested') throw new Error(`trade is ${t.phase}`);
    const decision = this.decision(tradeId);
    if (decision?.outcome !== 'insured') throw new Error('trade is not insured');
    t.phase = 'payment_proving';
    t.sentAt = Math.floor(Date.now() / 1000);
    this.note(t, "buyer says the UPI payment is sent; waiting for the seller's bank check");
    this.save(t);
    void this.awaitMatch(tradeId).catch((err) => this.d.log(`[buyer] ${tradeId} waiting for the payment match failed: ${err.message}`));
    return { tradeId, phase: t.phase };
  }

  /** After paying: asks for more time near the deadline if the seller is silent, then waits for the payment match. */
  private async awaitMatch(tradeId: string) {
    const { cfg } = this.d;
    const t = this.get(tradeId)!;
    // If the seller's side is still missing near the deadline, ask for more time.
    const payBy = this.decision(tradeId)?.payBy;
    const nowS = Math.floor(Date.now() / 1000);
    const markAt = payBy ? markPaymentStartedAt(payBy, cfg.escrow.markPaymentStartedLeadMinutes, nowS) : undefined;
    if (markAt) {
      t.markAt = markAt;
      this.scheduleMark(tradeId, markAt);
    } else if (payBy) {
      this.note(t, 'the payment deadline has passed; too late to mark payment started');
    }
    this.save(t);
    // Wait for the match until the deadline plus the extension, at least the default 30 minutes.
    const waitMs = payBy ? Math.max(30 * 60_000, (payBy + cfg.escrow.markPaymentStartedExtensionMinutes * 60) * 1000 - Date.now()) : undefined;
    const outcome = await postPaymentEvidence({ ...this.d, publish: (topic, json) => this.publish(topic, json) }, 'buyer', tradeId, this.d.log, waitMs);
    clearTimeout(this.markTimers.get(tradeId));
    const after = this.get(tradeId)!;
    after.phase = outcome.status === 'matched' ? 'paid' : 'requested';
    this.note(
      after,
      outcome.status === 'matched'
        ? 'payment matched on both sides'
        : outcome.status === 'mismatch'
          ? `payment didn't match: ${outcome.failed.join('; ') || 'see the evidence service'}`
          : 'payment not matched yet',
    );
    // Refund only when the buyer's own bank proof passed: then both sides were read and disagree. A failed check of the
    // seller's bank alone (a name the bank shortened oddly, say) leaves the buyer free to prove the payment instead.
    if (outcome.status === 'mismatch' && after.paymentProof?.status === 'success') await this.refund(after, outcome.attestation);
    else if (outcome.status === 'mismatch') this.note(after, 'the buyer can prove the payment from their own bank; otherwise the trade expires at its deadline');
    this.save(after);
  }

  /** A signed payment mismatch: the buyer returns the escrowed USDC to the seller, which cancels the policy. */
  private async refund(t: BuyerTrade, payment: Attestation) {
    if (t.externalWallet) {
      this.note(t, 'the buyer can refund the seller with refundOnMismatch from their own wallet; otherwise the trade expires at its deadline');
      return;
    }
    try {
      const tx = await this.d.chain.refundOnMismatch(t.tradeId, payment);
      this.note(t, `escrow refunded to the seller (${tx})`);
    } catch (err) {
      this.note(t, err instanceof ContractsNotReady ? err.message : `refundOnMismatch failed: ${(err as Error).message}`);
    }
  }

  private scheduleMark(tradeId: string, atS: number) {
    clearTimeout(this.markTimers.get(tradeId));
    const timer = setTimeout(
      () => void this.markIfSellerSilent(tradeId).catch((err) => this.d.log(`[buyer] ${tradeId} markPaymentStarted failed: ${err.message}`)),
      Math.max(0, atS * 1000 - Date.now()),
    );
    timer.unref();
    this.markTimers.set(tradeId, timer);
  }

  /** Calls Escrow.markPaymentStarted once, only while the buyer has paid and no payment match is on the topic yet. */
  async markIfSellerSilent(tradeId: string) {
    const t = this.get(tradeId);
    if (!t || t.marked || t.phase !== 'payment_proving') return t;
    if (t.externalWallet) {
      this.note(t, 'seller still silent: the buyer can call markPaymentStarted on Escrow from their own wallet for 15 more minutes');
      this.save(t);
      return t;
    }
    if (this.d.store.messages('evidence', tradeId).some((m) => (m.body as EvidenceMsg).evidence === 'payment')) return t;
    try {
      const tx = await this.d.chain.markPaymentStarted(tradeId);
      t.marked = true;
      this.note(t, `seller still silent: payment marked started on Escrow (${tx}), ${this.d.cfg.escrow.markPaymentStartedExtensionMinutes} more minutes`);
    } catch (err) {
      this.note(t, err instanceof ContractsNotReady ? err.message : `markPaymentStarted failed: ${(err as Error).message}`);
    }
    this.save(t);
    return t;
  }
}
