// The recovery agent. It starts when a claim is paid: the seller posts the hold with its claim transaction, and the
// agent checks that transaction on-chain before it opens a case. It builds the evidence pack from the public topics and
// the evidence service, posts the pack's hash, and has the model draft the seller's letter to the bank for the
// 20-day reply window. It tracks the deadline: on each reminder date it asks the seller to re-check the hold, and when
// a re-check shows the hold lifted it asks the seller's agent to repay the pools. It cannot move pool money: a
// write-off needs a team member's approval through the API, and contract calls run only once the contracts exist.

import type OpenAI from 'openai';
import type { Client } from '@hiero-ledger/sdk';
import { keccak256, toUtf8Bytes } from 'ethers';
import { ContractsNotReady, type Chain } from './chain.js';
import type { Config } from './config.js';
import { holdRecheckOutcome, verifyHold, verifyPayment, type EvidenceClient } from './evidence.js';
import { hashscan, submitMessage, tsToDate } from './hedera.js';
import { encode, type DecisionMsg, type EvidenceMsg, type RequestMsg } from './messages.js';
import { RECOVERY_SYSTEM } from './prompts.js';
import type { SellerTrade } from './seller.js';
import type { Store } from './store.js';

export interface HoldRecheck {
  proofId: string;
  url: string;
  startedAt: string;
  status: string;
  /** `lifted`, `held` or `unclear`, once the proof is done. */
  outcome?: 'lifted' | 'held' | 'unclear';
}

export interface RecoveryCase {
  tradeId: string;
  phase: 'drafting' | 'letter_ready' | 'letter_failed' | 'hold_lifted' | 'repaid' | 'write_off_proposed';
  /** The paid PolicyManager.claim transaction this case started from. */
  claimTx?: string;
  pack: Record<string, unknown>;
  packHash: string;
  letter?: string;
  letterModel?: string;
  replyDeadline: string;
  /** Dates (YYYY-MM-DD) on which the seller is asked to re-check the hold. */
  reminders: string[];
  /** Reminder dates already acted on. */
  remindersSent?: string[];
  rechecks?: HoldRecheck[];
  writeOff?: { approvedBy: string; at: string; tx?: string; note: string };
  notes: string[];
}

const OPEN: RecoveryCase['phase'][] = ['letter_ready', 'letter_failed'];

/**
 * The buyer's review (BuyerLock): what the team decided and why. The reasons stay here; only their hash goes on-chain,
 * and a forfeit still needs the team owner to confirm it on BuyerLock before the deadline.
 */
export interface ReviewRecord {
  tradeId: string;
  steps: { action: 'open' | 'propose_forfeit' | 'finalize'; approvedBy?: string; reason?: string; evidenceHash?: string; tx?: string; at: string; note: string }[];
}

const evidenceHashOf = (x: unknown) => keccak256(toUtf8Bytes(JSON.stringify(x)));

export class Recovery {
  private readonly opening = new Set<string>();

  constructor(
    private readonly d: {
      cfg: Config;
      store: Store;
      evidence: EvidenceClient;
      chain: Pick<Chain, 'claimSucceeded' | 'writeOff' | 'reviewOf' | 'openReview' | 'proposeForfeit' | 'finalizeReview'>;
      hedera: Client;
      llm: OpenAI;
      log: (line: string) => void;
      /** Asks the seller's agent to repay the pools once the hold is lifted. Returns the seller's trade phase after. */
      onHoldLifted?: (tradeId: string) => Promise<{ phase: string } | undefined>;
      /** Posts to a topic; defaults to a real Hedera submit with the recovery agent's client. Replaced only in tests. */
      publish?: (topicId: string, json: string) => Promise<{ sequence: number; transactionId: string }>;
    },
  ) {}

  get(tradeId: string) {
    return this.d.store.workflow<RecoveryCase>('recovery', tradeId);
  }

  private save(c: RecoveryCase) {
    this.d.store.saveWorkflow('recovery', c.tradeId, c);
  }

  private note(c: RecoveryCase, line: string) {
    c.notes.push(`${new Date().toISOString()} ${line}`);
    this.d.log(`[recovery] ${c.tradeId} ${line}`);
  }

  private publish(topicId: string, json: string) {
    return this.d.publish ? this.d.publish(topicId, json) : submitMessage(this.d.hedera, topicId, json);
  }

  onEvidence(e: EvidenceMsg) {
    if (e.evidence !== 'hold' || this.get(e.tradeId) || this.opening.has(e.tradeId)) return;
    this.opening.add(e.tradeId);
    return this.openOnPaidClaim(e)
      .catch((err) => this.d.log(`[recovery] ${e.tradeId} failed: ${err.message}`))
      .finally(() => this.opening.delete(e.tradeId));
  }

  /** Opens a case only for a hold whose claim transaction is a paid claim for this trade, checked on-chain. */
  private async openOnPaidClaim(e: EvidenceMsg) {
    if (!e.claimTx) return this.d.log(`[recovery] ${e.tradeId} hold posted without a paid claim; no case`);
    let paid: boolean;
    try {
      paid = await this.d.chain.claimSucceeded(e.claimTx, e.tradeId);
    } catch (err) {
      return this.d.log(`[recovery] ${e.tradeId} can't check the claim: ${(err as Error).message}`);
    }
    if (!paid) return this.d.log(`[recovery] ${e.tradeId} ${e.claimTx} is not a paid claim for this trade; no case`);
    return this.open(e.tradeId, e.claimTx);
  }

  async open(tradeId: string, claimTx?: string) {
    const { cfg, store, evidence } = this.d;
    const info = await evidence.attester();
    const ev = await evidence.trade(tradeId);
    const payment = verifyPayment(info, tradeId, ev?.payment?.attestation);
    if (!payment.ok) throw new Error(payment.reason);
    const hold = verifyHold(info, tradeId, ev?.hold?.hold, payment.value.statement.utrHash);
    if (!hold.ok) throw new Error(hold.reason);

    const first = <T>(topic: 'requests' | 'decisions') => store.messages(topic, tradeId)[0] as { body: T; seq: number; consensusTs: string } | undefined;
    const req = first<RequestMsg>('requests');
    const dec = first<DecisionMsg>('decisions');
    const evidenceMsgs = store.messages('evidence', tradeId);
    const at = (ts?: string) => (ts ? tsToDate(ts).toISOString() : undefined);
    const seller = store.workflow<SellerTrade>('seller', tradeId);

    const pack = {
      tradeId,
      network: cfg.network,
      trade: req && {
        amountInr: Number(req.body.amountPaise) / 100,
        amountUsdc: Number(req.body.amountMicroUsdc) / 1e6,
        requestedAt: at(req.consensusTs),
        requestMessage: { topic: cfg.topics.requests, sequence: req.seq },
      },
      checksBeforeTrade: {
        bankProof: 'Buyer proved from their own netbanking: account and holder, lowest balance over 14 days at least the trade amount.',
        salaryShown: req?.body.signals.salary,
        accountAgeProven: req?.body.signals.ageVerified,
        passHash: req?.body.passHash,
      },
      policy: dec && {
        decidedAt: at(dec.consensusTs),
        outcome: dec.body.outcome,
        coverPct: dec.body.coverPct,
        coverInr: req && dec.body.coverPct ? (Number(req.body.amountPaise) / 100) * (dec.body.coverPct / 100) : undefined,
        insurers: dec.body.chosen,
        endsAt: dec.body.endsAt && new Date(dec.body.endsAt * 1000).toISOString(),
        decisionMessage: { topic: cfg.topics.decisions, sequence: dec.seq },
      },
      payment: {
        matchedOnBothSides: true,
        attestationHash: (evidenceMsgs.find((m) => (m.body as EvidenceMsg).evidence === 'payment')?.body as EvidenceMsg | undefined)?.attestationHash,
      },
      hold: {
        amountHeldInr: hold.value.statement.amountPaise / 100,
        holdDate: new Date(hold.value.statement.holdDate * 1000).toISOString().slice(0, 10),
        holdRefHash: hold.value.statement.holdRefHash,
        source: 'Demo Bank (labelled test bank)',
      },
      ...(claimTx ? { claim: { transaction: claimTx, link: hashscan(cfg.network, 'transaction', claimTx) } } : {}),
      links: {
        requests: hashscan(cfg.network, 'topic', cfg.topics.requests),
        decisions: hashscan(cfg.network, 'topic', cfg.topics.decisions),
        evidence: hashscan(cfg.network, 'topic', cfg.topics.evidence),
      },
    };
    const packHash = keccak256(toUtf8Bytes(JSON.stringify(pack)));
    const holdDay = new Date(hold.value.statement.holdDate * 1000);
    const deadline = new Date(holdDay.getTime() + cfg.recovery.replyWindowDays * 86_400_000);
    const c: RecoveryCase = {
      tradeId,
      phase: 'drafting',
      ...(claimTx ? { claimTx } : {}),
      pack,
      packHash,
      replyDeadline: deadline.toISOString().slice(0, 10),
      reminders: cfg.recovery.reminderDays.map((n) => new Date(holdDay.getTime() + n * 86_400_000).toISOString().slice(0, 10)),
      remindersSent: [],
      rechecks: [],
      notes: [],
    };
    this.save(c);

    const msg: EvidenceMsg = { v: 1, kind: 'evidence', tradeId, evidence: 'recovery', attestationHash: packHash, at: Math.floor(Date.now() / 1000) };
    const r = await this.publish(cfg.topics.evidence, encode(msg));
    c.notes.push(`evidence pack hash posted (evidence #${r.sequence})`);
    this.d.log(`[recovery] ${tradeId} evidence pack posted; drafting the letter`);

    // The letter uses the seller's own UTR (kept only in the seller's workflow), never sent to a topic.
    const facts = {
      ...pack,
      sellerUtr: seller?.utr ?? '[UPI reference]',
      replyDeadline: c.replyDeadline,
      evidenceList: [
        "Buyer's bank proof (signed attestation) and its hash on Hedera",
        'Payment proof from both sides showing the same UPI reference, amount and day',
        'Policy decision record on Hedera',
        "Hold record from the seller's bank page",
      ],
    };
    try {
      c.letter = await this.draft(facts);
      c.letterModel = cfg.recoveryModel;
      c.phase = 'letter_ready';
      this.d.log(`[recovery] ${tradeId} letter ready; reply due by ${c.replyDeadline}`);
    } catch (err) {
      c.phase = 'letter_failed';
      c.notes.push(`letter not drafted: ${(err as Error).message}`);
      this.d.log(`[recovery] ${tradeId} letter not drafted: ${(err as Error).message}`);
    }
    this.save(c);
    return c;
  }

  private async draft(facts: unknown): Promise<string> {
    const res = await this.d.llm.responses.create(
      {
        model: this.d.cfg.recoveryModel,
        instructions: RECOVERY_SYSTEM,
        input: `Facts for the letter (JSON):\n${JSON.stringify(facts, null, 1)}`,
        reasoning: { effort: 'medium' },
        max_output_tokens: 8000,
        // The facts include the seller's UPI reference: don't keep them on OpenAI's side.
        store: false,
      },
      { timeout: 180_000 },
    );
    if (res.status !== 'completed') throw new Error(`the letter is ${res.status}`);
    const parts = res.output.flatMap((i) => (i.type === 'message' ? i.content : []));
    if (parts.some((p) => p.type === 'refusal')) throw new Error('the model declined to draft this letter');
    const text = parts.map((p) => (p.type === 'output_text' ? p.text : '')).join('').trim();
    if (!text) throw new Error('empty letter');
    return text;
  }

  /** On each reminder date that has come, asks the seller to re-check the hold (once per date). Run every minute. */
  sweep(today = new Date().toISOString().slice(0, 10)) {
    for (const c of this.d.store.workflows<RecoveryCase>('recovery')) {
      if (!OPEN.includes(c.phase)) continue;
      const sent = c.remindersSent ?? [];
      const due = c.reminders.filter((d) => d <= today && !sent.includes(d));
      if (!due.length) continue;
      c.remindersSent = [...sent, ...due];
      this.note(c, `re-check due (${due.at(-1)}): the seller re-runs the hold check (POST /recovery/${c.tradeId}/recheck); reply due by ${c.replyDeadline}`);
      this.save(c);
    }
  }

  /**
   * Starts a re-check of the hold: the seller signs in to the bank again and `hold_demo` reads the Holds table.
   * Each re-check uses one Reclaim verification. Returns the page the seller opens.
   */
  async recheck(tradeId: string) {
    const c = this.get(tradeId);
    if (!c) throw new Error('no recovery case for this trade');
    if (!OPEN.includes(c.phase)) throw new Error(`case is ${c.phase}`);
    const seller = this.d.store.workflow<SellerTrade>('seller', tradeId);
    if (!seller?.utr) throw new Error("the seller's UTR is not known");
    const amountInr = Number(seller.request.amountPaise) / 100;
    const p = await this.d.evidence.startProof(tradeId, { check: 'hold_demo', amountInr, utr: seller.utr });
    c.rechecks = [...(c.rechecks ?? []), { proofId: p.id, url: p.verificationUrl, startedAt: new Date().toISOString(), status: p.status }];
    this.note(c, 'hold re-check started; waiting for the seller to sign in');
    this.save(c);
    void this.finishRecheck(tradeId, p.id).catch((err) => this.d.log(`[recovery] ${tradeId} re-check failed: ${err.message}`));
    return { verificationUrl: p.verificationUrl, proofId: p.id };
  }

  /** Reads a finished re-check. A lifted hold asks the seller's agent to repay the pools. Exposed for tests. */
  async finishRecheck(tradeId: string, proofId: string) {
    const { evidence } = this.d;
    const p = await evidence.waitProof(proofId, 20 * 60_000);
    const outcome = holdRecheckOutcome(await evidence.attester(), tradeId, p);
    const c = this.get(tradeId)!;
    c.rechecks = (c.rechecks ?? []).map((r) => (r.proofId === proofId ? { ...r, status: p.status, outcome } : r));
    if (outcome === 'held') this.note(c, 'hold still active');
    if (outcome === 'unclear') this.note(c, `re-check inconclusive (${p.status}); nothing repaid`);
    if (outcome !== 'lifted') {
      this.save(c);
      return c;
    }
    c.phase = 'hold_lifted';
    this.note(c, 'hold lifted');
    this.save(c);
    return this.askRepay(tradeId);
  }

  /** The hold is lifted: asks the seller's agent to repay the pools. Called again by hand if a contract step failed. */
  async askRepay(tradeId: string) {
    const c = this.get(tradeId);
    if (!c) throw new Error('no recovery case for this trade');
    if (c.phase !== 'hold_lifted') throw new Error(`case is ${c.phase}, not hold_lifted`);
    this.note(c, 'asking the seller to repay the pools');
    this.save(c);
    const seller = await this.d.onHoldLifted?.(tradeId).catch((err: Error) => {
      this.d.log(`[recovery] ${tradeId} repay request failed: ${err.message}`);
      return undefined;
    });
    const after = this.get(tradeId)!;
    if (seller?.phase === 'repaid') {
      after.phase = 'repaid';
      this.note(after, 'the seller repaid the pools; case closed');
    } else {
      this.note(after, `repayment not done yet (seller trade is ${seller?.phase ?? 'unknown'})`);
    }
    this.save(after);
    return after;
  }

  reviewRecord(tradeId: string) {
    return this.d.store.workflow<ReviewRecord>('review', tradeId);
  }

  private saveStep(tradeId: string, step: ReviewRecord['steps'][number]) {
    const r = this.reviewRecord(tradeId) ?? { tradeId, steps: [] };
    this.d.store.saveWorkflow('review', tradeId, { ...r, steps: [...r.steps, step] });
    this.d.log(`[recovery] ${tradeId} review: ${step.note}`);
  }

  /** The review as the team sees it: the on-chain verdict and the steps taken, with their reasons. */
  async review(tradeId: string) {
    let onChain: Awaited<ReturnType<Chain['reviewOf']>> | { error: string };
    try {
      onChain = await this.d.chain.reviewOf(tradeId);
    } catch (err) {
      onChain = { error: (err as Error).message };
    }
    return { tradeId, onChain, steps: this.reviewRecord(tradeId)?.steps ?? [] };
  }

  /**
   * A team member opens a review of a trade that has no claim, with the evidence for it: the buyer's lock is held until
   * a verdict. A claim opens one by itself. Once per trade, while the lock is still held.
   */
  async openReview(tradeId: string, approvedBy: string, reason: string) {
    const at = new Date().toISOString();
    const evidenceHash = evidenceHashOf({ tradeId, action: 'open', reason, approvedBy, at });
    const tx = await this.d.chain.openReview(tradeId, evidenceHash);
    this.saveStep(tradeId, { action: 'open', approvedBy, reason, evidenceHash, tx, at, note: `review opened (${tx})` });
    return this.review(tradeId);
  }

  /**
   * A team member approves a forfeit (the buyer is shown to be part of the fraud): the recovery agent proposes it, with
   * the evidence pack's hash when there is a claim. The team owner confirms it on BuyerLock before the deadline;
   * otherwise the review ends returned.
   */
  async proposeForfeit(tradeId: string, approvedBy: string, reason: string) {
    const at = new Date().toISOString();
    const evidenceHash = evidenceHashOf({ tradeId, action: 'forfeit', packHash: this.get(tradeId)?.packHash, reason, approvedBy, at });
    const tx = await this.d.chain.proposeForfeit(tradeId, evidenceHash);
    this.saveStep(tradeId, {
      action: 'propose_forfeit',
      approvedBy,
      reason,
      evidenceHash,
      tx,
      at,
      note: `forfeit proposed (${tx}); the team owner confirms it with BuyerLock.confirmForfeit before the deadline`,
    });
    return this.review(tradeId);
  }

  /** Closes reviews past their deadline as returned (not proven means returned). Run every minute. */
  async sweepReviews(nowS = Math.floor(Date.now() / 1000)) {
    const ids = new Set([
      ...this.d.store.workflows<RecoveryCase>('recovery').map((c) => c.tradeId),
      ...this.d.store.workflows<ReviewRecord>('review').map((r) => r.tradeId),
    ]);
    for (const tradeId of ids) {
      try {
        const v = await this.d.chain.reviewOf(tradeId);
        if (v.state !== 'Pending' || nowS <= v.deadline) continue;
        const tx = await this.d.chain.finalizeReview('recovery', tradeId);
        this.saveStep(tradeId, { action: 'finalize', tx, at: new Date().toISOString(), note: `review deadline passed with no confirmed forfeit: returned to the buyer (${tx})` });
      } catch (err) {
        if (!(err instanceof ContractsNotReady)) this.d.log(`[recovery] ${tradeId} review sweep: ${(err as Error).message}`);
      }
    }
  }

  /**
   * A team member approves writing off the loss (money went back to a scam victim): the recovery agent proposes it on
   * PolicyManager, and the team owner confirms it there with confirmWriteOff. Runs once contracts exist.
   */
  async writeOff(tradeId: string, approvedBy: string) {
    const c = this.get(tradeId);
    if (!c) throw new Error('no recovery case for this trade');
    let tx: string | undefined;
    let note: string;
    try {
      tx = await this.d.chain.writeOff(tradeId, c.packHash);
      note = 'write-off proposed on PolicyManager; the team owner confirms it with confirmWriteOff';
      c.phase = 'write_off_proposed';
    } catch (err) {
      note = err instanceof ContractsNotReady ? err.message : `write-off failed: ${(err as Error).message}`;
    }
    c.writeOff = { approvedBy, at: new Date().toISOString(), tx, note };
    c.notes.push(note);
    this.save(c);
    return c;
  }
}
