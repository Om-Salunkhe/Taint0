// What each route's share image says. Static routes use the agents' settings file (read at build time, as the landing
// page does); /pool and /trades/[id] are filled from the contracts and the agents when the image is requested.

import type { PoolOverviewResponse, TradeDetail } from "@taintzero/types";
import { LANDING_FACTS, LANDING_INSURERS } from "@/lib/marketing/landing";
import { fmtInr, fmtPct, fmtUsdc, type OgCard, type OgRow, type Tone } from "./ticket";

const F = LANDING_FACTS;
const INSURER_NAMES = LANDING_INSURERS.map((i) => i.name).join(" · ");
const TIERS = F.coverTiers.join(" · ");

const PROTECTED: OgRow[] = [
  { icon: "users", label: "Insurers", value: INSURER_NAMES },
  { icon: "lock", label: "Escrow", value: "USDC on Hedera" },
];

export const LANDING_CARD: OgCard = {
  eyebrow: "P2P freeze cover",
  title: "Sell USDC for rupees without the freeze risk",
  subtitle: `${F.insurers} AI insurers price every trade in ${F.quoteWindowSeconds} s.`,
  chips: [{ label: "Hedera testnet", tone: "brand" }, { label: "UPI" }, { label: "Reclaim bank proofs" }],
  ticket: {
    kind: "Sell order",
    badge: `Cover · ${F.coverDays} days`,
    eyebrow: "Cover levels",
    amount: `${TIERS}%`,
    sub: ["of the trade, paid on a bank hold", `fee up to ${F.maxFeePct}%`],
    rows: [
      { icon: "clock", label: "Quotes in", value: `${F.quoteWindowSeconds} s` },
      { icon: "bolt", label: "Payment window", value: `${F.paymentWindowMinutes} min` },
      { icon: "shield", label: "Cover period", value: `${F.coverDays} days` },
    ],
    protectedRows: PROTECTED,
  },
};

export const NEW_TRADE_CARD: OgCard = {
  eyebrow: "New trade",
  title: "Open a protected trade",
  subtitle: "Lock the USDC in escrow, get the buyer's bank proved, and take the cheapest cover.",
  chips: [{ label: "Sell order", tone: "brand" }, { label: "Buy listing" }],
  ticket: {
    kind: "Sell order",
    badge: `Cover · ${F.coverDays} days`,
    eyebrow: "Seller wants to protect",
    amount: "USDC → INR",
    unit: "USDC",
    sub: ["Paid by UPI to your own ID", `cover ${TIERS}%`],
    rows: [
      { icon: "check", label: "Buyer's bank", value: "Proved on Reclaim" },
      { icon: "clock", label: "Quotes in", value: `${F.quoteWindowSeconds} s` },
      { icon: "coins", label: "Fee cap", value: `${F.maxFeePct}%` },
    ],
    protectedRows: PROTECTED,
  },
};

export const TRADES_CARD: OgCard = {
  eyebrow: "Trades & claims",
  title: "Every trade, step by step",
  subtitle: "Bank checks, signed quotes, escrow, UPI proofs and claims.",
  chips: [{ label: "Live", tone: "success" }, { label: "On-chain escrow" }],
  ticket: {
    kind: "Trade room",
    kindIcon: "chart",
    badge: "Live",
    eyebrow: "From bank check to claim",
    amount: "5 steps",
    sub: ["Each one proved or signed", "on Hedera"],
    rows: [
      { icon: "check", label: "Bank check", value: "Reclaim proof" },
      { icon: "shield", label: "Cover", value: "Signed quotes" },
      { icon: "bolt", label: "Payment", value: "UPI, both sides prove" },
    ],
    protectedRows: [
      { icon: "lock", label: "Escrow", value: "Released on matching proofs" },
      { icon: "coins", label: "Claim", value: "Paid on a bank hold" },
    ],
  },
};

const insurerRows: OgRow[] = LANDING_INSURERS.map((i) => ({
  icon: "shield",
  label: i.name,
  value: `${i.style} · groups ${i.groupKeys.join("")}`,
}));

export const AGENTS_CARD: OgCard = {
  eyebrow: "Insurer console",
  title: "Three insurers, one trade",
  subtitle: "Their pools, quotes, approvals and x402 payments, live from the agents and Hedera.",
  chips: LANDING_INSURERS.map((i) => ({ label: i.name, tone: "brand" as Tone })),
  ticket: {
    kind: "Quotes topic",
    kindIcon: "chart",
    badge: `${F.quoteWindowSeconds} s window`,
    eyebrow: "Competing for every trade",
    amount: `${F.insurers} insurers`,
    sub: ["Signed EIP-712 offers", `cover ${TIERS}%`],
    rows: insurerRows,
    protectedRows: [
      { icon: "lock", label: "Pools", value: "InsurancePool × 3" },
      { icon: "coins", label: "Fraud check", value: "Sold over x402" },
    ],
  },
};

export const AGENT_INFO_CARD: OgCard = {
  eyebrow: "How the agents work",
  title: "Who does what in a trade",
  subtitle: "A formula sets the price, the model moves it inside a band, and code checks every offer.",
  chips: [{ label: "Buyer's agent" }, { label: "Seller's agent" }, { label: "Recovery agent" }],
  ticket: {
    kind: "Insurers",
    kindIcon: "users",
    badge: "Guardrails",
    eyebrow: "Price band per insurer",
    amount: LANDING_INSURERS.map((i) => `±${i.bandPct}%`).join(" · "),
    sub: [INSURER_NAMES],
    rows: LANDING_INSURERS.map((i) => ({ icon: "shield", label: i.name, value: `stops at ${i.stopLinePct}% used` })),
    protectedRows: [
      { icon: "lock", label: "Payouts", value: "PolicyManager.claim only" },
      { icon: "check", label: "Offers", value: "Checked before signing" },
    ],
  },
};

// ---------------------------------------------------------------- live: pools

export function poolCard(p: PoolOverviewResponse | null): OgCard {
  const base = {
    eyebrow: "Insurer pools",
    title: "The money behind the cover",
    chips: [{ label: "Read from the contracts", tone: "brand" as Tone }, { label: `Hedera ${p?.network ?? "testnet"}` }],
  };
  if (!p) {
    return {
      ...base,
      subtitle: "Balances, cover promised, caps, fees and claims of the three pool contracts.",
      ticket: {
        kind: "Pools",
        kindIcon: "coins",
        eyebrow: "Pool balances",
        amount: "Live on Hedera",
        rows: LANDING_INSURERS.map((i) => ({ icon: "shield", label: i.name, value: `stops at ${i.stopLinePct}%` })),
      },
    };
  }
  const t = p.totals;
  return {
    ...base,
    subtitle: `${fmtUsdc(t.promisedUsdc)} USDC of cover promised across ${p.insurers.length} pools.`,
    ticket: {
      kind: "Pools",
      kindIcon: "coins",
      badge: `${fmtPct(t.utilizationPct)} used`,
      eyebrow: "Total in the pools",
      amount: fmtUsdc(t.balanceUsdc),
      unit: "USDC",
      sub: [`${fmtUsdc(t.promisedUsdc)} promised`, t.activePolicies !== null ? `${t.activePolicies} active policies` : undefined],
      rows: p.insurers.map((r) => ({
        icon: "shield",
        label: r.name,
        value: r.pool ? `${fmtUsdc(r.pool.balanceUsdc)} · ${fmtPct(r.pool.utilizationPct)}` : "unreadable",
        tone: r.pool ? undefined : "warning",
      })),
      protectedRows: [
        { icon: "coins", label: "Fees earned", value: t.feesEarnedUsdc !== null ? `${fmtUsdc(t.feesEarnedUsdc)} USDC` : "agents offline" },
        { icon: "check", label: "Claims paid", value: t.claimsPaidUsdc !== null ? `${fmtUsdc(t.claimsPaidUsdc)} USDC` : "agents offline" },
      ],
    },
  };
}

// ---------------------------------------------------------------- live: one trade

const STAGE: Record<TradeDetail["stage"], string> = {
  bank_check: "Bank check",
  quoting: "Quoting",
  approval: "Seller approval",
  escrow: "Escrow",
  payment: "UPI payment",
  covered: "Covered",
  hold: "Bank hold",
  claimed: "Claim paid",
  repaid: "Repaid",
  closed: "Closed",
};

const shortId = (id: string) => (id.length > 14 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id);

function coverLength(hours: number) {
  return hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? "" : "s"}` : `${hours} h`;
}

/** No buyer name, UPI ID or UTR: only what the trade room shows anyone with the link. */
export function tradeCard(id: string, t: TradeDetail | null): OgCard {
  if (!t) {
    return {
      eyebrow: "Trade room",
      title: "Protected trade",
      subtitle: "One trade, step by step: bank check, quotes, escrow, payment and any claim.",
      chips: id ? [{ label: shortId(id), tone: "brand" }] : [{ label: "Protected trade", tone: "brand" }],
      ticket: {
        kind: "Sell order",
        badge: id ? shortId(id) : undefined,
        eyebrow: "Protected trade",
        amount: "Taint Zero",
        rows: [
          { icon: "check", label: "Bank check", value: "Reclaim proof" },
          { icon: "lock", label: "Escrow", value: "USDC on Hedera" },
          { icon: "bolt", label: "Payment", value: "UPI" },
        ],
      },
    };
  }

  const d = t.decision;
  const insured = d?.outcome === "insured";
  const rate = t.amountUsdc > 0 ? t.amountInr / t.amountUsdc : 0;
  const coverPct = d?.coverPct;

  const rows: OgRow[] = [
    { icon: "chart", label: "Stage", value: STAGE[t.stage] ?? t.status, tone: t.tone },
    { icon: "clock", label: "Cover period", value: coverLength(t.coverHours) },
  ];
  if (t.claim) rows.push({ icon: "coins", label: "Claim paid", value: `${fmtUsdc(t.claim.paidUsdc)} USDC`, tone: "danger" });
  else if (d?.weightedFeeBps !== undefined) rows.push({ icon: "coins", label: "Cover fee", value: fmtPct(d.weightedFeeBps / 100) });
  else rows.push({ icon: "check", label: "Escrow", value: t.escrowLocked ? "Locked" : "Not locked yet" });

  const protectedRows: OgRow[] = insured
    ? d!.chosen.slice(0, 2).map((c) => ({
        icon: "shield",
        label: c.insurerName,
        value: `${fmtPct(c.shareBps / 100)} share · ${fmtPct(c.feeBps / 100)} fee`,
      }))
    : [
        {
          icon: "shield",
          label: "Insurers",
          value: d?.outcome === "declined" ? "Declined" : t.quotes.length > 0 ? `${t.quotes.length} quotes in` : "Waiting to quote",
          tone: d?.outcome === "declined" ? "danger" : undefined,
        },
      ];

  return {
    eyebrow: "Protected trade",
    title: `${fmtUsdc(t.amountUsdc)} USDC for ${fmtInr(t.amountInr)}`,
    subtitle: insured
      ? `Covered at ${coverPct ?? 100}% by ${d!.chosen.map((c) => c.insurerName).join(", ")}.`
      : "A protected P2P trade on Taint Zero.",
    chips: [
      { label: shortId(t.id), tone: "brand" },
      { label: t.status, tone: t.tone },
    ],
    ticket: {
      kind: "Sell order",
      badge: coverPct ? `Cover · ${coverPct}%` : `Cover · ${coverLength(t.coverHours)}`,
      eyebrow: "Seller protects",
      amount: fmtUsdc(t.amountUsdc),
      unit: "USDC",
      sub: [fmtInr(t.amountInr), rate > 0 ? `@ ${rate.toFixed(2)}` : undefined],
      rows,
      protectedRows,
    },
  };
}
