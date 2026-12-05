export type UnderwriterPosture = "Cautious" | "Balanced" | "Aggressive";

export type BuyerRiskProfile =
  "Clean" | "Clean Salaried" | "Thin history" | "Mule-like" | "Rented Mule";

export type DecisionEventType =
  | "Quote"
  | "Decline"
  | "Policy minted"
  | "Payout"
  | "Escrow released"
  | "Policy expired"
  | "Approval requested"
  | "x402 Intel Purchase";

export interface RiskScoreBreakdown {
  accountAgeYears: number;
  seasoningDays: number;
  hasSalaryCredits: boolean;
  outflowVelocity24h: number;
  score: number;
}

export interface GuardrailCheck {
  name: string;
  limit: string;
  actual: string;
  passed: boolean;
}

export interface DecisionEvent {
  id: string;
  time: string;
  timestamp: number;
  event: DecisionEventType;
  agentEns: string;
  agentName: string;
  posture: UnderwriterPosture;
  tradeId: string;
  amountInr: number;
  amountUsdt: number;
  buyerProfile: BuyerRiskProfile;
  feePct?: number;
  feeInr?: number;
  payoutInr?: number;
  reason: string;
  guardrails?: string[];
  txHash: string;
  riskBreakdown: RiskScoreBreakdown;
  guardrailChecks: GuardrailCheck[];
  hcsSequenceNumber: number;
  hcsTopicId: string;
  toolTrace?: string[];
}

export interface AgentCapabilityInfo {
  covers: string[];
  declines: string[];
  tools: string[];
  x402Role: string;
  hoverSummary: string;
}

export interface UnderwriterPool {
  id: string;
  ens: string;
  name: string;
  posture: UnderwriterPosture;
  poolBalanceInr: number;
  poolBalanceUsdc: number;
  atRiskInr: number;
  capInr: number;
  lossRatio: number;
  premiumsEarnedInr: number;
  claimsPaidInr: number;
  quotesToday: number;
  pricingAccuracy: number;
  reliability: number;
  address: string;
  strategyBio: string;
}

export interface MarketOverviewStats {
  activeCoverInr: number;
  policiesMinted: number;
  payoutsInr: number;
  avgPayoutSeconds: number;
  quotesToday: number;
  activeUnderwriters: number;
}

export interface MarketOverviewResponse {
  stats: MarketOverviewStats;
  pools: UnderwriterPool[];
}

export interface DecisionFeedResponse {
  events: DecisionEvent[];
  total: number;
}

export interface FirmDepartmentStat {
  label: string;
  value: string;
  hint: string;
  bar?: number;
}

export interface FirmFormulaExample {
  label: string;
  breakdown: string;
  outcome: string;
  tone: "success" | "danger";
}

export interface FirmDepartmentInfo {
  id: string;
  key: "treasury" | "actuary" | "recovery";
  ens: string;
  name: string;
  roleTag: string;
  tagVariant: "success" | "brand" | "warning";
  summary: string;
  strategyBio: string;
  address: string;
  stats: FirmDepartmentStat[];
  canDo: string[];
  blockedOrCoSign: string[];
  tools: string[];
  x402Role: string;
  formulaNote?: {
    equation: string;
    examples: FirmFormulaExample[];
  };
}

export interface FirmGuardrailMatrix {
  autonomous: {
    title: string;
    description: string;
    rules: string[];
  };
  reviewBeforeSettle: {
    title: string;
    description: string;
    rules: string[];
  };
}

export interface FirmFeedTeaserEvent {
  id: string;
  tradeId: string;
  agentEns: string;
  agentName: string;
  amountInr: number;
  profileLabel: string;
  decision: string;
  rateLabel?: string;
  time: string;
  approved: boolean;
}

/** The firm's three departments, their guardrails and a short decision feed. */
export interface FirmOverviewResponse {
  departments: FirmDepartmentInfo[];
  guardrailMatrix: FirmGuardrailMatrix;
  feedTeaser: FirmFeedTeaserEvent[];
}

/** One insurer's slice of the shared underwriter balance sheet. */
export interface PoolRiskCap {
  insurer: "sentinel" | "vanguard" | "alpha";
  name: string;
  /** Utilization at which this insurer stops quoting. */
  stopLinePct: number;
  perTradeLimitInr: number;
  utilizationPct: number;
}

export interface PoolPosition {
  depositedUsdc: number;
  earnedUsdc: number;
  sharePct: number;
}

export interface PoolOverviewResponse {
  totalDepositsUsdc: number;
  reservedUsdc: number;
  utilizationPct: number;
  apyPct: number;
  premiums30dUsdc: number;
  claimsPaid30dUsdc: number;
  riskCaps: PoolRiskCap[];
  /** Null until the user has deposited. */
  position: PoolPosition | null;
}
