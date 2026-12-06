// Trades as the agents run them (apps/agents): the buyer's agent proves the buyer's bank account, the insurers quote,
// the seller's agent insures and locks the USDC, both sides prove the UPI payment, and a proven bank hold pays a claim.
// The web app's adapter (apps/web/src/lib/adapters/trades.ts) builds these from the agents API; it adds no values.

import type { ReadValue } from "./account";
import type { InsurerKey, InsurerStyle, QuoteOfferView, RiskGroup } from "./agents";

/** Whose view of a trade the UI shows. The agents hold both parties' keys; this only picks the actions offered. */
export type TradeRole = "seller" | "buyer";

// ---------------------------------------------------------------- order form settings
// The web app's /api/trade-config composes this from two owners: the agents' `GET /config` (config/agents.json) and
// the contracts themselves (cover length range, claim grace, pool caps, addresses).

export interface InsurerTerms {
  key: InsurerKey;
  name: string;
  ens: string;
  style: InsurerStyle;
  groups: RiskGroup[];
  /** Cover levels the insurer offers per risk group. */
  tiersByGroup: Partial<Record<RiskGroup, number[]>>;
  perTradeLimitInr: number;
  /** Trades above this need a person's approval before this insurer quotes. */
  approvalAboveInr: number;
  /** Pool use at which the insurer's agent stops quoting (agents.json). */
  stopLinePct: number;
  /** The pool contract's caps (InsurancePool.limits); null when the chain can't be read. */
  pool: { maxTotalUsdc: number; maxPerTradeUsdc: number; stopLinePct: number } | null;
}

export interface TradeConfig {
  network: string;
  chainId: number;
  token: { symbol: "USDC"; tokenId: string; decimals: number };
  contractsReady: boolean;
  /** Cover as a percent of the trade amount. */
  coverLevels: number[];
  /** min/max from PolicyManager (null when the chain can't be read); fees grow past baseDays (agents.json). */
  coverDuration: { minHours: number | null; maxHours: number | null; baseDays: number };
  claimGraceHours: number | null;
  quoteWindowSeconds: number;
  seller: {
    maxFeeBps: number;
    dailyLimitInr: number;
    approvalAboveInr: number;
    preferredCoverPct: number;
    upgradeCoverPct: number;
    upgradeMaxExtraBps: number;
    fallbackCoverPct: number;
  };
  escrow: {
    paymentWindowMinutes: number;
    markPaymentStartedLeadMinutes: number;
    markPaymentStartedExtensionMinutes: number;
  };
  feeBps: { floor: number; cap: number };
  lockBpsByGroup: Record<RiskGroup, number>;
  groups: Record<RiskGroup, { label: string; pdStart: number }>;
  insurers: InsurerTerms[];
  recovery: { replyWindowDays: number; reminderDays: number[] };
  models: { insurer: string; recovery: string };
  /** From packages/contracts/deployments. */
  contracts: {
    escrow: string;
    policyManager: string;
    buyerLock: string;
    pools: Record<InsurerKey, string>;
  };
  tradeLimits: { maxAmountInr: number; maxAmountUsdc: number; maxCoverHours: number };
  /**
   * False when the agents couldn't be reached: the settings then come from the agents.json this app was built with, so
   * the form can still be filled in and previewed, but nothing can be submitted until the agents are back.
   */
  agentsOnline: boolean;
  /** Why the agents couldn't be reached, when `agentsOnline` is false. */
  agentsError?: string;
}

// ---------------------------------------------------------------- trades

/** Where a trade is, from the agents' buyer and seller phases. */
export type TradeStage =
  | "bank_check"
  | "quoting"
  | "approval"
  | "escrow"
  | "payment"
  | "covered"
  | "hold"
  | "claimed"
  | "repaid"
  | "closed";

export type StatusTone = "neutral" | "brand" | "success" | "warning" | "danger";

export interface ProofLink {
  id: string;
  /** The Reclaim verification page the person signs in on. */
  url: string;
  status: string;
}

export interface TradeQuote {
  insurer: InsurerKey | null;
  insurerName: string;
  ens: string;
  /** Hedera account ID of the insurer. */
  account: string;
  decision: "quote" | "refuse";
  group: RiskGroup;
  offers: QuoteOfferView[];
  /** Unix seconds; signed quotes can't be used after it. */
  expiresAt?: number;
  reason: string;
  traceHash: string;
  signed: boolean;
  sequence: number;
  consensusTs: string;
}

export interface TradeDecision {
  outcome: "insured" | "declined";
  coverPct?: number;
  chosen: { insurer: InsurerKey | null; insurerName: string; account: string; feeBps: number; shareBps: number }[];
  /** Fee for the whole cover, bps of the trade, weighted by share. */
  weightedFeeBps?: number;
  /** Unix seconds. */
  endsAt?: number;
  /** Payment deadline, unix seconds (before any extension). */
  payBy?: number;
  reason: string;
}

export interface TradeEvidence {
  kind: "pass" | "payment" | "hold" | "recovery";
  attestationHash: string;
  holdDate?: number;
  claimTx?: string;
  consensusTs: string;
}

export interface TradeTransaction {
  kind: string;
  hash: string;
  link: string;
}

export interface TradeTimelineEntry {
  at: string;
  who: "buyer" | "seller" | "recovery";
  text: string;
}

export interface RecoveryView {
  phase: "drafting" | "letter_ready" | "letter_failed" | "hold_lifted" | "repaid" | "write_off_proposed";
  claimTx?: string;
  packHash: string;
  /** The dispute letter is drafted. Only the seller's wallet can read it (POST /api/trades/{id}/letter). */
  letterReady: boolean;
  replyDeadline: string;
  reminders: string[];
  rechecks: { proofId: string; url: string; startedAt: string; status: string; outcome?: "lifted" | "held" | "unclear" }[];
  writeOff?: { approvedBy: string; at: string; tx?: string; note: string };
}

// ---------------------------------------------------------------- a trade as the contracts hold it
// PolicyManager, Escrow and BuyerLock key every trade by keccak256(tradeId). The web app reads these itself
// (src/server/chainTrades.ts), so the money facts on a trade page come from their owner even when the agents are down.

/** PolicyManager.Status, lower-cased; `None` is a missing policy. */
export type ChainPolicyStatus = "created" | "locked" | "active" | "claimed" | "closed" | "cancelled";
/** Escrow.Status, lower-cased; `None` is a missing escrow. */
export type ChainEscrowStatus = "locked" | "released" | "refunded" | "expired";

/** One insurer's part of a policy (PolicyManager.getShares). */
export interface ChainShare {
  insurer: InsurerKey | null;
  insurerName: string;
  /** The insurer's pool contract. */
  pool: string;
  shareBps: number;
  coverUsdc: number;
  /** What the seller paid this insurer: its pool's fee plus the insurer's margin. */
  feeUsdc: number;
  paidUsdc: number;
}

export interface ChainPolicy {
  status: ChainPolicyStatus;
  amountUsdc: number;
  amountInr: number;
  coverPct: number;
  coverUsdc: number;
  feeUsdc: number;
  coverHours: number;
  createdAt: string;
  /** Unix seconds; 0 until set. */
  lockDeadline: number;
  startedAt: number;
  endsAt: number;
  claimPaidUsdc: number;
  writtenOff: boolean;
  shares: ChainShare[];
}

export interface ChainEscrow {
  status: ChainEscrowStatus;
  amountUsdc: number;
  /** Payment deadline, unix seconds, with any extension. */
  deadline: number;
  paymentStarted: boolean;
}

export interface ChainBuyerLock {
  /** The lock no claim has used yet. */
  lockedUsdc: number;
  /** The buyer's money waiting on a review's verdict. */
  heldUsdc: number;
  review: "none" | "pending" | "returned" | "forfeited";
}

/** One contract event of this trade, from the mirror node. */
export interface ChainEvent {
  kind: "policy_created" | "escrow_locked" | "released" | "claimed" | "cancelled" | "refunded" | "expired" | "closed";
  hash: string;
  link: string;
  at: string;
}

export interface ChainTrade {
  /** null: no policy on-chain (yet). */
  policy: ChainPolicy | null;
  escrow: ChainEscrow | null;
  buyerLock: ChainBuyerLock | null;
  /** Oldest first. null when the mirror node couldn't be read (the reads above still stand). */
  events: ChainEvent[] | null;
}

/** What the person looking at the trade can do next, by role. */
export type TradeAction =
  | "open_bank_proof"
  | "approve_cover"
  | "requote"
  | "set_cover"
  | "buyer_sent"
  | "buyer_payment"
  | "seller_payment"
  | "report_hold"
  | "retry_claim"
  | "repay"
  | "recheck_hold"
  | "write_off";

export interface TradeDetail {
  /** The buyer's own wallet when the trade uses it (not the agents' buyer account): it signs the buyer's own steps. */
  buyerWallet?: string;
  id: string;
  status: string;
  tone: StatusTone;
  stage: TradeStage;
  amountInr: number;
  amountUsdc: number;
  coverHours: number;
  buyerName?: string;
  createdAt: string;
  buyerPhase?: string;
  sellerPhase?: string;
  bankProof?: ProofLink;
  buyerPaymentProof?: ProofLink;
  /** When the buyer said the UPI payment was sent (ISO), without a proof of their own. */
  buyerSentAt?: string;
  sellerPaymentProof?: ProofLink;
  holdProof?: ProofLink;
  /** Last four digits of the UTR the seller entered. */
  utrLast4?: string;
  policyCreated: boolean;
  escrowLocked: boolean;
  claim?: { tx: string; paidUsdc: number; link: string };
  repaid?: { tx: string; amountUsdc: number; at: string; link: string };
  quotes: TradeQuote[];
  decision?: TradeDecision;
  evidence: TradeEvidence[];
  transactions: TradeTransaction[];
  /** upi:// link for the buyer's payment, while the buyer still has to pay and the seller's UPI ID is set. */
  upiUri?: string;
  recovery?: RecoveryView;
  topicLinks: Record<string, string>;
  traces: Partial<Record<InsurerKey, string>>;
  timeline: TradeTimelineEntry[];
  actions: Record<TradeRole, TradeAction[]>;
  /**
   * The trade as the contracts hold it. Amounts, cover, fees, escrow and claim above come from here when it has a
   * policy; `value: null` with `error` when the chain couldn't be read (they are then the agents' copy).
   */
  chain: ReadValue<ChainTrade>;
  /**
   * False when the agents couldn't be reached: the trade is built from the contracts alone, and what only the agents
   * know (proofs, quotes, the UPI QR, activity, recovery, actions) is empty.
   */
  agentsOnline: boolean;
  /** The agents and the contracts disagree on where the money is: usually a transaction still confirming. */
  syncing: boolean;
}

export interface TradeSummary {
  id: string;
  status: string;
  tone: StatusTone;
  stage: TradeStage;
  amountInr: number;
  amountUsdc: number;
  coverPct?: number;
  createdAt: string;
  /** Who has to act next, if anyone. */
  waitingOn?: TradeRole;
  /** The agents and the contracts disagree on where the money is: usually a transaction still confirming. */
  syncing?: boolean;
}

export interface CreateTradeInput {
  amountUsdc: number;
  amountInr: number;
  coverHours: number;
  /** Leave out to let the seller's agent choose by its rule. */
  coverPct?: number;
  /** The insurer to lead the cover; the others fill the rest. Leave out for cheapest first. */
  leadInsurer?: InsurerKey;
  buyerName?: string;
  /** Where the buyer pays: the seller's own UPI ID. Only this trade's payment QR code carries it. */
  sellerUpiId: string;
  /** The payee name UPI apps show. */
  sellerUpiName?: string;
}

export interface CreateTradeResponse {
  tradeId: string;
  /** The buyer's bank proof page. */
  verificationUrl: string;
  amountInr: number;
  amountUsdc: number;
  /** The sale was cut to leave room for the fees in the seller's balance. */
  reduced: boolean;
}

// ---------------------------------------------------------------- buyer listings (the matching agent)

export interface BuyerListing {
  listingId: string;
  amountInr: number;
  pricePaisePerUsdc: number;
  /** `matched`: a seller picked this buyer and the trade started (agents `matching.ts`). */
  status: "proving" | "listed" | "rejected" | "matched";
  proof: { id: string; url: string };
  group?: RiskGroup;
  ageVerified?: boolean;
  /** Unix seconds. */
  expiresAt?: number;
  reason?: string;
}

export interface CreateListingInput {
  amountInr: number;
  pricePaisePerUsdc: number;
  /** The buyer's own connected wallet: the bank proof is bound to it and the USDC is released to it. */
  buyerWallet?: string;
}

/** Whether a wallet can receive the trade token on Hedera, from the mirror node (`GET /api/wallets/{address}`). */
export interface WalletTokenStatus {
  address: string;
  /** The wallet exists as a Hedera account (an EVM address becomes one when it first receives HBAR). */
  exists: boolean;
  accountId?: string;
  /** Associated with the trade token. */
  associated: boolean;
  /** Free automatic token associations (-1: unlimited), so the token can arrive without associating first. */
  autoAssociations: number;
  /** `exists` and (`associated` or automatic associations available). */
  canReceive: boolean;
}

export interface CreateListingResponse {
  listingId: string;
  verificationUrl: string;
}

export interface BuyerMatch {
  listingId: string;
  pricePaisePerUsdc: number;
  group: RiskGroup;
  coverPct: number;
  /** The formula's starting fee from the cheapest insurer; the real fee comes from the signed quote. */
  fee: { insurer: InsurerKey; feeBps: number; lockBps?: number };
  /** Every insurer's indicative terms for this buyer, or why it won't cover them. */
  offers?: BuyerOffer[];
  /** The buyer's registration proof can serve the trade (under 30 minutes old): no second bank sign-in. */
  proofFresh?: boolean;
  netPaisePerUsdc: number;
}

/** One insurer's indicative terms for a listed buyer: cover, premium and buyer lock in bps, or why not. */
export type BuyerOffer =
  | { insurer: InsurerKey; coverPct: number; feeBps: number; lockBps: number }
  | { insurer: InsurerKey; refused: string };
