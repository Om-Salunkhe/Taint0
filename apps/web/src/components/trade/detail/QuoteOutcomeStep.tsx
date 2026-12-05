"use client";

import React from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { Link } from "@taintzero/ui";
import type { TradeCoverTerms, TradeRecord } from "@taintzero/types";
import { underwriterTier } from "@/lib/pricing/cover";
import { useTradeBuilderConfig } from "@/lib/queries/config";

export interface QuoteOutcomeStepProps {
  trade: TradeRecord;
  isBuyerRole: boolean;
  isPending: boolean;
  onLockEscrow: () => void;
  onCloseTrade: () => void;
}

export function QuoteOutcomeStep({
  trade,
  isBuyerRole,
  isPending,
  onLockEscrow,
  onCloseTrade,
}: QuoteOutcomeStepProps) {
  if (trade.status === "Blocked" || trade.status === "Cancelled") {
    return (
      <section className="border-danger/30 bg-danger/[0.05] space-y-4 rounded-2xl border p-6 shadow-xl">
        <div className="text-danger-light flex items-center gap-2.5 text-base font-semibold">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <span>Trade Blocked — High Freeze Risk</span>
        </div>

        <p className="text-foreground-secondary text-sm leading-relaxed">
          {trade.blockReason ??
            "Buyer's account shows suspicious burst activity after dormancy. Cover refused to protect your bank account."}
        </p>

        {trade.status === "Blocked" && !isBuyerRole ? (
          <button
            type="button"
            disabled={isPending}
            onClick={onCloseTrade}
            className="border-danger/40 bg-danger/15 text-danger-light hover:bg-danger/25 flex h-11 w-full items-center justify-center rounded-xl border px-4 text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {isPending ? "Closing..." : "Close Trade"}
          </button>
        ) : (
          <Link
            href="/trades"
            animated={false}
            className="border-tint/[0.12] bg-tint/[0.05] text-foreground hover:bg-tint/[0.1] inline-flex h-10 items-center justify-center rounded-xl border px-4 text-xs font-medium"
          >
            Back to My Trades
          </Link>
        )}
      </section>
    );
  }

  if (trade.status === "Pending Approval") {
    return (
      <section className="border-warning/30 bg-warning/[0.05] space-y-4 rounded-2xl border p-6 shadow-xl">
        <div className="text-warning-light flex items-center gap-2.5 text-base font-semibold">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>Pending Underwriter Approval</span>
        </div>

        <p className="text-foreground-secondary text-sm leading-relaxed">
          Trades over ₹2,00,000 require a human risk review before cover
          activates.
        </p>

        <div className="border-warning/20 text-muted flex items-center justify-between border-t pt-3 text-xs">
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            <span>Awaiting risk desk sign-off</span>
          </span>
          <Link
            href="/agents"
            animated={false}
            className="text-warning-light hover:underline"
          >
            Open Firm Console →
          </Link>
        </div>
      </section>
    );
  }

  const feeInr = trade.quoteFeeInr ?? 40;
  const feePct = trade.quoteFeePct ?? 0.44;

  return (
    <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-6 shadow-xl">
      <div className="space-y-1.5">
        <div className="text-success-light flex items-center gap-2 text-xs font-semibold">
          <CheckCircle2 className="h-4 w-4" />
          <span>
            Buyer Verified ·{" "}
            {trade.quoteSummary ?? "Established salaried account"}
          </span>
        </div>

        <h2 className="text-foreground text-xl font-semibold tabular-nums">
          Freeze Cover Fee: ₹{feeInr.toLocaleString("en-IN")} ({feePct}%)
        </h2>

        <p className="text-muted text-sm tabular-nums">
          You receive ₹{trade.amountInr.toLocaleString("en-IN")} · Covered up to
          ₹{trade.amountInr.toLocaleString("en-IN")}
        </p>
        {trade.cover && <CoverTermsLine trade={trade} cover={trade.cover} />}
      </div>

      {isBuyerRole ? (
        <div className="border-tint/[0.06] text-muted flex items-center gap-2.5 border-t pt-4 text-xs">
          <span className="bg-brand h-2 w-2 animate-pulse rounded-full" />
          <span>
            Waiting for seller to lock {trade.amountUsdt} {trade.tokenSymbol}...
          </span>
        </div>
      ) : (
        <button
          type="button"
          disabled={isPending}
          onClick={onLockEscrow}
          className="bg-brand text-on-brand hover:bg-brand-hover flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-50"
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Activating cover & locking escrow...</span>
            </>
          ) : (
            <>
              <span>
                Lock {trade.amountUsdt} {trade.tokenSymbol} & Activate Cover
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </>
          )}
        </button>
      )}
    </section>
  );
}

function CoverTermsLine({
  trade,
  cover,
}: {
  trade: TradeRecord;
  cover: TradeCoverTerms;
}) {
  const { data: config } = useTradeBuilderConfig();
  const { min, max } = cover.buyerLockPct;
  const underwriterName =
    (config && underwriterTier(config.pricing, cover.underwriter)?.name) ??
    cover.underwriter;
  return (
    <p className="text-muted text-xs tabular-nums">
      {underwriterName} · {cover.premiumCrypto} {trade.tokenSymbol} premium{" "}
      {cover.premiumSource === "deduct"
        ? "deducted from the sale"
        : "paid from your wallet"}{" "}
      · buyer lock {min === max ? `${min}%` : `${min}–${max}%`} for{" "}
      {trade.coverWindow}
    </p>
  );
}
