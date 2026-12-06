import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeftRight, ArrowRight, Clock } from "lucide-react";
import type { TradeAction, TradeDetail, TradeRole } from "@taintzero/types";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";
import { CopyField } from "@/components/shared/CopyField";
import { ToneTag } from "@/components/shared/StatusTag";
import { EASE, Segmented, formatInr } from "@/components/trade/create/formParts";
import { ago, coverLength, useNow } from "./tradeView";

/** The next step a person must take, in the order that matters most. Optional actions (report a hold) aren't listed. */
const NEXT: { action: TradeAction; text: (t: TradeDetail) => string }[] = [
  { action: "open_bank_proof", text: () => "Verify your bank" },
  { action: "approve_cover", text: () => "Approve the cover" },
  { action: "buyer_sent", text: (t) => `Pay ${formatInr(t.amountInr)} by UPI` },
  { action: "seller_payment", text: () => "Check your bank for the payment" },
  { action: "retry_claim", text: () => "Retry the payout" },
  { action: "repay", text: () => "Repay the claim" },
];

function nextStep(t: TradeDetail, role: TradeRole): { mine: boolean; text: string } | null {
  for (const r of [role, role === "seller" ? "buyer" : "seller"] as const) {
    const n = NEXT.find((x) => t.actions[r].includes(x.action));
    if (n) return r === role ? { mine: true, text: n.text(t) } : { mine: false, text: `Waiting on the ${r}: ${n.text(t).toLowerCase()}` };
  }
  return null;
}

export function TradeHeader({
  trade,
  role,
  onRole,
}: {
  trade: TradeDetail;
  role: TradeRole;
  onRole: (r: TradeRole) => void;
}) {
  const now = useNow();
  const next = nextStep(trade, role);

  return (
    <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <CopyField value={trade.id} className="!text-sm" />
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={trade.status}
              initial={{ opacity: 0, filter: "blur(4px)", y: 4 }}
              animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
              exit={{ opacity: 0, filter: "blur(4px)", y: -4 }}
              transition={{ duration: 0.25, ease: EASE }}
            >
              <ToneTag tone={trade.tone}>{trade.status}</ToneTag>
            </motion.span>
          </AnimatePresence>
          {trade.syncing && (
            <span title="The agents and the contracts don't agree yet, usually because a transaction is still confirming.">
              <ToneTag tone="brand">Confirming on-chain…</ToneTag>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-foreground font-mono text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">
            <AnimatedNumber value={trade.amountUsdc} decimals={2} duration={0.8} />
            <span className="text-muted ml-1.5 text-base font-medium">USDC</span>
          </span>
          <ArrowLeftRight className="text-subtle h-4 w-4 self-center" />
          <span className="text-foreground-secondary font-mono text-xl tabular-nums sm:text-2xl">
            <AnimatedNumber value={trade.amountInr} prefix="₹" decimals={0} duration={0.8} />
          </span>
        </div>

        <p className="text-muted flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span>{coverLength(trade.coverHours)} of cover</span>
          <span className="flex items-center gap-1">
            <Clock className="h-3 w-3" /> Opened {ago(trade.createdAt, now)}
          </span>
          {trade.chain.error && <span className="text-warning-light">Amounts from the agents: the contracts couldn&apos;t be read</span>}
        </p>
      </div>

      <div className="w-full space-y-2 lg:w-64">
        <Segmented<TradeRole>
          ariaLabel="View as"
          layoutId="trade-role"
          value={role}
          onChange={onRole}
          options={[
            { value: "seller", label: "Seller view" },
            { value: "buyer", label: "Buyer view" },
          ]}
        />
        <AnimatePresence mode="wait" initial={false}>
          {next && (
            <motion.p
              key={`${role}-${next.text}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE }}
              className={`flex items-center gap-1.5 text-xs lg:justify-end ${next.mine ? "text-brand font-semibold" : "text-warning-light"}`}
            >
              {next.mine && <ArrowRight className="h-3.5 w-3.5" />}
              {next.text}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
