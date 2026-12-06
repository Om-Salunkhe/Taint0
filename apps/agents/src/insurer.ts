// One insurer agent (Sentinel, Vanguard or Alpha). For each trade request:
//   wake → verify the bank proof itself → its limits → risk group → price each cover level it may offer (80%, 100%,
//   150% of the trade) → the model chooses which levels to offer and the fee for each, with tools → code checks every
//   offer → sign one EIP-712 quote over the menu → post it with a reason and the hash of every step.
// A fraud check (its own or one it bought) that confirms the rented-mule pattern or a flagged buyer is a refusal,
// whatever the model answers.
// It also learns: a decision that picks it opens a policy at the chosen level; a posted hold whose claim it has checked
// was paid on-chain is a paid claim (raising the group's PD, and, when the bank held more than the trade, the
// excess-hold chance); a policy that ends quietly closes, and the first insurer named in the decision calls
// PolicyManager.close for it.

import type OpenAI from 'openai';
import type { Client } from '@hiero-ledger/sdk';
import type { Wallet } from 'ethers';
import type { Meta } from './bus.js';
import { ContractsNotReady, type Chain } from './chain.js';
import type { Config, GroupKey, InsurerKey } from './config.js';
import type { EnsDirectory } from './ens.js';
import {
  attestationHash,
  riskHash,
  verifyHold,
  verifyPass,
  verifyPayment,
  verifyRisk,
  type EvidenceClient,
} from './evidence.js';
import { fraudScore, type FraudCheckBuyer, type FraudResult } from './fraud.js';
import { submitMessage, type Mirror } from './hedera.js';
import { evmWallet } from './keys.js';
import { encode, shortReason, type DecisionMsg, type EvidenceMsg, type QuoteMsg, type RequestMsg, type Signals } from './messages.js';
import { askModel, type ToolSpec } from './model.js';
import type { Pools, PoolView } from './pools.js';
import {
  band,
  capacityShareBps,
  checkFee,
  classify,
  coverMicro,
  excessLoss,
  inrToMicro,
  learnedPd,
  payoutMicro,
  pdStart,
  startingRateBps,
} from './pricing.js';
import { buyerStanding } from './review.js';
import { insurerSystemPrompt } from './prompts.js';
import { quoteDomain, signQuote, type OfferStatement } from './quote.js';
import type { Store } from './store.js';
import { Trace } from './trace.js';

export interface InsurerDeps {
  cfg: Config;
  key: InsurerKey;
  store: Store;
  evidence: EvidenceClient;
  pools: Pools;
  hedera: Client;
  llm: OpenAI;
  /** Contract reads and calls: checking a posted claim was paid, reading a policy's state, closing ended policies. */
  chain: Pick<Chain, 'claimSucceeded' | 'close' | 'getPolicy' | 'claimGrace' | 'marginOwed' | 'withdrawMargin' | 'reviewOf'>;
  /** Resolves the seller's account to the EVM address the quote names. */
  mirror: Pick<Mirror, 'evmAddress'>;
  /** Alpha only: buys Vanguard's fraud check over x402. */
  fraudBuyer?: FraudCheckBuyer;
  log: (line: string) => void;
  /** Posts to a topic; defaults to a real Hedera submit with this agent's client. Replaced only in tests. */
  publish?: (topicId: string, json: string) => Promise<{ sequence: number; transactionId: string }>;
  /** ENS: the insurer keeps its own `taintzero.status` record current with its delegated key. */
  ens?: Pick<EnsDirectory, 'writeStatus'>;
}

/** At most one status write per insurer per this many ms (each is a Sepolia transaction). */
const STATUS_EVERY_MS = 60_000;

/** One cover level as priced for this trade. */
interface Level {
  coverPct: number;
  coverMicro: bigint;
  coverInr: number;
  capacityBps: number;
  startBps: number;
  lo: number;
  hi: number;
  /** Why this level can't be offered, if it can't. */
  closed?: string;
}

const nowS = () => Math.floor(Date.now() / 1000);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Fraud-check results that end the quote in code: the rented-mule pattern, or a buyer already flagged. */
export const CONFIRMED_FRAUD: FraudResult['pattern'][] = ['burst_after_quiet', 'flagged'];

/** What this trade's tools found, for the checks code runs after the model. */
interface QuoteContext {
  fraudConfirmed?: FraudResult;
}

export class Insurer {
  readonly persona;
  readonly accountId: string;
  readonly wallet: Wallet;
  private readonly system: string;
  private readonly working = new Set<string>();
  private statusAt = 0;
  private statusBusy = false;

  constructor(private readonly d: InsurerDeps) {
    this.persona = d.cfg.insurers[d.key];
    this.accountId = d.cfg.accounts[d.key].id;
    this.wallet = evmWallet(d.cfg.accounts[d.key].key);
    this.system = insurerSystemPrompt(d.key, d.cfg);
  }

  get key() {
    return this.d.key;
  }

  /** Handles a request from the topic. `approved` re-runs a quote after a team member approved it. */
  async onRequest(req: RequestMsg, meta: Pick<Meta, 'consensusAt' | 'seq'>, opts: { approved?: boolean } = {}) {
    const { cfg, store, key } = this.d;
    const windowEnd = meta.consensusAt.getTime() + (cfg.quoteWindowSeconds - cfg.submitMarginSeconds) * 1000;
    // An approval re-quote gets its own fresh window.
    const deadline = opts.approved ? Date.now() + (cfg.quoteWindowSeconds - cfg.submitMarginSeconds) * 1000 : windowEnd;
    if (Date.now() >= deadline) return; // Too late to reach the seller in time (e.g. replayed on restart).
    if (!opts.approved && store.quote(key, req.tradeId)) return; // Already answered.
    if (this.working.has(req.tradeId)) return;
    this.working.add(req.tradeId);
    try {
      await this.quote(req, meta, deadline, !!opts.approved);
    } finally {
      this.working.delete(req.tradeId);
    }
  }

  /** The excess-hold chance this agent has learned from its own claims (how often a hold went beyond the trade). */
  excessChance() {
    const { store, key, cfg } = this.d;
    const r = store.excessRecord(key);
    return { start: cfg.pricing.excessHoldChance, now: learnedPd(cfg.pricing.excessHoldChance, r.claims, r.beyondTrade, cfg.pricing.priorWeight), ...r };
  }

  private async quote(req: RequestMsg, meta: Pick<Meta, 'seq'>, deadline: number, approvedRun: boolean) {
    const { cfg, store, key, evidence } = this.d;
    const p = this.persona;
    const trace = new Trace(key, req.tradeId, this.d.log);
    trace.add('wake', { request: meta.seq, amountPaise: req.amountPaise, coverSeconds: req.coverSeconds, approved: approvedRun });
    let group: GroupKey = 'B';
    let buyerId: string | undefined;
    const refuse = (reason: string) => this.post(req, trace, { decision: 'refuse', group, reason, offers: [] }, buyerId);

    // 1. The bank proof, checked here rather than taken from the request.
    let info, ev;
    try {
      info = await evidence.attester();
      ev = await evidence.trade(req.tradeId);
    } catch (err) {
      trace.add('evidence unavailable', (err as Error).message);
      return refuse('Evidence service unreachable; no quote');
    }
    const pass = verifyPass(info, req.tradeId, ev?.pass?.attestation);
    if (!pass.ok) return refuse(`Bank proof rejected: ${pass.reason}`);
    if (attestationHash(info, pass.value) !== req.passHash) return refuse("Bank proof doesn't match the request");
    const risk = verifyRisk(info, req.tradeId, pass.value, ev?.pass?.riskFeatures);
    if (!risk.ok) return refuse(`Risk numbers rejected: ${risk.reason}`);
    if (req.riskHash && (!risk.value || riskHash(info, risk.value) !== req.riskHash)) return refuse("Risk numbers don't match the request");
    const st = pass.value.statement;
    buyerId = st.buyerId;
    // The quote names the seller's wallet, so nobody else can use it.
    let sellerEvm: string;
    try {
      sellerEvm = await this.d.mirror.evmAddress(req.seller);
    } catch (err) {
      trace.add('seller unknown', (err as Error).message);
      return refuse('Seller account not found; no quote');
    }
    const signals: Signals = {
      salary: st.salary,
      ageVerified: st.ageVerified,
      risk: risk.value && {
        balanceMultiple: risk.value.statement.balanceMultiple,
        burstSharePct: risk.value.statement.burstSharePct,
        quietDays: risk.value.statement.quietDays,
      },
    };
    trace.add('proof checked', signals);

    // 2. Risk group and limits (code, before any model call).
    group = classify(signals, cfg.pricing);
    const label = cfg.pricing.groups[group].label;
    if (!p.groups.includes(group)) return refuse(`${p.name} doesn't cover group ${group} (${label})`);
    const paused = store.pausedUntil(key);
    if (paused) return refuse(`Paused until ${new Date(paused.until).toISOString().slice(11, 16)} UTC: ${paused.reason}`);
    // Earlier trades: a confirmed fraud or an open review refuses; a cleared claim is priced higher below.
    const standing = await buyerStanding(store, this.d.chain, st.buyerId);
    if (!standing.ok) return refuse(standing.reason);
    if (store.isFlagged(key, st.buyerId)) return refuse('Buyer is on our fraud list');

    let pool: PoolView;
    try {
      pool = await this.d.pools.view(key);
    } catch (err) {
      trace.add('pool unavailable', (err as Error).message);
      return refuse('Pool state unavailable; no quote');
    }
    trace.add('pool', { source: pool.source, balanceMicro: pool.balanceMicro, reservedMicro: pool.reservedMicro, utilization: pool.utilization });

    // 3. Price every cover level this agent may offer this buyer, from the formula and its own record.
    const amountPaise = BigInt(req.amountPaise);
    const amountMicro = BigInt(req.amountMicroUsdc);
    const amountInr = Number(amountPaise) / 100;
    const record = store.groupRecord(key, group);
    const start = pdStart(group, p, cfg.pricing);
    let pd = learnedPd(start, record.policies, record.claims, cfg.pricing.priorWeight);
    if (signals.ageVerified) pd *= cfg.pricing.ageVerifiedPdFactor;
    if (standing.cleared > 0) {
      pd *= cfg.pricing.clearedClaimPdFactor;
      trace.add('earlier claim cleared', { cleared: standing.cleared, pdFactor: cfg.pricing.clearedClaimPdFactor });
    }
    // The lock exists only with the BuyerLock contract; it is set by risk group, never by the model.
    const lockBps = cfg.contracts.buyerLock ? cfg.pricing.lockBpsByGroup[group] : 0;
    const excess = this.excessChance();
    const exLoss = excessLoss(excess.now, cfg.pricing);
    const approval = store.approvalFor(key, req.tradeId);
    const approved = approval?.status === 'approved';
    const perTradeLimitMicro = inrToMicro(p.perTradeLimitInr, amountMicro, amountPaise);

    const levels: Level[] = (p.tiersByGroup[group] ?? []).map((coverPct) => {
      const cover = coverMicro(amountMicro, coverPct);
      const capacityBps = capacityShareBps({
        amountMicro: cover,
        perTradeLimitMicro,
        balanceMicro: pool.balanceMicro,
        reservedMicro: pool.reservedMicro,
        stopLinePct: p.stopLinePct,
      });
      const startBps = startingRateBps({ pd, lgd: cfg.pricing.lgd, rCap: p.rCap, utilization: pool.utilization, marginBps: p.marginBps, coverPct, excessLoss: exLoss, coverSeconds: req.coverSeconds, durationBaseDays: cfg.pricing.durationBaseDays, lockBps });
      const { lo, hi } = band(startBps, p.bandPct);
      const coverInr = (amountInr * coverPct) / 100;
      const closed =
        capacityBps <= 0
          ? pool.balanceMicro <= 0n
            ? 'pool is empty'
            : `pool at its ${p.stopLinePct}% stop line`
          : lo > cfg.pricing.feeCapBps
            ? `priced out: ${(startBps / 100).toFixed(2)}% start is above the cap`
            : coverInr > p.approvalAboveInr && !approved
              ? `needs team approval: cover ₹${coverInr} is above ₹${p.approvalAboveInr}`
              : undefined;
      return { coverPct, coverMicro: cover, coverInr, capacityBps, startBps, lo, hi, ...(closed ? { closed } : {}) };
    });
    trace.add('priced', {
      group,
      pdStart: start,
      pd,
      record,
      excessHoldChance: excess.now,
      levels: levels.map((l) => ({ coverPct: l.coverPct, startBps: l.startBps, band: [r2(l.lo), r2(l.hi)], capacityBps: l.capacityBps, closed: l.closed })),
    });
    if (levels.some((l) => l.closed?.startsWith('needs team approval')) && !approval) {
      store.addApproval({
        id: `${key}-${req.tradeId}`,
        agent: key,
        tradeId: req.tradeId,
        amountInr,
        reason: `Cover above ${p.name}'s approval size ₹${p.approvalAboveInr} on a ₹${amountInr} trade`,
      });
    }
    if (approvedRun && approved) trace.add('approved by a team member', { approval: approval!.id });
    const open = levels.filter((l) => !l.closed);
    if (!open.length) {
      const why = levels.find((l) => l.closed?.startsWith('needs team approval'))?.closed ?? levels[0]?.closed ?? 'no cover level to offer';
      return refuse(why.charAt(0).toUpperCase() + why.slice(1));
    }

    // 4. The model chooses which levels to offer and the fee for each, with this agent's tools.
    const user = JSON.stringify({
      trade: {
        tradeId: req.tradeId,
        amountInr,
        amountUsdc: Number(amountMicro) / 1e6,
        coverHours: r2(req.coverSeconds / 3600),
      },
      signals: {
        salaryShown: signals.salary,
        accountAgeProven: signals.ageVerified,
        ...(signals.risk
          ? {
              lowestBalanceTimesTrade: signals.risk.balanceMultiple,
              recentNonSalaryInflowPctOfBalance: signals.risk.burstSharePct,
              quietDaysOf14: signals.risk.quietDays,
            }
          : { riskNumbers: 'not signed (statement rows did not cover 14 days)' }),
      },
      riskGroup: `${group} (${label})`,
      pricing: {
        claimChance: Math.round(pd * 10000) / 10000,
        shareNotRecovered: cfg.pricing.lgd,
        chanceHoldGoesBeyondTrade: Math.round(excess.now * 1000) / 1000,
        shareOfThatExtraNeverRecovered: cfg.pricing.excessUnrecoveredShare,
        poolUsePct: Math.round(pool.utilization * 1000) / 10,
        feeCapBps: cfg.pricing.feeCapBps,
      },
      coverLevels: open.map((l) => ({
        coverPct: l.coverPct,
        coverInr: l.coverInr,
        startRateBps: r2(l.startBps),
        bandBps: [r2(l.lo), r2(l.hi)],
        maxSharePctYourPoolAllows: Math.floor(l.capacityBps / 100),
      })),
      ...(levels.some((l) => l.closed) ? { notOffered: levels.filter((l) => l.closed).map((l) => ({ coverPct: l.coverPct, why: l.closed })) } : {}),
    });
    const ctx: QuoteContext = {};
    const answer = await askModel({
      client: this.d.llm,
      model: cfg.insurerModel,
      system: this.system,
      tools: this.tools(req, signals, pool, open, buyerId, trace, ctx),
      user,
      deadline,
      maxRounds: cfg.maxToolRounds,
      trace,
      coverTiers: cfg.pricing.coverTiers,
    });
    if (!answer.ok) return refuse(`No quote: ${answer.reason}`);
    trace.add('model answer', answer.answer);
    if (answer.answer.decision === 'refuse') return refuse(answer.answer.reason);
    // A confirmed fraud pattern refuses in code, whatever the model chose.
    if (ctx.fraudConfirmed) {
      trace.add('refused by code: fraud check confirmed', ctx.fraudConfirmed);
      return refuse(`Fraud check confirms ${ctx.fraudConfirmed.pattern === 'flagged' ? 'a flagged buyer' : 'the rented-mule pattern'}`);
    }

    // 5. Code checks every offer: a level open for this buyer, fee in its band and under the cap, share within limits.
    const offers: OfferStatement[] = [];
    const dropped: string[] = [];
    for (const o of answer.answer.offers) {
      const level = open.find((l) => l.coverPct === o.coverPct);
      if (!level) {
        dropped.push(`${o.coverPct}%: not open for this buyer`);
        continue;
      }
      if (offers.some((x) => x.coverPct === o.coverPct)) continue;
      const fee = checkFee(o.feeBps, level.startBps, p.bandPct, cfg.pricing);
      if (!fee.ok) {
        dropped.push(`${o.coverPct}%: ${fee.reason}`);
        continue;
      }
      if (fee.clamped) trace.add('fee clamped into band', { coverPct: o.coverPct, asked: o.feeBps, now: fee.feeBps });
      const shareBps = Math.min(level.capacityBps, Math.max(1, o.maxSharePct * 100));
      if (shareBps !== o.maxSharePct * 100) trace.add('share cut to pool limits', { coverPct: o.coverPct, asked: o.maxSharePct * 100, now: shareBps });
      // The lock follows the buyer's risk group and is set by code, never by the model.
      offers.push({ coverPct: o.coverPct, feeBps: fee.feeBps, shareBps, startRateBps: Math.round(level.startBps), lockBps });
    }
    if (dropped.length) trace.add('offers dropped by code', dropped);
    if (!offers.length) return refuse(dropped[0] ?? 'No offer survived the checks');
    offers.sort((a, b) => a.coverPct - b.coverPct);

    // 6. Sign the menu once and post it.
    const expiresAt = nowS() + cfg.quoteValiditySeconds;
    const statement = {
      tradeId: req.tradeId,
      insurer: this.wallet.address,
      seller: sellerEvm,
      tradeMicroUsdc: amountMicro.toString(),
      tradePaise: req.amountPaise,
      expiresAt,
      offers,
    };
    const signature = await signQuote(this.wallet, quoteDomain(cfg.chainId, cfg.contracts.policyManager), statement);
    trace.add('signed quote', { offers, expiresAt });
    return this.post(
      req,
      trace,
      { decision: 'quote', group, reason: answer.answer.reason, offers, tradeMicroUsdc: statement.tradeMicroUsdc, expiresAt, signature },
      buyerId,
    );
  }

  /** The tools the model may call for this trade. Read-only, except Alpha's paid fraud check. */
  private tools(req: RequestMsg, signals: Signals, pool: PoolView, open: Level[], buyerId: string, trace: Trace, ctx: QuoteContext): ToolSpec[] {
    const { store, key, cfg } = this.d;
    const tools: ToolSpec[] = [
      {
        name: 'get_buyer_history',
        description: "This buyer's past trades with you, by private buyer ID: quotes, refusals, policies, claims, and whether you flagged them.",
        run: () => store.buyerHistory(key, buyerId),
      },
      {
        name: 'get_pool_state',
        description:
          'Your pool now: USDC balance, cover already promised, pool use, your stop line, and the largest share of each open cover level you can take.',
        run: () => ({
          source: pool.source,
          balanceUsdc: Number(pool.balanceMicro) / 1e6,
          promisedUsdc: Number(pool.reservedMicro) / 1e6,
          poolUsePct: Math.round(pool.utilization * 1000) / 10,
          stopLinePct: this.persona.stopLinePct,
          maxSharePctByCoverLevel: Object.fromEntries(open.map((l) => [`${l.coverPct}%`, Math.floor(l.capacityBps / 100)])),
        }),
      },
      {
        name: 'get_scorecard',
        description:
          'Your own record: per risk group the starting and learned claim chance, policies finished and claims paid; how often holds went beyond the trade; policies per cover level; fees earned.',
        run: () => this.scorecard(),
      },
    ];
    if (this.persona.fraudCheck === 'sell') {
      tools.push({
        name: 'run_fraud_check',
        description: 'Your own fraud check on this buyer: scores the burst-after-quiet (rented mule) pattern from the signed numbers and your flagged list.',
        run: () => {
          const r = fraudScore(signals, store.isFlagged(key, buyerId), cfg.pricing);
          if (r.pattern === 'burst_after_quiet') store.flag(key, buyerId, `burst after quiet (score ${r.score}) on ${req.tradeId}`);
          if (CONFIRMED_FRAUD.includes(r.pattern)) ctx.fraudConfirmed = r;
          return r;
        },
      });
    }
    if (this.persona.fraudCheck === 'buy') {
      const buyer = this.d.fraudBuyer;
      if (buyer) {
        tools.push({
          name: 'buy_fraud_check',
          description: "Buy Vanguard's fraud check on this buyer for a small USDC payment over x402, from your own margin.",
          run: async () => {
            // The teammate's cost rule, enforced in code: never pay when a salary credit is shown.
            if (signals.salary) return { bought: false, why: 'Salary is shown; the check would only cost margin.' };
            const r = await buyer.buy(req.tradeId);
            trace.add('x402 payment', { to: cfg.accounts.vanguard.id, priceMicroUsdc: r.priceMicro, transaction: r.transaction });
            if (CONFIRMED_FRAUD.includes(r.result.pattern)) ctx.fraudConfirmed = r.result;
            return { bought: true, ...r.result, paidUsdc: Number(r.priceMicro) / 1e6, transaction: r.transaction };
          },
        });
      }
      tools.push({
        name: 'read_rival_quotes',
        description: 'Menus other insurers have already posted for this trade: per cover level the fee and largest share, and their reason.',
        run: () =>
          store
            .messages('quotes', req.tradeId)
            .map((m) => m.body as QuoteMsg)
            .filter((q) => q.insurer !== this.accountId)
            .map((q) => ({
              insurer: q.ens,
              decision: q.decision,
              offers: q.offers.map((o) => ({ coverPct: o.coverPct, feeBps: o.feeBps, sharePct: o.shareBps / 100 })),
              reason: q.reason,
            })),
      });
    }
    return tools;
  }

  /** Learning record, as the dashboard and get_scorecard show it. */
  scorecard() {
    const { store, key, cfg } = this.d;
    const policies = store.policiesOf(key);
    const groups = Object.fromEntries(
      (['A', 'B', 'C', 'D'] as const).map((g) => {
        const r = store.groupRecord(key, g);
        const start = pdStart(g, this.persona, cfg.pricing);
        return [g, { label: cfg.pricing.groups[g].label, pdStart: start, pdNow: learnedPd(start, r.policies, r.claims, cfg.pricing.priorWeight), ...r }];
      }),
    );
    const byCoverLevel = Object.fromEntries(
      cfg.pricing.coverTiers.map((t) => {
        const ps = policies.filter((x) => x.coverPct === t);
        return [`${t}%`, { policies: ps.length, claims: ps.filter((x) => x.status === 'claimed').length }];
      }),
    );
    // Premium = trade × fee × share; payout = min(held, cover) × share.
    const feesMicro = policies.reduce((s, x) => s + (BigInt(x.tradeMicro) * BigInt(x.feeBps) * BigInt(x.shareBps)) / 100_000_000n, 0n);
    const claimsMicro = policies
      .filter((x) => x.status === 'claimed')
      .reduce((s, x) => {
        const paid = x.heldPaise ? payoutMicro(BigInt(x.heldPaise), BigInt(x.tradePaise), BigInt(x.tradeMicro), x.coverPct) : BigInt(x.coverMicro);
        return s + (paid * BigInt(x.shareBps)) / 10_000n;
      }, 0n);
    return {
      groups,
      excessHold: this.excessChance(),
      byCoverLevel,
      policies: { active: policies.filter((x) => x.status === 'active').length, total: policies.length },
      feesEarnedUsdc: Number(feesMicro) / 1e6,
      claimsPaidUsdc: Number(claimsMicro) / 1e6,
      lossRatio: feesMicro > 0n ? Number((claimsMicro * 1000n) / feesMicro) / 1000 : 0,
    };
  }

  private async post(req: RequestMsg, trace: Trace, q: Omit<QuoteMsg, 'v' | 'kind' | 'tradeId' | 'insurer' | 'ens' | 'traceHash'>, buyerId?: string) {
    const { cfg, store, key } = this.d;
    const reason = shortReason(q.reason);
    trace.add(q.decision === 'quote' ? 'post quote' : 'post refusal', { reason });
    const steps = trace.json();
    const traceHash = trace.hash();
    const msg: QuoteMsg = { v: 1, kind: 'quote', tradeId: req.tradeId, insurer: this.accountId, ens: this.persona.ens, traceHash, ...q, reason };
    store.saveTrace(key, req.tradeId, steps, traceHash);
    store.saveQuote({
      agent: key,
      tradeId: req.tradeId,
      buyerId,
      group: q.group,
      decision: q.decision,
      offers: q.offers,
      tradeMicro: req.amountMicroUsdc,
      tradePaise: req.amountPaise,
      reason,
      traceHash,
      createdAt: new Date().toISOString(),
    });
    try {
      const publish = this.d.publish ?? ((t: string, j: string) => submitMessage(this.d.hedera, t, j));
      const r = await publish(cfg.topics.quotes, encode(msg));
      this.d.log(`[${key}] ${req.tradeId} posted ${q.decision} (quotes #${r.sequence}, ${r.transactionId})`);
    } catch (err) {
      this.d.log(`[${key}] ${req.tradeId} could not post its ${q.decision}: ${(err as Error).message}`);
    }
    void this.publishStatus();
  }

  /**
   * Writes this insurer's live state to its own ENS name (`taintzero.status`), with its own key: open or paused,
   * and how full its pool is. Throttled, and never in the way of a quote.
   */
  async publishStatus(force = false) {
    const { ens, store, key, pools } = this.d;
    if (!ens || this.statusBusy || (!force && Date.now() - this.statusAt < STATUS_EVERY_MS)) return;
    this.statusBusy = true;
    try {
      const paused = store.pausedUntil(key);
      const pool = await pools.view(key).catch(() => undefined);
      const status = {
        state: paused ? 'paused' : 'open',
        ...(paused && { pausedUntil: new Date(paused.until).toISOString() }),
        ...(pool && { poolUsePct: Math.round(pool.utilization * 1000) / 10, stopLinePct: this.persona.stopLinePct }),
      };
      const hash = await ens.writeStatus(this.persona.ens, this.d.cfg.accounts[key].key, status);
      this.statusAt = Date.now();
      this.d.log(`[${key}] ENS status ${status.state} written to ${this.persona.ens} (${hash})`);
    } catch (err) {
      this.d.log(`[${key}] ENS status not written: ${(err as Error).message.slice(0, 120)}`);
    } finally {
      this.statusBusy = false;
    }
  }

  /** A decision naming this insurer opens its policy share at the chosen cover level. */
  onDecision(dec: DecisionMsg, meta: Pick<Meta, 'consensusAt'>) {
    const { store, key } = this.d;
    if (dec.outcome !== 'insured' || !dec.coverPct) return;
    const mine = dec.chosen.find((c) => c.insurer === this.accountId);
    const q = store.quote(key, dec.tradeId);
    if (!mine || !q || q.decision !== 'quote' || !q.tradeMicro || !q.tradePaise) return;
    const offer = q.offers.find((o) => o.coverPct === dec.coverPct);
    if (!offer || mine.feeBps !== offer.feeBps || mine.shareBps > offer.shareBps) {
      return this.d.log(`[${key}] ${dec.tradeId} decision doesn't match its ${dec.coverPct}% offer; no policy recorded`);
    }
    const startAt = Math.floor(meta.consensusAt.getTime() / 1000);
    store.savePolicy({
      agent: key,
      tradeId: dec.tradeId,
      buyerId: q.buyerId,
      group: q.group,
      coverPct: dec.coverPct,
      tradeMicro: q.tradeMicro,
      tradePaise: q.tradePaise,
      coverMicro: coverMicro(BigInt(q.tradeMicro), dec.coverPct).toString(),
      shareBps: mine.shareBps,
      feeBps: mine.feeBps,
      startAt,
      endAt: dec.endsAt ?? startAt,
      status: 'active',
    });
    this.d.log(`[${key}] ${dec.tradeId} policy opened: ${dec.coverPct}% cover, ${mine.shareBps / 100}% share at ${(mine.feeBps / 100).toFixed(2)}%`);
  }

  /**
   * A posted hold whose claim was paid, inside this insurer's policy period, is a paid claim: learn from it. The claim
   * transaction is checked on-chain and the hold against the evidence service's signature, not trusted.
   */
  async onEvidence(e: EvidenceMsg) {
    const { store, key, evidence, chain } = this.d;
    if (e.evidence !== 'hold') return;
    const policy = store.policy(key, e.tradeId);
    if (!policy || policy.status !== 'active') return;
    if (!e.claimTx) return this.d.log(`[${key}] ${e.tradeId} hold posted without a paid claim; ignored`);
    let paid: boolean;
    try {
      paid = await chain.claimSucceeded(e.claimTx, e.tradeId);
    } catch (err) {
      return this.d.log(`[${key}] ${e.tradeId} hold evidence ignored: ${(err as Error).message}`);
    }
    if (!paid) return this.d.log(`[${key}] ${e.tradeId} hold evidence ignored: ${e.claimTx} is not a paid claim for this trade`);
    const info = await evidence.attester();
    const ev = await evidence.trade(e.tradeId);
    const payment = verifyPayment(info, e.tradeId, ev?.payment?.attestation);
    if (!payment.ok) return this.d.log(`[${key}] ${e.tradeId} hold evidence ignored: ${payment.reason}`);
    const hold = verifyHold(info, e.tradeId, ev?.hold?.hold, payment.value.statement.utrHash);
    if (!hold.ok) return this.d.log(`[${key}] ${e.tradeId} hold evidence ignored: ${hold.reason}`);
    // The hold date against the cover period was checked by PolicyManager.claim, which succeeded (above).
    const heldPaise = String(hold.value.statement.amountPaise);
    store.savePolicy({ ...policy, status: 'claimed', closedAt: nowS(), heldPaise });
    const beyond = BigInt(heldPaise) > BigInt(policy.tradePaise);
    this.d.log(
      `[${key}] ${e.tradeId} claim recorded in group ${policy.group} at ${policy.coverPct}% cover; hold ${beyond ? 'went beyond' : 'within'} the trade amount`,
    );
    if (this.persona.pauseAfterPayoutMinutes > 0) {
      store.pause(key, Date.now() + this.persona.pauseAfterPayoutMinutes * 60_000, `paid a claim on ${e.tradeId}`);
      void this.publishStatus(true);
    }
    // No permanent flag here: the buyer's review on BuyerLock decides (see review.ts).
  }

  /**
   * Settles this insurer's open policy records against PolicyManager. A policy that never started (refunded, expired,
   * cancelled) is dropped from learning. One that ran its cover period and the claim grace with no claim closes, and
   * the first insurer named in the decision calls PolicyManager.close, which frees every insurer's share. Without
   * contracts, a record closes when the decision's period ends.
   */
  /** Withdraws any margins PolicyManager has credited to this insurer. */
  private async withdrawMargins() {
    const { key, chain } = this.d;
    try {
      const owed = await chain.marginOwed(key);
      if (owed === 0n) return;
      const tx = await chain.withdrawMargin(key);
      this.d.log(`[${key}] withdrew ${Number(owed) / 1e6} USDC of margins (${tx})`);
    } catch (err) {
      if (!(err instanceof ContractsNotReady)) this.d.log(`[${key}] margin withdrawal failed: ${(err as Error).message}`);
    }
  }

  async sweep() {
    await this.withdrawMargins();
    const { store, key, chain } = this.d;
    const now = nowS();
    let grace: number | undefined;
    for (const p of store.policiesOf(key)) {
      if (p.status !== 'active') continue;
      let view;
      try {
        view = await chain.getPolicy(p.tradeId);
      } catch (err) {
        if (!(err instanceof ContractsNotReady)) {
          this.d.log(`[${key}] ${p.tradeId} can't read the policy: ${(err as Error).message}`);
          continue;
        }
        if (p.endAt <= now) {
          store.savePolicy({ ...p, status: 'closed', closedAt: now });
          this.d.log(`[${key}] ${p.tradeId} policy closed with no claim (no contracts: by the decision's period)`);
        }
        continue;
      }
      if (view.status === 'Cancelled') {
        store.savePolicy({ ...p, status: 'cancelled', closedAt: now });
        this.d.log(`[${key}] ${p.tradeId} policy never started; not counted`);
        continue;
      }
      if (view.status === 'Closed') {
        store.savePolicy({ ...p, status: 'closed', closedAt: now });
        this.d.log(`[${key}] ${p.tradeId} policy closed with no claim`);
        continue;
      }
      grace ??= await chain.claimGrace();
      if (view.status !== 'Active' || now <= view.endsAt + grace) continue;
      store.savePolicy({ ...p, status: 'closed', closedAt: now });
      this.d.log(`[${key}] ${p.tradeId} policy closed with no claim`);
      // The insured decision, not an earlier decline.
      const dec = store.messages('decisions', p.tradeId).map((m) => m.body as DecisionMsg).filter((d) => d.outcome === 'insured').at(-1);
      if (dec?.chosen[0]?.insurer !== this.accountId) continue;
      try {
        const tx = await chain.close(key, p.tradeId);
        this.d.log(`[${key}] ${p.tradeId} PolicyManager.close (${tx})`);
      } catch (err) {
        this.d.log(`[${key}] ${p.tradeId} close failed: ${(err as Error).message}`);
      }
    }
  }
}
