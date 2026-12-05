// The insurers' pools, combined (PLAN §7). The web app reads balances and caps from the pool contracts; fees earned,
// claims paid and policy counts are the agents' records (GET /agents) and are null while the agents are down.

import type { InsurerKey, InsurerPool } from "./agents";

export interface PoolInsurerRow {
  key: InsurerKey;
  name: string;
  ens: string;
  /** InsurancePool.getPoolMetrics(); null when the pool couldn't be read, `poolError` says why. */
  pool: InsurerPool | null;
  poolError?: string;
  /** Pool use at which the contract refuses new cover, percent (InsurancePool.limits). */
  stopLinePct: number | null;
  /** The pool contract's caps; null when the chain couldn't be read. */
  limits: { maxTotalUsdc: number; maxPerTradeUsdc: number } | null;
  feesEarnedUsdc: number | null;
  claimsPaidUsdc: number | null;
}

export interface PoolTotals {
  balanceUsdc: number;
  promisedUsdc: number;
  /** Promised ÷ balance across the pools that could be read, 0–100. */
  utilizationPct: number;
  feesEarnedUsdc: number | null;
  claimsPaidUsdc: number | null;
  activePolicies: number | null;
  totalPolicies: number | null;
}

export interface PoolOverviewResponse {
  /** Hedera network, for explorer links. */
  network: string;
  /** Whether the agents' records (fees, claims, policies) could be read. */
  agentsAvailable: boolean;
  totals: PoolTotals;
  insurers: PoolInsurerRow[];
  /**
   * Whether anyone can deposit. InsurancePool.deposit/withdraw are owner-only until staking is built (PLAN build step
   * 4), so this is false and the UI shows deposits as not available yet.
   */
  depositsOpen: boolean;
}
