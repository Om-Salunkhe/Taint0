// View helpers for the trade room: where the trade is on its path, what each agent is doing, and plain labels. They
// only read TradeDetail as the adapter built it; nothing here decides anything about the trade.

import { useEffect, useState } from "react";
import type { InsurerKey, TradeDetail, TradeQuote, TradeTimelineEntry } from "@taintzero/types";
import { bpsPct, formatInr } from "@/components/trade/create/formParts";

export const STEPS = ["Bank check", "Quotes", "Escrow", "Payment", "Cover", "Done"] as const;
export type StepState = "done" | "active" | "failed" | "upcoming";

const ENDED_AT_PAYMENT = ["refunded", "expired", "cancelled"];

/** The index of the step the trade is on, and whether it stopped there. */
export function progressOf(t: TradeDetail): { current: number; failed: boolean } {
  switch (t.stage) {
    case "bank_check":
      return { current: 0, failed: false };
    case "quoting":
    case "approval":
      return { current: 1, failed: false };
    case "escrow":
      return { current: 2, failed: false };
    case "payment":
      return { current: 3, failed: false };
    case "covered":
    case "hold":
    case "claimed":
      return { current: 4, failed: false };
    case "repaid":
      return { current: 5, failed: false };
    case "closed":
      if (t.buyerPhase === "proof_failed") return { current: 0, failed: true };
      if (t.decision?.outcome === "declined" || t.sellerPhase === "declined") return { current: 1, failed: true };
      if (ENDED_AT_PAYMENT.includes(t.sellerPhase ?? "")) return { current: 3, failed: true };
      return { current: 5, failed: false };
  }
}

export function stepState(i: number, p: { current: number; failed: boolean }): StepState {
  if (i < p.current) return "done";
  if (i > p.current) return "upcoming";
  if (p.failed) return "failed";
  return i === STEPS.length - 1 ? "done" : "active";
}

/** The state of one card from the steps it spans: done once past all of them. */
export function cardState(t: TradeDetail, from: number, to = from): Exclude<StepState, "upcoming"> {
  const p = progressOf(t);
  if (p.current > to || (p.current === to && to === STEPS.length - 1)) return "done";
  if (p.failed && p.current >= from && p.current <= to) return "failed";
  return "active";
}

// ---------------------------------------------------------------- agents

export type AgentId = "buyer" | "seller" | InsurerKey | "recovery";
export type AgentTone = "idle" | "working" | "waiting" | "success" | "danger" | "muted";

export interface AgentState {
  id: AgentId;
  name: string;
  role: string;
  label: string;
  tone: AgentTone;
  insurer?: InsurerKey;
  quote?: TradeQuote;
}

const INSURERS: { key: InsurerKey; name: string }[] = [
  { key: "sentinel", name: "Sentinel" },
  { key: "vanguard", name: "Vanguard" },
  { key: "alpha", name: "Alpha" },
];

const PAID = ["paid", "hold_proving", "hold_proven", "claimed", "repaid"];

function buyerAgent(t: TradeDetail): AgentState {
  const base = { id: "buyer" as const, name: "Buyer agent", role: "Proves the buyer's bank" };
  if (t.buyerPhase === "proof_failed") return { ...base, label: "Bank check failed", tone: "danger" };
  if (t.stage === "bank_check") return { ...base, label: "Verifying the bank", tone: "working" };
  if (PAID.includes(t.sellerPhase ?? "")) return { ...base, label: "Paid", tone: "success" };
  if (t.stage === "payment") {
    if (t.buyerPaymentProof && t.buyerPaymentProof.status !== "success") return { ...base, label: "Proving the payment", tone: "working" };
    if (t.buyerSentAt) return { ...base, label: "Payment sent", tone: "success" };
    return { ...base, label: `Pay ${formatInr(t.amountInr)}`, tone: "waiting" };
  }
  return { ...base, label: "Bank verified", tone: "success" };
}

function sellerAgent(t: TradeDetail): AgentState {
  const base = { id: "seller" as const, name: "Seller agent", role: "Buys cover, holds the USDC" };
  const phase = t.sellerPhase ?? "";
  if (t.stage === "bank_check") return { ...base, label: "Waiting for the buyer", tone: "idle" };
  if (t.buyerPhase === "proof_failed") return { ...base, label: "Not started", tone: "muted" };
  switch (t.stage) {
    case "quoting":
      return { ...base, label: "Collecting quotes", tone: "working" };
    case "approval":
      return { ...base, label: "Needs your approval", tone: "waiting" };
    case "escrow":
      return { ...base, label: "Locking the USDC", tone: "working" };
    case "payment":
      return t.sellerPaymentProof && t.sellerPaymentProof.status !== "success"
        ? { ...base, label: "Checking the bank", tone: "working" }
        : { ...base, label: "USDC in escrow", tone: "waiting" };
    case "covered":
      return { ...base, label: "Insured", tone: "success" };
    case "hold":
      return { ...base, label: phase === "hold_proving" ? "Proving the hold" : "Claiming", tone: "working" };
    case "claimed":
      return { ...base, label: "Claim paid", tone: "success" };
    case "repaid":
      return { ...base, label: "Repaid", tone: "success" };
    default:
      if (phase === "declined" || t.decision?.outcome === "declined") return { ...base, label: "Declined", tone: "danger" };
      if (phase === "refunded" || phase === "expired") return { ...base, label: "Refunded", tone: "muted" };
      if (phase === "cancelled") return { ...base, label: "Cancelled", tone: "muted" };
      return { ...base, label: "Closed", tone: "muted" };
  }
}

function insurerAgent(t: TradeDetail, key: InsurerKey, name: string): AgentState {
  const quote = t.quotes.find((q) => q.insurer === key);
  const base = { id: key, name: quote?.insurerName ?? name, role: "Insurer", insurer: key, quote };
  const chosen = t.decision?.chosen.find((c) => c.insurer === key);
  if (chosen) return { ...base, label: `Chosen · ${bpsPct(chosen.shareBps)} at ${bpsPct(chosen.feeBps)}`, tone: "success" };
  if (quote?.decision === "refuse") return { ...base, label: "Declined", tone: "danger" };
  if (quote) {
    const cheapest = Math.min(...quote.offers.map((o) => o.feeBps));
    if (t.decision) return { ...base, label: "Not chosen", tone: "muted" };
    return { ...base, label: quote.offers.length ? `Offered from ${bpsPct(cheapest)}` : "Offered", tone: "idle" };
  }
  if (t.stage === "bank_check") return { ...base, label: "Waiting", tone: "idle" };
  if (t.stage === "quoting" || t.stage === "approval") return { ...base, label: "Pricing", tone: "working" };
  return { ...base, label: "No quote", tone: "muted" };
}

const RECOVERY_LABEL: Record<NonNullable<TradeDetail["recovery"]>["phase"], [string, AgentTone]> = {
  drafting: ["Writing the letter", "working"],
  letter_ready: ["Letter ready", "waiting"],
  letter_failed: ["Letter failed", "danger"],
  hold_lifted: ["Hold lifted", "success"],
  repaid: ["Repaid", "success"],
  write_off_proposed: ["Write-off proposed", "waiting"],
};

export function agentsOf(t: TradeDetail): AgentState[] {
  const out = [buyerAgent(t), sellerAgent(t), ...INSURERS.map((i) => insurerAgent(t, i.key, i.name))];
  if (t.recovery) {
    const [label, tone] = RECOVERY_LABEL[t.recovery.phase];
    out.push({ id: "recovery", name: "Recovery agent", role: "Handles the bank hold", label, tone });
  }
  return out;
}

/** Timeline entries belong to the buyer, seller or recovery agent. */
export const TIMELINE_AGENTS: AgentId[] = ["buyer", "seller", "recovery"];
export const whoName: Record<TradeTimelineEntry["who"], string> = { buyer: "Buyer", seller: "Seller", recovery: "Recovery" };

// ---------------------------------------------------------------- labels

export const RECOVERY_PHASE: Record<NonNullable<TradeDetail["recovery"]>["phase"], string> = {
  drafting: "Writing the letter",
  letter_ready: "Letter ready",
  letter_failed: "Letter failed",
  hold_lifted: "Hold lifted",
  repaid: "Repaid",
  write_off_proposed: "Write-off proposed",
};

export const shortHash = (h: string) => (h.length > 14 ? `${h.slice(0, 6)}…${h.slice(-4)}` : h);

export const coverLength = (hours: number) =>
  hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? "" : "s"}` : `${hours} hours`;

/** "just now", "4 min ago", "2 h ago", or the date. */
export function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short" });
}

/** The current time, ticking every `ms`, for relative times. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** The payee, amount and note inside a upi://pay link. */
export function parseUpi(uri: string): { vpa?: string; name?: string; amount?: string; note?: string } {
  const q = new URLSearchParams(uri.slice(uri.indexOf("?") + 1));
  return { vpa: q.get("pa") ?? undefined, name: q.get("pn") ?? undefined, amount: q.get("am") ?? undefined, note: q.get("tn") ?? undefined };
}
