// The insurers' shared pricing: risk group, starting rate and learned PD. Pure functions; every number comes from
// config/agents.json or from the agent's own record.
//
// For a cover level m (0.8, 1.0, 1.5 of the trade amount), as a fee on the trade amount:
//   fee rate = PD × (LGD × min(m, 1) + excessLoss × max(m − 1, 0)) + r_cap × U² × m + M
//   excessLoss = (chance a hold goes beyond the trade) × (share of that extra never recovered)
//   PD for a group = (claims + priorWeight × PD_start) / (policies + priorWeight)
// Cover above 100% pays only for money the bank held beyond the trade, so it costs less per rupee than the first 100%.

import type { GroupKey, Persona, Pricing } from './config.js';
import type { Signals } from './messages.js';

/** Risk group from signed numbers only. Without risk numbers only A and B can be told apart. */
export function classify(s: Signals, p: Pricing): GroupKey {
  const burst = !!s.risk && s.risk.burstSharePct >= p.muleBurstSharePct;
  if (burst && s.risk!.quietDays >= p.muleQuietDays) return 'D';
  if (s.salary && !burst) return 'A';
  if (!s.risk) return 'B';
  if (s.risk.balanceMultiple >= p.settledMinMultiple && !burst) return 'B';
  return 'C';
}

/** Learned chance of a paid claim for a group, from the agent's own finished policies. */
export function learnedPd(pdStart: number, policies: number, claims: number, priorWeight: number): number {
  return (claims + priorWeight * pdStart) / (policies + priorWeight);
}

/** This agent's starting PD for a group, before learning: the group's PD × the persona's view of risk. */
export const pdStart = (group: GroupKey, persona: Persona, p: Pricing) => p.groups[group].pdStart * persona.pdMultiplier;

export interface RateInput {
  pd: number;
  lgd: number;
  rCap: number;
  /** Share of the pool already promised, 0–1. */
  utilization: number;
  marginBps: number;
  /** Cover as percent of the trade amount; 100 when left out. */
  coverPct?: number;
  /** Expected share of the cover above 100% never recovered (excess chance × unrecovered share); 0 when left out. */
  excessLoss?: number;
  /** The cover length, and the days it can last at the base rate; the base rate when either is left out. */
  coverSeconds?: number;
  durationBaseDays?: number;
  /** The buyer's lock in basis points of the trade: a claim takes it before pool money. */
  lockBps?: number;
}

/** 1 up to the base length, then in proportion: 14 days on a 7-day base costs twice as much. */
export const durationFactor = (coverSeconds?: number, baseDays?: number) =>
  coverSeconds && baseDays ? Math.max(1, coverSeconds / (baseDays * 86_400)) : 1;

/** Starting rate in basis points of the trade amount (two decimals kept). */
export function startingRateBps(r: RateInput): number {
  const m = (r.coverPct ?? 100) / 100;
  // The lock pays the first part of a claim, so the pool only risks the cover above it (up to 100% of the trade).
  const lock = (r.lockBps ?? 0) / 10_000;
  const expectedLoss = r.pd * (r.lgd * Math.max(Math.min(m, 1) - lock, 0) + (r.excessLoss ?? 0) * Math.max(m - 1, 0));
  const base = expectedLoss + r.rCap * r.utilization ** 2 * m + r.marginBps / 10_000;
  const rate = base * durationFactor(r.coverSeconds, r.durationBaseDays);
  return Math.round(rate * 10_000 * 100) / 100;
}

/** Expected share of cover above 100% that is never recovered, from this agent's learned excess-hold chance. */
export const excessLoss = (excessHoldChance: number, p: Pick<Pricing, 'excessUnrecoveredShare'>) => excessHoldChance * p.excessUnrecoveredShare;

/** Cover in micro-USDC for a cover level. */
export const coverMicro = (tradeMicro: bigint, coverPct: number) => (tradeMicro * BigInt(coverPct)) / 100n;

/**
 * What a claim pays, in micro-USDC: the smaller of the amount held and the cover. The hold is in paise, so it is
 * converted at the trade's own rate (tradeMicro / tradePaise).
 */
export function payoutMicro(heldPaise: bigint, tradePaise: bigint, tradeMicro: bigint, coverPct: number): bigint {
  const cover = coverMicro(tradeMicro, coverPct);
  if (tradePaise <= 0n) return cover;
  const held = (heldPaise * tradeMicro) / tradePaise;
  return held < cover ? held : cover;
}

/** The rate the model may choose from: the starting rate ± the persona's band. */
export function band(startBps: number, bandPct: number) {
  return { lo: (startBps * (100 - bandPct)) / 100, hi: (startBps * (100 + bandPct)) / 100 };
}

export type FeeCheck = { ok: true; feeBps: number; clamped: boolean } | { ok: false; reason: string };

/**
 * Code's check of the model's fee: clamp it into the band, raise it to the floor, refuse it above the cap.
 * Returns whole basis points.
 */
export function checkFee(modelFeeBps: number, startBps: number, bandPct: number, p: Pricing): FeeCheck {
  const { lo, hi } = band(startBps, bandPct);
  let fee = Math.min(Math.max(modelFeeBps, lo), hi);
  let clamped = fee !== modelFeeBps;
  fee = Math.round(fee);
  if (fee < p.feeFloorBps) {
    fee = p.feeFloorBps;
    clamped = true;
  }
  if (fee > p.feeCapBps) return { ok: false, reason: `Fee ${(fee / 100).toFixed(2)}% is above the ${(p.feeCapBps / 100).toFixed(0)}% cap` };
  return { ok: true, feeBps: fee, clamped };
}

/**
 * Largest share of the trade's cover (basis points of the trade) the pool can take: the per-trade limit and the
 * room left under the stop line. Amounts in micro-USDC.
 */
export function capacityShareBps(a: {
  amountMicro: bigint;
  perTradeLimitMicro: bigint;
  balanceMicro: bigint;
  reservedMicro: bigint;
  stopLinePct: number;
}): number {
  if (a.amountMicro <= 0n) return 0;
  const room = (a.balanceMicro * BigInt(Math.round(a.stopLinePct * 100))) / 10_000n - a.reservedMicro;
  const cap = room < a.perTradeLimitMicro ? room : a.perTradeLimitMicro;
  if (cap <= 0n) return 0;
  const bps = (cap * 10_000n) / a.amountMicro;
  return Number(bps > 10_000n ? 10_000n : bps);
}

/** Pool use U, 0–1. An empty pool counts as full. */
export const utilization = (balanceMicro: bigint, reservedMicro: bigint) =>
  balanceMicro <= 0n ? 1 : Math.min(1, Number((reservedMicro * 1_000_000n) / balanceMicro) / 1_000_000);

/** Converts rupees to micro-USDC at the trade's own rate (amountMicro / amountPaise). */
export const inrToMicro = (inr: number, amountMicro: bigint, amountPaise: bigint) =>
  amountPaise > 0n ? (BigInt(Math.round(inr * 100)) * amountMicro) / amountPaise : 0n;
