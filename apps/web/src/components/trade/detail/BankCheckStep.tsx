"use client";

import React, { useState } from "react";
import { Check, Copy, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "@taintzero/ui";
import type { TradeRecord } from "@taintzero/types";

export interface BankCheckStepProps {
  trade: TradeRecord;
  isBuyerRole: boolean;
  isPending: boolean;
  onVerifyBank: (passportCode: string) => void;
}

export function BankCheckStep({
  trade,
  isBuyerRole,
  isPending,
  onVerifyBank,
}: BankCheckStepProps) {
  const [copied, setCopied] = useState(false);

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/trades/${trade.id}`
      : `/trades/${trade.id}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success("Buyer link copied");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy link");
    }
  };

  if (isBuyerRole) {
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
            Verify your bank account in 60 seconds. Your balance and
            transactions stay completely private.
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

  return (
    <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-6 shadow-xl">
      <div className="space-y-1.5">
        <h2 className="text-foreground text-lg font-semibold">
          Share this link with your buyer
        </h2>
        <p className="text-muted text-sm">
          Once the buyer verifies their bank account, you&apos;ll see the
          instant freeze cover quote.
        </p>
      </div>

      <div className="border-tint/[0.1] bg-surface-inset flex items-center justify-between gap-3 rounded-xl border px-4 py-3">
        <span className="text-foreground truncate font-mono text-xs sm:text-sm">
          {shareUrl}
        </span>
        <button
          type="button"
          onClick={() => {
            void handleCopyLink();
          }}
          className="border-tint/[0.12] bg-tint/[0.05] text-foreground hover:bg-tint/[0.1] inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
        >
          {copied ? (
            <>
              <Check className="text-success-light h-3.5 w-3.5" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      <div className="border-tint/[0.06] text-muted flex items-center gap-2.5 border-t pt-4 text-xs">
        <span className="bg-warning-light h-2 w-2 animate-pulse rounded-full" />
        <span>Waiting for buyer to verify bank account...</span>
      </div>
    </section>
  );
}
