export type TradeSide = "sell" | "buy";
export type CoverWindowOption = "10m" | "30d" | "90d";
export type TradeOutcome = "approved" | "blocked" | "pending_review";
/** The three insurer agents a seller can pick on the order form. */
export type UnderwriterChoice = "sentinel" | "vanguard" | "alpha";
/** Tokens an order can be placed in today. */
export type TradeTokenSymbol = "USDT" | "USDC";
/** `deduct`: premium comes out of the crypto sold. `separate`: paid from spare wallet balance. */
export type PremiumSource = "deduct" | "separate";

/** Cover terms the seller picked on /new. Indicative until an insurer quotes. */
export interface TradeCoverTerms {
  underwriter: UnderwriterChoice;
  premiumSource: PremiumSource;
  premiumPct: number;
  premiumCrypto: number;
  /** Share of the sold crypto the buyer leaves locked until cover ends. */
  buyerLockPct: { min: number; max: number };
}

/** A zkTLS-verified buyer listing the matching agent found for a sell order. */
export interface MatchedBuyer {
  listingId: string;
  /** Masked, e.g. "Rohan V." — full identity never leaves the bank proof. */
  displayName: string;
  bank: string;
  riskGroup: "Salaried" | "Settled" | "Thin";
  /** The most the buyer will spend; their bank proof shows the balance covers it. */
  maxInr: number;
  passportCode: string;
  verifiedAgo: string;
  indicativeFeePct: number;
}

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
  tokenSymbol: TradeTokenSymbol;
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
  /** Present on sell orders created with cover terms. */
  cover?: TradeCoverTerms;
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

/** One underwriter the seller can pick on the order form. */
export interface UnderwriterTier {
  id: UnderwriterChoice;
  name: string;
  summary: string;
  /** Share of the sold crypto the buyer leaves locked until cover ends. */
  buyerLockPct: { min: number; max: number };
}

/** Indicative pricing the order form shows before the insurers quote. */
export interface CoverPricing {
  /** Premium as % of the sold crypto, per cover window. */
  coverWindowPremiumPct: Record<CoverWindowOption, number>;
  underwriterTiers: UnderwriterTier[];
}

export interface OrderLimits {
  sell: { minCrypto: number; maxCrypto: number };
  buy: { minInr: number; maxInr: number };
}

export interface SellOrderDefaults {
  cryptoAmount: number;
  coverWindow: CoverWindowOption;
  underwriter: UnderwriterChoice;
  premiumSource: PremiumSource;
  upiId: string;
}

export interface TradeBuilderConfig {
  network: {
    name: string;
    symbol: string;
    statusLabel: string;
  };
  tokens: {
    id: TradeTokenSymbol;
    title: string;
    subtitle: string;
    badge: string;
    badgeTone: "success" | "warning" | "danger" | "neutral";
    iconText: string;
    /** Agent-priced rate, ₹ per token. */
    rateInr: number;
  }[];
  /** Tokens shown on the form but not tradable yet (rendered disabled). */
  upcomingTokens: {
    id: string;
    /** Indicative market rate, ₹ per token. */
    rateInr: number;
    note: string;
  }[];
  /** Fiat the buyer can pay in; disabled ones are shown as coming soon. */
  fiatCurrencies: { value: string; disabled?: boolean; note?: string }[];
  coverWindows: {
    value: CoverWindowOption;
    label: string;
    badge: string;
  }[];
  pricing: CoverPricing;
  limits: OrderLimits;
  /** Values the order form opens with. */
  orderDefaults: {
    side: TradeSide;
    buy: { fiatAmount: number };
    sell: SellOrderDefaults;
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
