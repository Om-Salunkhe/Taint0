// The insurer agents as the agents API (apps/agents, `GET /agents`) serves them, after the web app's adapter
// (apps/web/src/lib/adapters/agents.ts) has turned micro-USDC strings into numbers. The agents own every value here.

export type InsurerKey = "sentinel" | "vanguard" | "alpha";
export type InsurerStyle = "careful" | "balanced" | "bold";
/** A: salaried, B: settled, C: thin, D: rented-mule pattern. */
export type RiskGroup = "A" | "B" | "C" | "D";

export interface InsurerPool {
  balanceUsdc: number;
  /** Cover promised to live policies. */
  promisedUsdc: number;
  /** Share of the pool promised, 0–100. */
  utilizationPct: number;
  /** `contract`: InsurancePool.getPoolMetrics(); `account`: the insurer's own USDC balance (no pool contract). */
  source: "contract" | "account";
  /** The InsurancePool address, or the insurer's Hedera account ID. */
  poolId: string;
}

export interface InsurerRiskGroupStats {
  label: string;
  /** Starting chance of a freeze for this group, 0–1. */
  pdStart: number;
  /** The insurer's current estimate after its own claims history, 0–1. */
  pdNow: number;
  policies: number;
  claims: number;
}

export interface InsurerScorecard {
  activePolicies: number;
  totalPolicies: number;
  feesEarnedUsdc: number;
  claimsPaidUsdc: number;
  /** Claims paid ÷ fees earned. */
  lossRatio: number;
  groups: Partial<Record<RiskGroup, InsurerRiskGroupStats>>;
}

export interface InsurerView {
  key: InsurerKey;
  name: string;
  ens: string;
  style: InsurerStyle;
  /** Hedera account ID. */
  account: string;
  accountLink: string;
  settings: {
    marginBps: number;
    /** Pool-use charge at full use, 0–1. */
    rCap: number;
    /** How far the model may move the formula price, ± percent. */
    bandPct: number;
    groups: RiskGroup[];
    /** Pool use at which the insurer stops quoting, percent. */
    stopLinePct: number;
    /** `sell`: runs and sells a fraud check over x402; `buy`: buys it; `none`. */
    fraudCheck: "none" | "sell" | "buy";
  };
  /** Null when the pool could not be read; `poolError` says why. */
  pool: InsurerPool | null;
  poolError?: string;
  /** Set while the insurer is paused (e.g. after a payout). */
  paused?: { until: string; reason: string };
  scorecard: InsurerScorecard;
}

export interface QuoteOfferView {
  coverPct: number;
  feeBps: number;
  /** Largest share of this level's cover the insurer takes, bps. */
  shareBps: number;
  /** Part of the trade USDC kept back from the buyer at release, bps. */
  lockBps: number;
}

/** One insurer's answer to one trade request: a signed menu of cover levels, or a refusal. */
export interface InsurerQuoteEvent {
  id: string;
  insurer: InsurerKey;
  insurerName: string;
  ens: string;
  tradeId: string;
  group: RiskGroup;
  groupLabel: string;
  decision: "quote" | "refuse";
  offers: QuoteOfferView[];
  tradeUsdc?: number;
  tradeInr?: number;
  reason: string;
  /** Hash of the insurer's full step trace; the hash is also on the posted quote. */
  traceHash: string;
  createdAt: string;
}

/** A trade above an insurer's approval size, waiting for a person on the team. */
export interface InsurerApproval {
  id: string;
  insurer: string;
  tradeId: string;
  amountInr: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  decidedAt?: string;
}

/** Alpha paying Vanguard for its fraud check over x402. */
export interface X402Payment {
  payer: string;
  payee: string;
  tradeId: string;
  amountUsdc: number;
  txId?: string;
  at: string;
}

export interface HcsTopic {
  name: string;
  id: string;
  link: string;
}

export interface AgentsTotals {
  balanceUsdc: number;
  promisedUsdc: number;
  /** Promised ÷ balance across the pools that could be read, 0–100. */
  utilizationPct: number;
  pendingApprovals: number;
  x402SpentUsdc: number;
  activePolicies: number;
  totalPolicies: number;
  feesEarnedUsdc: number;
  claimsPaidUsdc: number;
  /** Insurers not paused. */
  activeInsurers: number;
}

export interface AgentsDashboardResponse {
  /** The model the insurers use to move a price inside its band. */
  model: string;
  /** Whether the agents have contract addresses; without them, contract steps report "waiting for contracts". */
  contractsReady: boolean;
  insurers: InsurerView[];
  /** Every insurer's recent quotes and refusals, newest first. */
  quotes: InsurerQuoteEvent[];
  approvals: InsurerApproval[];
  x402: X402Payment[];
  topics: HcsTopic[];
  totals: AgentsTotals;
}

/** The landing page's live numbers, from the same source. */
export interface MarketOverviewResponse {
  totals: AgentsTotals;
  insurers: Pick<InsurerView, "key" | "name" | "ens" | "style">[];
}
