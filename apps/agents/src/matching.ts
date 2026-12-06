// The matching agent. Fixed rules, no model, and it never moves money. Buyers list what they want to buy after the same
// signed bank proof a trade uses; sellers get the best listings with their risk group and an indicative fee, and can
// start a trade with one. A buyer may also pay the matching fee (x402, see fraud.ts) so the agent picks a seller's offer
// for them and starts the trade itself; the buyer is notified at each step. The fee shown is the formula's starting
// rate: the insurers still quote the real trade, which needs its own bank proof bound to that trade and seller.

import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import type { Buyer } from './buyer.js';
import type { Chain } from './chain.js';
import { INSURERS, type Config, type GroupKey, type InsurerKey } from './config.js';
import { verifyPass, verifyRisk, type EvidenceClient } from './evidence.js';
import type { Pools } from './pools.js';
import { classify, excessLoss, pdStart, startingRateBps } from './pricing.js';
import { buyerStanding } from './review.js';
import type { Seller } from './seller.js';
import type { Store } from './store.js';
import type { Payee } from './upi.js';

export interface Notification {
  at: string;
  kind: 'listed' | 'rejected' | 'matched' | 'fee_paid' | 'expired';
  text: string;
  /** For `matched`: the page where the buyer signs in to prove the bank account for this trade. */
  url?: string;
  delivered?: 'webhook' | 'failed';
}

export interface Listing {
  listingId: string;
  /** The most the buyer wants to spend; the bank proof shows the balance covered it. */
  amountInr: number;
  /** The buyer's price: paise paid per 1 USDC. */
  pricePaisePerUsdc: number;
  /** The buyer's own wallet: the escrow pays the USDC there. */
  buyerWallet: string;
  status: 'proving' | 'listed' | 'rejected' | 'matched';
  proof: { id: string; url: string };
  group?: GroupKey;
  ageVerified?: boolean;
  /** Private: only used to keep out buyers an insurer has flagged or found fraudulent. */
  buyerId?: string;
  expiresAt?: number;
  /** When the registration's signed bank proof expires (30 minutes after it): until then a trade can use it. */
  passExpiresAt?: number;
  reason?: string;
  /** The buyer paid the matching fee: the agent picks a seller's offer and starts the trade. */
  autoMatch?: { paidAt: string; payer?: string; transaction?: string };
  /** Where the buyer wants notifications sent (https only). */
  notifyUrl?: string;
  notifications: Notification[];
  tradeId?: string;
}

/** A seller's USDC on offer. The agent finds the best rate: the seller names the amount and cover, not the price. */
export interface Offer {
  offerId: string;
  amountUsdc: number;
  coverPct: number;
  coverHours: number;
  status: 'open' | 'matched' | 'withdrawn';
  createdAt: string;
  listingId?: string;
  tradeId?: string;
}

export interface IndicativeFee {
  insurer: InsurerKey;
  feeBps: number;
  lockBps: number;
}

/** One insurer's indicative terms for a listed buyer, or why it won't cover them. */
export type InsurerTerms = { insurer: InsurerKey; coverPct: number; feeBps: number; lockBps: number } | { insurer: InsurerKey; refused: string };

export interface Match {
  listingId: string;
  pricePaisePerUsdc: number;
  group: GroupKey;
  coverPct: number;
  fee: IndicativeFee;
  /** Every insurer's terms for this buyer, from the formula: what the seller compares. */
  offers?: InsurerTerms[];
  /** The buyer's registration proof is fresh enough for a trade to use it, so the buyer needn't sign in again. */
  proofFresh?: boolean;
  /** Price per USDC after the fee and the expected loss on any uncovered part: what the ranking compares. */
  netPaisePerUsdc: number;
}

/**
 * Ranks listings for a sale. A listing is left out when it is too small, expired, already matched, or no insurer
 * would cover its group at `coverPct` within the seller's highest fee. Pure.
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

/** Only public https endpoints receive notifications: no plain http, no IP literals, no local names. */
export function allowedNotifyUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return u.protocol === 'https:' && !u.username && !u.password && !isIP(host) && host.includes('.') && !/(^|\.)(localhost|local|internal)$/.test(host);
}

/** The listing as the API shows it: never the private buyer ID. */
export const publicListing = ({ buyerId: _private, ...shown }: Listing) => shown;

export class Matcher {
  constructor(
    private readonly d: {
      cfg: Config;
      store: Store;
      evidence: EvidenceClient;
      pools: Pools;
      chain: Pick<Chain, 'reviewOf'>;
      buyer: Pick<Buyer, 'startTrade' | 'startTradeFromProof'>;
      seller: Pick<Seller, 'setCoverChoice' | 'setLeadInsurer' | 'setPayee' | 'wallet'>;
      log: (line: string) => void;
      /** Sends a notification; defaults to fetch. Replaced only in tests. */
      post?: (url: string, body: unknown) => Promise<{ ok: boolean }>;
    },
  ) {}

  get(listingId: string) {
    return this.d.store.workflow<Listing>('listing', listingId);
  }

  private save(l: Listing) {
    this.d.store.saveWorkflow('listing', l.listingId, l);
  }

  offer(offerId: string) {
    return this.d.store.workflow<Offer>('offer', offerId);
  }

  offers() {
    return this.d.store.workflows<Offer>('offer');
  }

  private saveOffer(o: Offer) {
    this.d.store.saveWorkflow('offer', o.offerId, o);
  }

  /** Saves the listing with a new notification, sent to the buyer's webhook if one is set. */
  async notify(l: Listing, n: Omit<Notification, 'at' | 'delivered'>) {
    const entry: Notification = { at: new Date().toISOString(), ...n };
    if (l.notifyUrl) {
      const post =
        this.d.post ??
        ((url: string, body: unknown) =>
          fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000) }));
      const ok = await post(l.notifyUrl, { listingId: l.listingId, ...entry })
        .then((r) => r.ok)
        .catch(() => false);
      entry.delivered = ok ? 'webhook' : 'failed';
    }
    const updated: Listing = { ...l, notifications: [...(l.notifications ?? []), entry] };
    this.save(updated);
    this.d.log(`[matcher] ${l.listingId} ${n.kind}: ${n.text}`);
    return updated;
  }

  /** Starts a buyer's listing: one bank proof (it uses a verification), then it is listed if the proof passes. */
  async register(input: { amountInr: number; pricePaisePerUsdc: number; buyerWallet: string; notifyUrl?: string }) {
    if (input.notifyUrl && !allowedNotifyUrl(input.notifyUrl)) throw new Error('notifyUrl must be a public https address');
    const listingId = `reg-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    // The proof names the buyer's wallet and this seller, so a trade within 30 minutes can use it as its pass.
    const p = await this.d.evidence.startProof(listingId, { check: 'pass_sbi', amountInr: input.amountInr, buyerWallet: input.buyerWallet, sellerWallet: this.d.seller.wallet });
    this.save({ listingId, ...input, status: 'proving', proof: { id: p.id, url: p.verificationUrl }, notifications: [] });
    void this.finish(listingId).catch((err) => this.d.log(`[matcher] ${listingId} failed: ${(err as Error).message}`));
    return { listingId, verificationUrl: p.verificationUrl };
  }

  /** Waits for the proof, checks it and lists the buyer. Exposed for tests. */
  async finish(listingId: string) {
    const { cfg, store, evidence } = this.d;
    const l = this.get(listingId)!;
    const reject = (reason: string) => this.notify({ ...l, status: 'rejected', reason }, { kind: 'rejected', text: `Not listed: ${reason}` });
    const p = await evidence.waitProof(l.proof.id, 20 * 60_000);
    if (p.status !== 'success' || !p.pass) return reject(`bank proof ${p.status}`);
    const info = await evidence.attester();
    const ev = await evidence.trade(listingId);
    const pass = verifyPass(info, listingId, ev?.pass?.attestation);
    if (!pass.ok) return reject(pass.reason);
    const risk = verifyRisk(info, listingId, pass.value, ev?.pass?.riskFeatures);
    if (!risk.ok) return reject(risk.reason);
    const st = pass.value.statement;
    if (INSURERS.some((k) => store.isFlagged(k, st.buyerId))) return reject('an insurer has flagged this buyer');
    const standing = await buyerStanding(store, this.d.chain, st.buyerId);
    if (!standing.ok) return reject(standing.reason.toLowerCase());
    const r = risk.value?.statement;
    const group = classify(
      { salary: st.salary, ageVerified: st.ageVerified, risk: r && { balanceMultiple: r.balanceMultiple, burstSharePct: r.burstSharePct, quietDays: r.quietDays } },
      cfg.pricing,
    );
    if (group === 'D') return reject('the rented-mule pattern is not listed');
    const listed: Listing = {
      ...l,
      status: 'listed',
      group,
      ageVerified: st.ageVerified,
      buyerId: st.buyerId,
      expiresAt: Math.floor(Date.now() / 1000) + cfg.matching.listingHours * 3600,
      ...(ev?.pass?.walletPass ? { passExpiresAt: ev.pass.walletPass.statement.expiresAt } : {}),
    };
    await this.notify(listed, { kind: 'listed', text: `Listed in risk group ${group} for ${cfg.matching.listingHours} hours` });
    await this.autoMatch();
  }

  /** The buyer paid the matching fee (checked by the x402 server): the agent may now start a trade for this listing. */
  async markFeePaid(listingId: string, payment: { payer?: string; transaction?: string }) {
    const l = this.get(listingId);
    if (!l) throw new Error('unknown listing');
    if (l.status !== 'listed') throw new Error(`listing is ${l.status}`);
    if (l.autoMatch) return l;
    const updated = await this.notify({ ...l, autoMatch: { paidAt: new Date().toISOString(), ...payment } }, { kind: 'fee_paid', text: 'Matching fee paid: the agent will find a seller and start the trade' });
    await this.autoMatch();
    return updated;
  }

  /** The best listings for a sale of `amountUsdc` with `coverPct` cover for `coverSeconds`. */
  async matches(sale: { amountUsdc: number; coverPct: number; coverSeconds: number }, nowS = Math.floor(Date.now() / 1000), only?: (l: Listing) => boolean) {
    const { cfg, store, pools } = this.d;
    const used = new Map<InsurerKey, number>();
    for (const k of INSURERS) {
      try {
        used.set(k, (await pools.view(k)).utilization);
      } catch (err) {
        this.d.log(`[matcher] ${k} pool unavailable: ${(err as Error).message}`);
      }
    }
    const lockOf = (g: GroupKey) => (cfg.contracts.buyerLock ? cfg.pricing.lockBpsByGroup[g] : 0);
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
          lockBps: lockOf(l.group!),
        });
        return [{ insurer: k, feeBps: Math.max(cfg.pricing.feeFloorBps, Math.round(bps)), lockBps: lockOf(l.group!) }];
      }).sort((a, b) => a.feeBps - b.feeBps)[0];
    const uncovered = (l: Listing, coverPct: number) => cfg.pricing.groups[l.group!].pdStart * cfg.pricing.lgd * Math.max(1 - coverPct / 100, 0);
    const listings = store.workflows<Listing>('listing').filter((l) => !only || only(l));
    // Every insurer's terms for a buyer: the level it would offer (the sale's, else its nearest), or why not.
    const termsFor = (l: Listing): InsurerTerms[] =>
      INSURERS.map((k): InsurerTerms => {
        const persona = cfg.insurers[k];
        const tiers = persona.tiersByGroup[l.group!] ?? [];
        if (!persona.groups.includes(l.group!) || !tiers.length) return { insurer: k, refused: `doesn't cover group ${l.group}` };
        if (used.get(k) === undefined) return { insurer: k, refused: 'pool unavailable' };
        const coverPct = tiers.includes(sale.coverPct) ? sale.coverPct : tiers.filter((t) => t <= sale.coverPct).at(-1) ?? tiers[0]!;
        const bps = startingRateBps({
          pd: pd(l.group!, k, l.ageVerified),
          lgd: cfg.pricing.lgd,
          rCap: persona.rCap,
          utilization: used.get(k)!,
          marginBps: persona.marginBps,
          coverPct,
          excessLoss: excessLoss(cfg.pricing.excessHoldChance, cfg.pricing),
          coverSeconds: sale.coverSeconds,
          durationBaseDays: cfg.pricing.durationBaseDays,
          lockBps: lockOf(l.group!),
        });
        return { insurer: k, coverPct, feeBps: Math.max(cfg.pricing.feeFloorBps, Math.round(bps)), lockBps: lockOf(l.group!) };
      });
    const byId = new Map(listings.map((l) => [l.listingId, l]));
    return rankMatches(listings, { ...sale, nowS, maxFeeBps: cfg.seller.maxFeeBps }, price, uncovered).map((m) => {
      const l = byId.get(m.listingId)!;
      return { ...m, offers: termsFor(l), proofFresh: (l.passExpiresAt ?? 0) - nowS > 5 * 60 };
    });
  }

  /**
   * Starts a trade with a listed buyer: the buyer's agent asks for a bank proof bound to this trade, the buyer's own
   * wallet and the seller, and the buyer is told where to sign in. The insurers then quote as for any trade.
   */
  async startFromMatch(listingId: string, sale: { amountUsdc: number; coverHours: number; coverPct?: number; leadInsurer?: InsurerKey; payee?: Payee }) {
    const l = this.get(listingId);
    if (!l) throw new Error('unknown listing');
    if (l.status !== 'listed') throw new Error(`listing is ${l.status}`);
    if ((l.expiresAt ?? 0) <= Math.floor(Date.now() / 1000)) throw new Error('listing has expired; the buyer must prove again');
    const amountInr = Math.round(sale.amountUsdc * l.pricePaisePerUsdc) / 100;
    if (amountInr > l.amountInr) throw new Error(`₹${amountInr} is more than the buyer listed (₹${l.amountInr})`);
    // Claim the listing before starting, so two sellers can't take it at once.
    this.save({ ...l, status: 'matched' });
    // A registration proof under 30 minutes old (with 5 minutes to spare) for exactly this amount serves as the trade's
    // pass: no second bank sign-in. Otherwise the buyer proves the account again for this trade.
    const nowS = Math.floor(Date.now() / 1000);
    const reuse = (l.passExpiresAt ?? 0) - nowS > 5 * 60 && Math.round(amountInr * 100) === Math.round(l.amountInr * 100);
    let started: { tradeId: string; verificationUrl?: string; amountInr: number; amountUsdc: number; reduced: boolean };
    try {
      started = reuse
        ? await this.d.buyer.startTradeFromProof({ tradeId: l.listingId, proof: l.proof, amountInr, amountUsdc: sale.amountUsdc, coverHours: sale.coverHours, buyerWallet: l.buyerWallet })
        : await this.d.buyer.startTrade({ amountInr, amountUsdc: sale.amountUsdc, coverHours: sale.coverHours, buyerWallet: l.buyerWallet });
    } catch (err) {
      this.save(l);
      throw err;
    }
    if (sale.coverPct) this.d.seller.setCoverChoice(started.tradeId, sale.coverPct);
    if (sale.leadInsurer) this.d.seller.setLeadInsurer(started.tradeId, sale.leadInsurer);
    if (sale.payee) this.d.seller.setPayee(started.tradeId, sale.payee);
    await this.notify(
      { ...l, status: 'matched', tradeId: started.tradeId },
      {
        kind: 'matched',
        text: started.verificationUrl
          ? `Matched: ${started.amountUsdc} USDC for ₹${started.amountInr}. Sign in to your bank to prove the account for this trade, then pay by UPI.`
          : `Matched: ${started.amountUsdc} USDC for ₹${started.amountInr}. Your registration proof covers this trade; pay by UPI once the cover is set.`,
        ...(started.verificationUrl ? { url: started.verificationUrl } : {}),
      },
    );
    return started;
  }

  /** A seller puts USDC on offer; the agent matches it with a buyer who paid the matching fee. */
  async addOffer({ payee, ...input }: { amountUsdc: number; coverPct: number; coverHours: number; payee?: Payee }) {
    const tiers = this.d.cfg.pricing.coverTiers;
    if (!tiers.includes(input.coverPct)) throw new Error(`cover must be one of ${tiers.join(', ')}%`);
    const o: Offer = { offerId: `off-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`, ...input, status: 'open', createdAt: new Date().toISOString() };
    // The seller's UPI ID stays out of the offer, which GET /offers lists; the matched trade gets it.
    if (payee) this.d.store.saveWorkflow('offer-payee', o.offerId, payee);
    this.saveOffer(o);
    await this.autoMatch();
    return this.offer(o.offerId)!;
  }

  withdrawOffer(offerId: string) {
    const o = this.offer(offerId);
    if (!o) throw new Error('unknown offer');
    if (o.status !== 'open') throw new Error(`offer is ${o.status}`);
    this.saveOffer({ ...o, status: 'withdrawn' });
    return this.offer(offerId)!;
  }

  private autoRunning = false;

  /** Pairs open seller offers, oldest first, with the best listing whose buyer paid the matching fee. Run every minute. */
  async autoMatch() {
    if (this.autoRunning) return;
    this.autoRunning = true;
    try {
      const open = this.offers().filter((o) => o.status === 'open').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      for (const o of open) {
        const [best] = await this.matches({ amountUsdc: o.amountUsdc, coverPct: o.coverPct, coverSeconds: Math.round(o.coverHours * 3600) }, undefined, (l) => !!l.autoMatch);
        if (!best) continue;
        try {
          const started = await this.startFromMatch(best.listingId, { ...o, payee: this.d.store.workflow<Payee>('offer-payee', o.offerId) });
          this.saveOffer({ ...o, status: 'matched', listingId: best.listingId, tradeId: started.tradeId });
          this.d.log(`[matcher] offer ${o.offerId} matched with ${best.listingId}: trade ${started.tradeId}`);
        } catch (err) {
          this.d.log(`[matcher] offer ${o.offerId} not matched with ${best.listingId}: ${(err as Error).message}`);
        }
      }
    } finally {
      this.autoRunning = false;
    }
  }

  /** Marks listings past their time as expired and tells the buyer, then tries to match. Run every minute. */
  async sweep(nowS = Math.floor(Date.now() / 1000)) {
    for (const l of this.d.store.workflows<Listing>('listing')) {
      if (l.status === 'listed' && (l.expiresAt ?? 0) <= nowS) {
        await this.notify({ ...l, status: 'rejected', reason: 'expired' }, { kind: 'expired', text: 'Listing expired: prove your bank account again to list' });
      }
    }
    await this.autoMatch();
  }
}
