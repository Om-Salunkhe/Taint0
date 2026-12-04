"use client";

import React, { useState } from "react";
import { Check, CheckCircle2, Copy, Loader2, Lock } from "lucide-react";
import { toast } from "@taintzero/ui";
import type { TradeRecord } from "@taintzero/types";

export interface EscrowSettlementStepProps {
  trade: TradeRecord;
  isBuyerRole: boolean;
  isPending: boolean;
  onConfirmUpi: () => void;
  onReleaseEscrow: () => void;
}

export function EscrowSettlementStep({
  trade,
  isBuyerRole,
  isPending,
  onConfirmUpi,
  onReleaseEscrow,
}: EscrowSettlementStepProps) {
  const [copiedUpi, setCopiedUpi] = useState(false);

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(trade.upiId);
      setCopiedUpi(true);
      toast.success("UPI ID copied");
      setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      toast.error("Could not copy UPI ID");
    }
  };

  if (!trade.upiPaid) {
    if (isBuyerRole) {
      return (
        <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-6 shadow-xl">
          <div className="space-y-1.5">
            <div className="text-success-light flex items-center gap-2 text-xs font-semibold">
              <Lock className="h-3.5 w-3.5" />
              <span>
                {trade.amountUsdt} {trade.tokenSymbol} locked in escrow
              </span>
            </div>
            <h2 className="text-foreground text-xl font-semibold tabular-nums">
              Pay ₹{trade.amountInr.toLocaleString("en-IN")} via UPI
            </h2>
            <p className="text-muted text-sm">
              Send the exact rupee amount to the seller&apos;s UPI ID, then
              confirm your payment below.
            </p>
          </div>

          <div className="border-tint/[0.08] bg-surface-inset space-y-3 rounded-xl border p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Seller UPI ID</span>
              <div className="flex items-center gap-2">
                <span className="text-foreground font-mono text-sm font-semibold">
                  {trade.upiId}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyUpi();
                  }}
                  className="border-tint/[0.12] bg-tint/[0.05] text-foreground hover:bg-tint/[0.1] inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px]"
                >
                  {copiedUpi ? (
                    <Check className="text-success-light h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedUpi ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>

            <div className="border-tint/[0.06] flex items-center justify-between border-t pt-2.5">
              <span className="text-muted">Payment note</span>
              <span className="text-foreground font-mono">
                {trade.upiReference}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={isPending}
            onClick={onConfirmUpi}
            className="bg-brand text-on-brand hover:bg-brand-hover flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Verifying UPI payment...</span>
              </>
            ) : (
              <span>I&apos;ve Paid — Verify UPI</span>
            )}
          </button>
        </section>
      );
    }

    return (
      <section className="border-tint/[0.08] bg-surface space-y-4 rounded-2xl border p-6 shadow-xl">
        <div className="text-success-light flex items-center gap-2 text-xs font-semibold">
          <Lock className="h-4 w-4" />
          <span>
            {trade.amountUsdt} {trade.tokenSymbol} locked in escrow
          </span>
        </div>

        <h2 className="text-foreground text-lg font-semibold tabular-nums">
          Waiting for buyer to send ₹{trade.amountInr.toLocaleString("en-IN")}{" "}
          via UPI
        </h2>

        <p className="text-muted text-sm">
          Once the buyer&apos;s UPI receipt is verified against{" "}
          <span className="text-foreground font-mono">{trade.upiId}</span>, you
          can release the crypto.
        </p>

        <div className="border-tint/[0.06] text-muted flex items-center gap-2.5 border-t pt-4 text-xs">
          <span className="bg-warning-light h-2 w-2 animate-pulse rounded-full" />
          <span>Awaiting verified UPI receipt...</span>
        </div>
      </section>
    );
  }

  if (isBuyerRole) {
    return (
      <section className="border-tint/[0.08] bg-surface space-y-4 rounded-2xl border p-6 shadow-xl">
        <div className="text-success-light flex items-center gap-2 text-sm font-semibold">
          <CheckCircle2 className="h-4 w-4" />
          <span>
            ₹{trade.amountInr.toLocaleString("en-IN")} UPI receipt verified (UTR{" "}
            {trade.utrMasked ?? "••••8901"})
          </span>
        </div>
        <p className="text-muted text-sm">
          Waiting for seller to release {trade.amountUsdt} {trade.tokenSymbol}{" "}
          to your wallet.
        </p>
      </section>
    );
  }

  return (
    <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-6 shadow-xl">
      <div className="space-y-1.5">
        <div className="text-success-light flex items-center gap-2 text-xs font-semibold">
          <CheckCircle2 className="h-4 w-4" />
          <span>
            ₹{trade.amountInr.toLocaleString("en-IN")} UPI receipt verified (UTR{" "}
            {trade.utrMasked ?? "••••8901"})
          </span>
        </div>
        <h2 className="text-foreground text-lg font-semibold">
          Payment confirmed — release escrow
        </h2>
        <p className="text-muted text-sm">
          Your freeze cover remains active for {trade.coverWindow} after
          release.
        </p>
      </div>

      <button
        type="button"
        disabled={isPending}
        onClick={onReleaseEscrow}
        className="bg-success-emphasis text-on-brand hover:bg-success flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-50"
      >
        {isPending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Releasing {trade.tokenSymbol}...</span>
          </>
        ) : (
          <span>
            Release {trade.amountUsdt} {trade.tokenSymbol}
          </span>
        )}
      </button>
    </section>
  );
}
