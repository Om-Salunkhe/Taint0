// Maps the agents API's trades (`GET /trades`, `GET /trades/:id`, apps/agents/src/api.ts) into the UI's trade types.
// The buyer's and seller's agents each keep a workflow with a `phase`; status and the actions on offer are derived
// from those phases only, following the checks the agents themselves make (buyer.ts, seller.ts, recovery.ts). Raw
// types mirror the API as served (bigints arrive as strings).

import type {
  ChainPolicyStatus,
  ChainTrade,
  InsurerKey,
  ReadValue,
  ProofLink,
  RecoveryView,
  RiskGroup,
  StatusTone,
  TradeAction,
  TradeDecision,
  TradeDetail,
  TradeQuote,
  TradeRole,
  TradeStage,
  TradeSummary,
  TradeTimelineEntry,
  TradeTransaction,
} from "@taintzero/types";

type BuyerPhase = "proving" | "proof_failed" | "requested" | "payment_proving" | "paid";
type SellerPhase =
  | "quoting"
  | "awaiting_seller_approval"
  | "insured"
  | "declined"
  | "payment_proving"
  | "paid"
  | "refunded"
  | "expired"
  | "hold_proving"
  | "cancelled"
  | "hold_proven"
  | "claimed"
  | "repaid";

interface RawRequest {
  tradeId: string;
  amountPaise: string;
  amountMicroUsdc: string;
  coverSeconds: number;
}

export interface RawBuyerTrade {
  tradeId: string;
  phase: BuyerPhase;
  amountInr: number;
  amountMicroUsdc: string;
  coverSeconds: number;
  buyerName?: string;
  passProof: ProofLink & { failed?: string[] };
  paymentProof?: ProofLink;
  sentAt?: number;
  /** The buyer's own wallet, when the trade uses it instead of the agents' buyer account. */
  externalWallet?: string;
  lockReleased?: boolean;
  notes: string[];
}

interface RawDecisionMsg {
  outcome: "insured" | "declined";
  coverPct?: number;
  chosen: { insurer: string; feeBps: number; shareBps: number }[];
  endsAt?: number;
  payBy?: number;
  reason: string;
}

export interface RawSellerTrade {
  tradeId: string;
  phase: SellerPhase;
  request: RawRequest;
  requestTs: string;
  decision?: RawDecisionMsg;
  utr?: string;
  paymentProof?: ProofLink;
  holdProof?: ProofLink;
  policyCreated?: boolean;
  locked?: boolean;
  claim?: { tx: string; paidMicro: string };
  repay?: { tx: string; amountMicro: string; at: string };
  chain: string[];
  notes: string[];
  approved?: boolean;
}

interface Seq {
  seq: number;
  consensusTs: string;
}

type RawQuoteMsg = Seq & {
  insurer: string;
  ens: string;
  decision: "quote" | "refuse";
  group: RiskGroup;
  offers: { coverPct: number; feeBps: number; shareBps: number; startRateBps: number; lockBps: number }[];
  expiresAt?: number;
  reason: string;
  traceHash: string;
  signature?: string;
};

type RawEvidenceMsg = Seq & {
  evidence: "pass" | "payment" | "hold" | "recovery";
  attestationHash: string;
  holdDate?: number;
  claimTx?: string;
};

type RawRecovery = RecoveryView & { notes: string[]; rechecks?: RecoveryView["rechecks"] };

export interface RawTradeDetail {
  tradeId: string;
  buyer?: RawBuyerTrade;
  seller?: RawSellerTrade;
  upiUri?: string;
  quotes: RawQuoteMsg[];
  decision: (Seq & RawDecisionMsg)[];
  evidence: RawEvidenceMsg[];
  recovery?: RawRecovery;
  traces: Partial<Record<InsurerKey, string>>;
  links: Record<string, string>;
}

export interface RawTradesList {
  buyer: RawBuyerTrade[];
  seller: RawSellerTrade[];
}

const INSURER_KEYS: InsurerKey[] = ["sentinel", "vanguard", "alpha"];

/** The insurer's key from its ENS name (`sentinel.taintzero.eth`). */
function insurerKey(ens: string | undefined): InsurerKey | null {
  const k = ens?.split(".")[0] as InsurerKey | undefined;
  return k && INSURER_KEYS.includes(k) ? k : null;
}

const nameOf = (key: InsurerKey | null, fallback: string) => (key ? key[0]!.toUpperCase() + key.slice(1) : fallback);

/**
 * When the trade was opened. The agents' trade IDs start with the creation time (`tz-<ms in base 36>-<random>`,
 * apps/agents/src/buyer.ts); otherwise the seller's request time.
 */
function createdAt(tradeId: string, seller?: RawSellerTrade): string {
  const ms = parseInt(tradeId.split("-")[1] ?? "", 36);
  if (Number.isFinite(ms) && ms > 1_600_000_000_000) return new Date(ms).toISOString();
  const ts = Number(seller?.requestTs);
  return Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : new Date(0).toISOString();
}

function amounts(buyer?: RawBuyerTrade, seller?: RawSellerTrade) {
  if (seller) {
    return {
      amountInr: Number(seller.request.amountPaise) / 100,
      amountUsdc: Number(seller.request.amountMicroUsdc) / 1e6,
      coverHours: seller.request.coverSeconds / 3600,
    };
  }
  return {
    amountInr: buyer?.amountInr ?? 0,
    amountUsdc: Number(buyer?.amountMicroUsdc ?? 0) / 1e6,
    coverHours: (buyer?.coverSeconds ?? 0) / 3600,
  };
}

/** Status, tone and stage. The seller's phase leads once the trade request is posted; before that, the buyer's. */
function statusOf(
  buyer: RawBuyerTrade | undefined,
  seller: RawSellerTrade | undefined,
  recoveryPhase?: RecoveryView["phase"],
): { status: string; tone: StatusTone; stage: TradeStage; waitingOn?: TradeRole } {
  if (!seller) {
    switch (buyer?.phase) {
      case "proof_failed":
        return { status: "Bank check failed", tone: "danger", stage: "closed" };
      case "requested":
        return { status: "Waiting for quotes", tone: "brand", stage: "quoting" };
      default:
        return { status: "Waiting for the buyer's bank check", tone: "warning", stage: "bank_check", waitingOn: "buyer" };
    }
  }
  switch (seller.phase) {
    case "quoting":
      return { status: "Insurers quoting", tone: "brand", stage: "quoting" };
    case "awaiting_seller_approval":
      return { status: "Needs the seller's approval", tone: "warning", stage: "approval", waitingOn: "seller" };
    case "declined":
      return { status: "Declined: no cover", tone: "danger", stage: "closed" };
    case "insured":
      if (!seller.locked) return { status: "Insured: locking the USDC", tone: "brand", stage: "escrow" };
      return { status: "USDC in escrow: waiting for the UPI payment", tone: "warning", stage: "payment", waitingOn: "buyer" };
    case "payment_proving":
      return { status: "Proving the UPI payment", tone: "brand", stage: "payment" };
    case "paid":
      return { status: "Released: cover running", tone: "success", stage: "covered" };
    case "refunded":
      return { status: "Refunded to the seller", tone: "neutral", stage: "closed" };
    case "expired":
      return { status: "Expired: refunded to the seller", tone: "neutral", stage: "closed" };
    case "cancelled":
      return { status: "Cancelled", tone: "neutral", stage: "closed" };
    case "hold_proving":
      return { status: "Proving the bank hold", tone: "warning", stage: "hold" };
    case "hold_proven":
      return { status: "Hold proven: claim not paid yet", tone: "warning", stage: "hold", waitingOn: "seller" };
    case "claimed":
      return recoveryPhase === "hold_lifted"
        ? { status: "Hold lifted: repayment due", tone: "warning", stage: "claimed", waitingOn: "seller" }
        : { status: "Claim paid", tone: "success", stage: "claimed" };
    case "repaid":
      return { status: "Repaid", tone: "success", stage: "repaid" };
  }
}

/** The actions each role may take now. Mirrors the phase checks in the agents, so the API won't refuse them. */
function actionsOf(buyer?: RawBuyerTrade, seller?: RawSellerTrade, recovery?: RawRecovery): Record<TradeRole, TradeAction[]> {
  const b: TradeAction[] = [];
  const s: TradeAction[] = [];
  if (buyer?.phase === "proving" && buyer.passProof.status !== "success") b.push("open_bank_proof");
  const insured = seller?.decision?.outcome === "insured";
  // Buyer.markSent: the buyer's trade is requested. Buyer.startPayment (the buyer's own bank proof, optional): requested
  // or payment_proving. Either way the USDC must be in escrow to be paid for.
  if (seller?.locked && insured && (seller.phase === "insured" || seller.phase === "payment_proving")) {
    if (buyer?.phase === "requested") b.push("buyer_sent");
    if (buyer?.phase === "requested" || buyer?.phase === "payment_proving") b.push("buyer_payment");
  }
  switch (seller?.phase) {
    case "quoting":
      s.push("set_cover");
      break;
    case "awaiting_seller_approval":
      s.push("approve_cover", "set_cover");
      break;
    case "declined":
      s.push("set_cover", "requote");
      break;
    case "insured":
    case "payment_proving":
      if (seller.locked) s.push("seller_payment");
      break;
    case "paid":
      s.push("report_hold");
      break;
    case "hold_proven":
      s.push("retry_claim");
      break;
    case "claimed":
      // Seller.repay takes any claimed trade: the seller may repay before the hold is lifted.
      if (seller.claim) s.push("repay");
      if (recovery && (recovery.phase === "letter_ready" || recovery.phase === "letter_failed")) s.push("recheck_hold", "write_off");
      break;
  }
  return { buyer: b, seller: s };
}

function timeline(buyer?: RawBuyerTrade, seller?: RawSellerTrade, recovery?: RawRecovery): TradeTimelineEntry[] {
  const parse = (who: TradeTimelineEntry["who"], notes: string[] = []) =>
    notes.map((n) => {
      const i = n.indexOf(" ");
      return { at: n.slice(0, i), who, text: n.slice(i + 1) };
    });
  return [...parse("buyer", buyer?.notes), ...parse("seller", seller?.notes), ...parse("recovery", recovery?.notes)].sort(
    (a, b) => a.at.localeCompare(b.at),
  );
}

const networkOf = (links: Record<string, string>) => /hashscan\.io\/([^/]+)\//.exec(Object.values(links)[0] ?? "")?.[1] ?? "testnet";
const txLink = (network: string, hash: string) => `https://hashscan.io/${network}/transaction/${hash}`;

function toQuote(q: RawQuoteMsg): TradeQuote {
  const key = insurerKey(q.ens);
  return {
    insurer: key,
    insurerName: nameOf(key, q.ens),
    ens: q.ens,
    account: q.insurer,
    decision: q.decision,
    group: q.group,
    offers: q.offers.map(({ coverPct, feeBps, shareBps, lockBps }) => ({ coverPct, feeBps, shareBps, lockBps })),
    expiresAt: q.expiresAt,
    reason: q.reason,
    traceHash: q.traceHash,
    signed: Boolean(q.signature),
    sequence: q.seq,
    consensusTs: q.consensusTs,
  };
}

function toDecision(d: RawDecisionMsg, quotes: TradeQuote[]): TradeDecision {
  const chosen = d.chosen.map((c) => {
    const q = quotes.find((x) => x.account === c.insurer);
    return { insurer: q?.insurer ?? null, insurerName: q?.insurerName ?? c.insurer, account: c.insurer, feeBps: c.feeBps, shareBps: c.shareBps };
  });
  return {
    outcome: d.outcome,
    coverPct: d.coverPct,
    chosen,
    weightedFeeBps: chosen.length ? chosen.reduce((s, c) => s + (c.feeBps * c.shareBps) / 10_000, 0) : undefined,
    endsAt: d.endsAt,
    payBy: d.payBy,
    reason: d.reason,
  };
}

/** The agents' trade, with the money facts from the contracts (`chain`) where they hold a policy. */
export function toTradeDetail(raw: RawTradeDetail, chain: ReadValue<ChainTrade>): TradeDetail {
  const { buyer, seller, recovery } = raw;
  const network = networkOf(raw.links);
  const quotes = raw.quotes.map(toQuote);
  const lastDecision = raw.decision.at(-1) ?? seller?.decision;
  const transactions: TradeTransaction[] = (seller?.chain ?? []).flatMap((line) => {
    const [kind, hash] = line.split(" ");
    return kind && hash ? [{ kind, hash, link: txLink(network, hash) }] : [];
  });
  const st = statusOf(buyer, seller, recovery?.phase);
  const detail: TradeDetail = {
    id: raw.tradeId,
    status: st.status,
    tone: st.tone,
    stage: st.stage,
    ...amounts(buyer, seller),
    buyerName: buyer?.buyerName,
    createdAt: createdAt(raw.tradeId, seller),
    buyerPhase: buyer?.phase,
    sellerPhase: seller?.phase,
    bankProof: buyer?.passProof && { id: buyer.passProof.id, url: buyer.passProof.url, status: buyer.passProof.status },
    buyerPaymentProof: buyer?.paymentProof,
    buyerSentAt: buyer?.sentAt ? new Date(buyer.sentAt * 1000).toISOString() : undefined,
    buyerWallet: buyer?.externalWallet,
    sellerPaymentProof: seller?.paymentProof,
    holdProof: seller?.holdProof,
    utrLast4: seller?.utr?.slice(-4),
    policyCreated: Boolean(seller?.policyCreated),
    escrowLocked: Boolean(seller?.locked),
    claim: seller?.claim && { tx: seller.claim.tx, paidUsdc: Number(seller.claim.paidMicro) / 1e6, link: txLink(network, seller.claim.tx) },
    repaid: seller?.repay && {
      tx: seller.repay.tx,
      amountUsdc: Number(seller.repay.amountMicro) / 1e6,
      at: seller.repay.at,
      link: txLink(network, seller.repay.tx),
    },
    quotes,
    decision: lastDecision && toDecision(lastDecision, quotes),
    evidence: raw.evidence.map((e) => ({
      kind: e.evidence,
      attestationHash: e.attestationHash,
      holdDate: e.holdDate,
      claimTx: e.claimTx,
      consensusTs: e.consensusTs,
    })),
    transactions,
    upiUri: raw.upiUri,
    recovery: recovery && {
      phase: recovery.phase,
      claimTx: recovery.claimTx,
      packHash: recovery.packHash,
      letterReady: !!recovery.letterReady,
      replyDeadline: recovery.replyDeadline,
      reminders: recovery.reminders,
      rechecks: recovery.rechecks ?? [],
      writeOff: recovery.writeOff,
    },
    topicLinks: raw.links,
    traces: raw.traces,
    timeline: timeline(buyer, seller, recovery),
    actions: actionsOf(buyer, seller, recovery),
    chain,
    agentsOnline: true,
    syncing: false,
  };
  return withChain(detail, chain);
}

/** One row per trade, newest first. A trade is in the buyer's list from its bank check, and the seller's once requested. */
/** Rows carry the seller's phase so the route can compare them with the contracts (`withChainStatus`). */
export function toTradeSummaries(raw: RawTradesList): (TradeSummary & { sellerPhase?: string })[] {
  const ids = new Set([...raw.buyer.map((t) => t.tradeId), ...raw.seller.map((t) => t.tradeId)]);
  return [...ids]
    .map((id) => {
      const buyer = raw.buyer.find((t) => t.tradeId === id);
      const seller = raw.seller.find((t) => t.tradeId === id);
      const st = statusOf(buyer, seller);
      return {
        id,
        status: st.status,
        tone: st.tone,
        stage: st.stage,
        waitingOn: st.waitingOn,
        ...amounts(buyer, seller),
        coverPct: seller?.decision?.coverPct,
        createdAt: createdAt(id, seller),
        sellerPhase: seller?.phase,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ---------------------------------------------------------------- the contracts' side
// The contracts own the money. Where they hold a policy, amounts, cover, fees, the escrow deadline, claims and the
// transaction list come from them; the agents add the workflow (proofs, quotes, QR, activity, actions).

/** Where the money is, in steps both sides can name. */
type MoneyStep = "none" | "pending" | "active" | "claimed" | "cancelled";

const CHAIN_STEP: Record<ChainPolicyStatus, MoneyStep> = {
  created: "pending",
  locked: "pending",
  active: "active",
  // A cover period that ended without a claim: the agents' seller stays "paid".
  closed: "active",
  claimed: "claimed",
  cancelled: "cancelled",
};

function agentsStep(stage: TradeStage, sellerPhase?: string): MoneyStep {
  switch (stage) {
    case "escrow":
    case "payment":
      return "pending";
    case "covered":
    case "hold":
      return "active";
    case "claimed":
    case "repaid":
      return "claimed";
    case "closed":
      return sellerPhase === "refunded" || sellerPhase === "expired" || sellerPhase === "cancelled" ? "cancelled" : "none";
    default:
      return "none";
  }
}

/** True when the agents and the contracts disagree on where the money is. */
function isSyncing(stage: TradeStage, sellerPhase: string | undefined, policy: ChainPolicyStatus | null): boolean {
  return agentsStep(stage, sellerPhase) !== (policy ? CHAIN_STEP[policy] : "none");
}

/** Status, tone and stage from the contracts alone, for when the agents are down. */
function chainStatusOf(c: ChainTrade): { status: string; tone: StatusTone; stage: TradeStage; sellerPhase: SellerPhase } {
  switch (c.policy!.status) {
    case "created":
      return { status: "Insured: locking the USDC", tone: "brand", stage: "escrow", sellerPhase: "insured" };
    case "locked":
      return { status: "USDC in escrow: waiting for the UPI payment", tone: "warning", stage: "payment", sellerPhase: "insured" };
    case "active":
      return { status: "Released: cover running", tone: "success", stage: "covered", sellerPhase: "paid" };
    case "closed":
      return { status: "Cover ended", tone: "neutral", stage: "closed", sellerPhase: "paid" };
    case "claimed":
      return { status: "Claim paid", tone: "success", stage: "claimed", sellerPhase: "claimed" };
    case "cancelled":
      if (c.escrow?.status === "refunded") return { status: "Refunded to the seller", tone: "neutral", stage: "closed", sellerPhase: "refunded" };
      if (c.escrow?.status === "expired") return { status: "Expired: refunded to the seller", tone: "neutral", stage: "closed", sellerPhase: "expired" };
      return { status: "Cancelled", tone: "neutral", stage: "closed", sellerPhase: "cancelled" };
  }
}

const TX_KIND: Record<string, string> = {
  policy_created: "createPolicy",
  escrow_locked: "lock",
  released: "release",
  claimed: "claim",
  cancelled: "cancel",
  refunded: "refund",
  expired: "expire",
  closed: "close",
};

function chainTransactions(c: ChainTrade): TradeTransaction[] | null {
  return c.events && c.events.map((e) => ({ kind: TX_KIND[e.kind] ?? e.kind, hash: e.hash, link: e.link }));
}

/** The decision as the policy records it: who took which share of the cover, and what it cost. */
function chainDecision(c: ChainTrade, previous?: TradeDecision): TradeDecision {
  const p = c.policy!;
  return {
    outcome: "insured",
    coverPct: p.coverPct,
    chosen: p.shares.map((s) => {
      const prev = previous?.chosen.find((x) => x.insurer !== null && x.insurer === s.insurer);
      const shareOfTrade = (p.amountUsdc * s.shareBps) / 10_000;
      return {
        insurer: s.insurer,
        insurerName: s.insurerName,
        account: prev?.account ?? s.pool,
        feeBps: shareOfTrade > 0 ? Math.round((s.feeUsdc / shareOfTrade) * 10_000) : 0,
        shareBps: s.shareBps,
      };
    }),
    weightedFeeBps: p.amountUsdc > 0 ? Math.round((p.feeUsdc / p.amountUsdc) * 10_000) : undefined,
    endsAt: p.endsAt || previous?.endsAt,
    payBy: c.escrow?.deadline || p.lockDeadline || previous?.payBy,
    reason: previous?.reason ?? "",
  };
}

/** The agents' trade with the contracts' money facts on top, and `syncing` when the two disagree. */
function withChain(t: TradeDetail, chain: ReadValue<ChainTrade>): TradeDetail {
  const c = chain.value;
  if (!c) return t;
  const transactions = chainTransactions(c) ?? t.transactions;
  if (!c.policy) return { ...t, transactions, syncing: isSyncing(t.stage, t.sellerPhase, null) };
  const p = c.policy;
  const claimEvent = c.events?.filter((e) => e.kind === "claimed").at(-1);
  return {
    ...t,
    amountUsdc: p.amountUsdc,
    amountInr: p.amountInr,
    coverHours: p.coverHours,
    policyCreated: true,
    escrowLocked: c.escrow !== null || t.escrowLocked,
    claim:
      p.claimPaidUsdc > 0
        ? {
            tx: claimEvent?.hash ?? t.claim?.tx ?? "",
            paidUsdc: p.claimPaidUsdc,
            link: claimEvent?.link ?? t.claim?.link ?? "",
          }
        : t.claim,
    decision: t.decision?.outcome === "declined" ? t.decision : chainDecision(c, t.decision),
    transactions,
    syncing: isSyncing(t.stage, t.sellerPhase, p.status),
  };
}

/**
 * A trade from the contracts alone, for when the agents can't be reached. What only the agents know is left empty;
 * the page says so where it would be. Needs a policy: before one, the trade exists only in the agents.
 */
export function chainOnlyTradeDetail(tradeId: string, chain: ChainTrade): TradeDetail {
  const p = chain.policy!;
  const st = chainStatusOf(chain);
  const claimEvent = chain.events?.filter((e) => e.kind === "claimed").at(-1);
  return {
    id: tradeId,
    status: st.status,
    tone: st.tone,
    stage: st.stage,
    amountInr: p.amountInr,
    amountUsdc: p.amountUsdc,
    coverHours: p.coverHours,
    createdAt: chain.events?.[0]?.at ?? p.createdAt,
    sellerPhase: st.sellerPhase,
    policyCreated: true,
    escrowLocked: chain.escrow !== null,
    claim:
      p.claimPaidUsdc > 0 ? { tx: claimEvent?.hash ?? "", paidUsdc: p.claimPaidUsdc, link: claimEvent?.link ?? "" } : undefined,
    quotes: [],
    decision: chainDecision(chain),
    evidence: [],
    transactions: chainTransactions(chain) ?? [],
    topicLinks: {},
    traces: {},
    timeline: [],
    actions: { buyer: [], seller: [] },
    chain: { value: chain },
    agentsOnline: false,
    syncing: false,
  };
}

/**
 * List rows checked against the contracts' events: the USDC Escrow locked replaces the agents' copy, and rows whose
 * money the contracts place elsewhere than the agents do are flagged `syncing`.
 */
export function withChainStatus(
  trades: (TradeSummary & { sellerPhase?: string })[],
  chainOf: (tradeId: string) => { status: ChainPolicyStatus; amountUsdc?: number } | undefined,
): TradeSummary[] {
  return trades.map(({ sellerPhase, ...t }) => {
    const c = chainOf(t.id);
    return { ...t, amountUsdc: c?.amountUsdc ?? t.amountUsdc, syncing: isSyncing(t.stage, sellerPhase, c?.status ?? null) };
  });
}

/** A list row from the contracts alone. */
export function chainOnlySummary(tradeId: string, chain: ChainTrade, createdAt: string): TradeSummary {
  const st = chainStatusOf(chain);
  const p = chain.policy!;
  return {
    id: tradeId,
    status: st.status,
    tone: st.tone,
    stage: st.stage,
    amountInr: p.amountInr,
    amountUsdc: p.amountUsdc,
    coverPct: p.coverPct,
    createdAt,
  };
}
