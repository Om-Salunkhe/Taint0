"use client";

import React from "react";
import { ShieldCheck } from "lucide-react";
import type { TradeRecord } from "@taintzero/types";

export interface ShieldActiveStepProps {
  trade: TradeRecord;
  isBuyerRole: boolean;
  onReportHold: () => void;
}

export function ShieldActiveStep({
  trade,
  isBuyerRole,
  onReportHold,
}: ShieldActiveStepProps) {
  const windowLabel =
    trade.coverWindow === "10m"
      ? "10 minutes (Demo)"
      : trade.coverWindow === "30d"
        ? "30 days"
        : "90 days";

  if (isBuyerRole) {
    return (
      <section className="border-success/25 bg-success/[0.06] space-y-2 rounded-2xl border p-6 shadow-xl">
        <div className="text-success-light flex items-center gap-2 text-base font-semibold">
          <ShieldCheck className="h-5 w-5" />
          <span>
            {trade.amountUsdt} {trade.tokenSymbol} sent to your wallet
          </span>
        </div>
        <p className="text-foreground-secondary text-sm">
          Trade complete. Your ₹{trade.amountInr.toLocaleString("en-IN")} UPI
          payment has been settled.
        </p>
      </section>
    );
  }

  return (
    <section className="border-success/25 bg-success/[0.06] space-y-5 rounded-2xl border p-6 shadow-xl">
      <div className="space-y-1.5">
        <div className="text-success-light flex items-center gap-2 text-base font-semibold">
          <ShieldCheck className="h-5 w-5" />
          <span>Trade Complete</span>
        </div>
        <p className="text-foreground-secondary text-sm">
          Your bank account is covered up to ₹
          {trade.amountInr.toLocaleString("en-IN")} for {windowLabel}.
        </p>
      </div>

      <div className="border-success/20 flex items-center justify-between border-t pt-4 text-xs">
        <span className="text-muted">Bank froze this payment?</span>
        <button
          type="button"
          onClick={onReportHold}
          className="text-foreground hover:text-danger-light font-medium underline underline-offset-4 transition-colors"
        >
          Report a hold
        </button>
      </div>
    </section>
  );
}
