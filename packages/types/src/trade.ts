export type TradeSide = "sell" | "buy";
export type CoverWindowOption = "10m" | "30d" | "90d";
export type TradeOutcome = "approved" | "blocked" | "pending_review";
export type TradeStatus =
  | "Awaiting Bank Check"
  | "Quote Ready"
  | "Pending Approval"
  | "Blocked"
  | "Escrow Locked"
  | "Payment Verified"
  | "Settled"
  | "Claim Paid"
  | "Cancelled";

export interface TradeRecord {
  id: string;
  side?: TradeSide;
  sellerId: string;
  sellerName: string;
  buyerId?: string;
  buyer: string;
  buyerEns: string;
  amountInr: number;
  amountUsdt: number;
  tokenSymbol: "USDT" | "USDC";
  rate: number;
  coverWindow: CoverWindowOption;
  passportCode?: string;
  outcome?: TradeOutcome;
  quoteFeePct?: number;
  quoteFeeInr?: number;
  quoteSummary?: string;
  blockReason?: string;
  utrMasked?: string;
  status: TradeStatus;
  action: string;
  createdAt: number;
  updated: string;
  upiId: string;
  upiReference: string;
  policyId?: string;
  claimId?: string;
  holdId?: string;
  upiPaid?: boolean;
  usdtReleased?: boolean;
  freezeDetected?: boolean;
}

export interface QuoteRecord {
  id: string;
  tradeId: string;
  agentEns: string;
  agentName: string;
  posture: string;
  feePct: number;
  feeInr: number;
  coverAmountInr: number;
  expirySeconds: number;
  reason: string;
  guardrails: string[];
  isBestPrice: boolean;
  status: string;
  txHash: string;
}

export interface PolicyRecord {
  id: string;
  policyNftId: string;
  tradeId: string;
  coveredAmountInr: number;
  coveredAmountUsdt: number;
  premiumPaidInr: number;
  premiumPct: number;
  underwriters: string[];
  status: string;
  coverPeriod: string;
  expiresAt: number;
  collateral: string;
  txHash: string;
}

export interface ClaimRecord {
  id: string;
  policyId: string;
  tradeId: string;
  holdId: string;
  upiReference: string;
  frozenAmountInr: number;
  payoutInr: number;
  timeToPayoutSeconds: number;
  evidenceHash: string;
  heldFundsStatus: string;
  nextDeadline: string;
  status: string;
  createdAt: number;
  txHash: string;
}

export interface ProofRecord {
  code: string;
  label: string;
  bank: string;
  holder: string;
  expiresInDays: number;
  title: string;
  subtitle: string;
  badge: string;
  badgeTone: "success" | "warning" | "danger";
  iconText: string;
  score: number;
  accountAgeYears: number;
  seasoningDays: number;
  hasSalaryCredits: boolean;
  outflowVelocity24h: number;
  tier: "Clean Salaried" | "Thin history" | "Mule-like";
  valid: boolean;
}

export interface TradeBuilderConfig {
  network: {
    name: string;
    symbol: string;
    statusLabel: string;
  };
  tokens: {
    id: "USDT" | "USDC";
    title: string;
    subtitle: string;
    badge: string;
    badgeTone: "success" | "warning" | "danger" | "neutral";
    iconText: string;
  }[];
  coverWindows: {
    value: CoverWindowOption;
    label: string;
    badge: string;
  }[];
  rateConfig: {
    defaultRate: number;
    minRate: number;
    rateStep: number;
    minInrLimit: number;
    maxInrLimit: number;
    minPremiumPct: number;
    maxPremiumPct: number;
    defaultMaxPremiumPct: number;
    feeStepPct: number;
    baseMinFeePct: number;
  };
  demoPreset: {
    side: TradeSide;
    tokenSymbol: "USDT" | "USDC";
    inrAmount: string;
    rate: number;
    coverWindow: CoverWindowOption;
    buyerHandle: string;
    passportCode: string;
  };
  protocolMeta: {
    payoutSlaLabel: string;
    x402QuoteFeeInr: number;
    escrowNotice: string;
    hcsReceiptTx: string;
    muleRejectionReason: string;
  };
  helpSteps: {
    title: string;
    description: string;
  }[];
}
