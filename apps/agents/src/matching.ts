// The matching agent. Fixed rules, no model, and it never moves money. Buyers list what they want to buy after the same
// signed bank proof a trade uses; sellers get the best listings with their risk group and an indicative fee. The fee
// shown is the formula's starting rate: the insurers still quote the real trade, which needs its own bank proof.

import { randomBytes } from 'node:crypto';
import { INSURERS, type Config, type GroupKey, type InsurerKey } from './config.js';
import { verifyPass, verifyRisk, type EvidenceClient } from './evidence.js';
import type { Pools } from './pools.js';
import { classify, excessLoss, pdStart, startingRateBps } from './pricing.js';
import type { Store } from './store.js';

export interface Listing {
  listingId: string;
  /** The most the buyer wants to spend; the bank proof shows the balance covered it. */
  amountInr: number;
  /** The buyer's price: paise paid per 1 USDC. */
  pricePaisePerUsdc: number;
  status: 'proving' | 'listed' | 'rejected';
  proof: { id: string; url: string };
  group?: GroupKey;
  ageVerified?: boolean;
  /** Private: only used to keep out buyers an insurer has flagged or paid a claim on. */
  buyerId?: string;
  expiresAt?: number;
  reason?: string;
}

export interface IndicativeFee {
  insurer: InsurerKey;
  feeBps: number;
}

export interface Match {
  listingId: string;
  pricePaisePerUsdc: number;
  group: GroupKey;
  coverPct: number;
  fee: IndicativeFee;
  /** Price per USDC after the fee and the expected loss on any uncovered part: what the ranking compares. */
  netPaisePerUsdc: number;
}

/**
 * Ranks listings for a sale. A listing is left out when it is too small, expired, or no insurer would cover its group
 * at `coverPct` within the seller's highest fee. Pure.
 */
export function rankMatches(
  listings: Listing[],
  sale: { amountUsdc: number; coverPct: number; nowS: number; maxFeeBps: number },
  price: (listing: Listing) => IndicativeFee | undefined,
  expectedUncovered: (listing: Listing, coverPct: number) => number,
  limit = 3,
): Match[] {
  return listings
    .flatMap((l) => {
      if (l.status !== 'listed' || !l.group || (l.expiresAt ?? 0) <= sale.nowS) return [];
      if (Math.round(sale.amountUsdc * l.pricePaisePerUsdc) > l.amountInr * 100) return [];
      const fee = price(l);
      if (!fee || fee.feeBps > sale.maxFeeBps) return [];
      const net = l.pricePaisePerUsdc * (1 - fee.feeBps / 10_000 - expectedUncovered(l, sale.coverPct));
      return [{ listingId: l.listingId, pricePaisePerUsdc: l.pricePaisePerUsdc, group: l.group, coverPct: sale.coverPct, fee, netPaisePerUsdc: Math.round(net * 100) / 100 }];
    })
    .sort((a, b) => b.netPaisePerUsdc - a.netPaisePerUsdc || a.group.localeCompare(b.group))
    .slice(0, limit);
}

/** How long a listing's risk group is trusted before the buyer has to prove again. */
const LISTING_SECONDS = 24 * 3600;

export class Matcher {
  constructor(private readonly d: { cfg: Config; store: Store; evidence: EvidenceClient; pools: Pools; log: (line: string) => void }) {}

  get(listingId: string) {
    return this.d.store.workflow<Listing>('listing', listingId);
  }

  private save(l: Listing) {
    this.d.store.saveWorkflow('listing', l.listingId, l);
  }

  /** Starts a buyer's listing: one bank proof (it uses a verification), then it is listed if the proof passes. */
  async register(input: { amountInr: number; pricePaisePerUsdc: number }) {
    const listingId = `reg-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    const p = await this.d.evidence.startProof(listingId, { check: 'pass_sbi', amountInr: input.amountInr });
    this.save({ listingId, ...input, status: 'proving', proof: { id: p.id, url: p.verificationUrl } });
    void this.finish(listingId).catch((err) => this.d.log(`[matcher] ${listingId} failed: ${(err as Error).message}`));
    return { listingId, verificationUrl: p.verificationUrl };
  }

  /** Waits for the proof, checks it and lists the buyer. Exposed for tests. */
  async finish(listingId: string) {
    const { cfg, store, evidence } = this.d;
    const l = this.get(listingId)!;
    const reject = (reason: string) => {
      this.save({ ...l, status: 'rejected', reason });
      this.d.log(`[matcher] ${listingId} not listed: ${reason}`);
    };
    const p = await evidence.waitProof(l.proof.id, 20 * 60_000);
    if (p.status !== 'success' || !p.pass) return reject(`bank proof ${p.status}`);
    const info = await evidence.attester();
    const ev = await evidence.trade(listingId);
    const pass = verifyPass(info, listingId, ev?.pass?.attestation);
    if (!pass.ok) return reject(pass.reason);
    const risk = verifyRisk(info, listingId, pass.value, ev?.pass?.riskFeatures);
    if (!risk.ok) return reject(risk.reason);
    const st = pass.value.statement;
    if (store.anyClaimAgainst(st.buyerId) || INSURERS.some((k) => store.isFlagged(k, st.buyerId))) return reject('an insurer has a claim or a flag on this buyer');
    const r = risk.value?.statement;
    const group = classify(
      { salary: st.salary, ageVerified: st.ageVerified, risk: r && { balanceMultiple: r.balanceMultiple, burstSharePct: r.burstSharePct, quietDays: r.quietDays } },
      cfg.pricing,
    );
    if (group === 'D') return reject('the rented-mule pattern is not listed');
    this.save({ ...l, status: 'listed', group, ageVerified: st.ageVerified, buyerId: st.buyerId, expiresAt: Math.floor(Date.now() / 1000) + LISTING_SECONDS });
    this.d.log(`[matcher] ${listingId} listed in group ${group}`);
  }

  /** The best listings for a sale of `amountUsdc` with `coverPct` cover for `coverSeconds`. */
  async matches(sale: { amountUsdc: number; coverPct: number; coverSeconds: number }, nowS = Math.floor(Date.now() / 1000)) {
    const { cfg, store, pools } = this.d;
    const used = new Map<InsurerKey, number>();
    for (const k of INSURERS) {
      try {
        used.set(k, (await pools.view(k)).utilization);
      } catch (err) {
        this.d.log(`[matcher] ${k} pool unavailable: ${(err as Error).message}`);
      }
    }
    const pd = (group: GroupKey, k: InsurerKey, ageVerified?: boolean) =>
      pdStart(group, cfg.insurers[k], cfg.pricing) * (ageVerified ? cfg.pricing.ageVerifiedPdFactor : 1);
    const price = (l: Listing): IndicativeFee | undefined =>
      INSURERS.flatMap((k) => {
        const persona = cfg.insurers[k];
        const u = used.get(k);
        if (u === undefined || !persona.tiersByGroup[l.group!]?.includes(sale.coverPct)) return [];
        const bps = startingRateBps({
          pd: pd(l.group!, k, l.ageVerified),
          lgd: cfg.pricing.lgd,
          rCap: persona.rCap,
          utilization: u,
          marginBps: persona.marginBps,
          coverPct: sale.coverPct,
          excessLoss: excessLoss(cfg.pricing.excessHoldChance, cfg.pricing),
          coverSeconds: sale.coverSeconds,
          durationBaseDays: cfg.pricing.durationBaseDays,
        });
        return [{ insurer: k, feeBps: Math.max(cfg.pricing.feeFloorBps, Math.round(bps)) }];
      }).sort((a, b) => a.feeBps - b.feeBps)[0];
    const uncovered = (l: Listing, coverPct: number) => cfg.pricing.groups[l.group!].pdStart * cfg.pricing.lgd * Math.max(1 - coverPct / 100, 0);
    return rankMatches(store.workflows<Listing>('listing'), { ...sale, nowS, maxFeeBps: cfg.seller.maxFeeBps }, price, uncovered);
  }
}
