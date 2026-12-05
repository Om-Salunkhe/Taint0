"use client";

import React from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import type { TradeRecord } from "@taintzero/types";

export interface BankCheckStepProps {
  trade: TradeRecord;
  isPending: boolean;
  onVerifyBank: (passportCode: string) => void;
}

/** Buyer view of an open order: prove the bank account privately to unlock escrow. */
export function BankCheckStep({
  trade,
  isPending,
  onVerifyBank,
}: BankCheckStepProps) {
  return (
    <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-6 shadow-xl">
      <div className="space-y-2">
        <div className="text-brand-muted flex items-center gap-2 text-xs font-semibold">
          <ShieldCheck className="h-4 w-4" />
          <span>Private Bank Verification</span>
        </div>
        <h2 className="text-foreground text-lg font-semibold">
          Buying {trade.amountUsdt} {trade.tokenSymbol} for ₹
          {trade.amountInr.toLocaleString("en-IN")}
        </h2>
        <p className="text-muted text-sm leading-relaxed">
          Verify your bank account in 60 seconds. Your balance and transactions
          stay completely private.
        </p>
      </div>

      <button
        type="button"
        disabled={isPending}
        onClick={() => onVerifyBank("ZKTLS-HDFC-9941")}
        className="bg-brand text-on-brand hover:bg-brand-hover flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-50"
      >
        {isPending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Verifying bank account...</span>
          </>
        ) : (
          <span>Verify Bank Account</span>
        )}
      </button>
    </section>
  );
}
