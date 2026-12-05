"use client";

import React from "react";
import { BadgeCheck, Bot, Loader2, Share2 } from "lucide-react";
import { Tag } from "@taintzero/ui";
import type { MatchedBuyer, TradeRecord } from "@taintzero/types";
import { CopyField } from "@/components/shared/CopyField";

export interface MatchedBuyersStepProps {
  trade: TradeRecord;
  matches: MatchedBuyer[];
  isPending: boolean;
  /** Picks a buyer; their bank proof is re-checked and the trade moves to Lock Escrow. */
  onAccept: (match: MatchedBuyer) => void;
}

const GROUP_TONE: Record<MatchedBuyer["riskGroup"], "success" | "brand" | "warning"> = {
  Salaried: "success",
  Settled: "brand",
  Thin: "warning",
};

/** Seller view of an open order: agent-matched buyers, plus a link to share elsewhere. */
export function MatchedBuyersStep({
  trade,
  matches,
  isPending,
  onAccept,
}: MatchedBuyersStepProps) {
  const isSellOrder = trade.side !== "buy";

  return (
    <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-6 shadow-xl">
      <div className="space-y-1.5">
        <div className="text-brand-muted flex items-center gap-2 text-xs font-semibold">
          <Bot className="h-4 w-4" />
          <span>Matching agent</span>
        </div>
        <h2 className="text-foreground text-lg font-semibold">
          {isSellOrder ? "Pick a verified buyer" : "Waiting for the buyer"}
        </h2>
        <p className="text-muted text-sm">
          {isSellOrder
            ? "Every buyer below proved their bank account with zkTLS. Accept one and escrow is next."
            : "The buyer verifies their bank account, then you lock escrow."}
        </p>
      </div>

      {isSellOrder && (
        <ul className="space-y-2" aria-label="AI-matched buyers">
          {matches.length === 0 && (
            <li className="border-tint/[0.08] text-muted flex items-center gap-2.5 rounded-xl border border-dashed px-4 py-4 text-xs">
              <span className="bg-warning-light h-2 w-2 animate-pulse rounded-full" />
              Scanning for verified buyers… share the link below meanwhile.
            </li>
          )}
          {matches.map((m) => (
            <li
              key={m.listingId}
              className="border-tint/[0.08] bg-surface-inset flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-foreground text-sm font-semibold">
                    {m.displayName}
                  </span>
                  <Tag variant={GROUP_TONE[m.riskGroup]}>{m.riskGroup}</Tag>
                </div>
                <p className="text-muted flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                  <span className="text-success-light inline-flex items-center gap-1">
                    <BadgeCheck className="h-3 w-3" />
                    zkTLS · {m.bank}
                  </span>
                  <span>verified {m.verifiedAgo}</span>
                  <span className="tabular-nums">
                    up to ₹{m.maxInr.toLocaleString("en-IN")}
                  </span>
                  <span className="tabular-nums">
                    ~{m.indicativeFeePct}% cover
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={isPending}
                onClick={() => onAccept(m)}
                className="bg-brand text-on-brand hover:bg-brand-hover inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Accept
              </button>
            </li>
          ))}
        </ul>
      )}

      <ShareOrder tradeId={trade.id} />
    </section>
  );
}

function ShareOrder({ tradeId }: { tradeId: string }) {
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/trades/${tradeId}`
      : `/trades/${tradeId}`;

  return (
    <div className="border-tint/[0.06] space-y-2 border-t pt-4">
      <div className="text-foreground-muted flex items-center gap-1.5 text-xs font-medium">
        <Share2 className="h-3.5 w-3.5" />
        <span>Or share in your own groups</span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
        <div className="border-tint/[0.1] bg-surface-inset flex min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2">
          <span className="text-muted shrink-0 text-[11px]">Link</span>
          <CopyField value={shareUrl} displayValue={`/trades/${tradeId}`} />
        </div>
        <div className="border-tint/[0.1] bg-surface-inset flex items-center justify-between gap-2 rounded-xl border px-3 py-2">
          <span className="text-muted text-[11px]">ID</span>
          <CopyField value={tradeId} />
        </div>
      </div>
    </div>
  );
}
