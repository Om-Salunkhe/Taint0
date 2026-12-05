"use client";

import React, { useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, Lock } from "lucide-react";
import { Modal } from "@taintzero/ui";
import type { TradeRecord } from "@taintzero/types";
import { CopyField } from "@/components/shared/CopyField";
import { QR_LOGO_SRC, QrCode } from "@/components/shared/QrCode";
import { upiPaymentUri } from "@/lib/upi";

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
              Scan with GPay, PhonePe, Paytm or any UPI app. Amount and
              reference are prefilled; keep the reference so the payment
              matches escrow.
            </p>
          </div>

          <UpiPayPanel trade={trade} />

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

/** Full-width scannable UPI request, with the same details for manual entry underneath. */
function UpiPayPanel({ trade }: { trade: TradeRecord }) {
  const [upiOpen, setUpiOpen] = useState(false);
  const uri = upiPaymentUri({
    vpa: trade.upiId,
    payeeName: trade.sellerName,
    amountInr: trade.amountInr,
    note: trade.upiReference,
  });
  const amount = `₹${trade.amountInr.toLocaleString("en-IN")}`;

  return (
    <div className="border-tint/[0.08] bg-surface-inset space-y-4 rounded-xl border p-4">
      <div className="mx-auto w-full max-w-sm">
        <a href={uri} aria-label="Open in a UPI app" className="block">
          <QrCode
            value={uri}
            logoSrc={QR_LOGO_SRC}
            label={`UPI QR to pay ${amount} to ${trade.upiId}`}
          />
        </a>
        <p className="text-success-light mt-3 flex items-center justify-center gap-1.5 text-[11px] font-medium">
          <span className="bg-success-light h-1.5 w-1.5 animate-pulse rounded-full" />
          Live · awaiting payment
        </p>
      </div>

      <dl className="divide-tint/[0.06] border-tint/[0.06] divide-y border-t text-xs">
        <div className="flex items-center justify-between gap-2 py-2.5">
          <dt className="text-muted">Amount</dt>
          <dd className="text-foreground text-sm font-semibold tabular-nums">
            {amount}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2 py-2.5">
          <dt className="text-muted">Seller UPI ID</dt>
          <dd className="min-w-0">
            <button
              type="button"
              onClick={() => setUpiOpen(true)}
              aria-haspopup="dialog"
              className="text-foreground hover:text-brand-soft decoration-tint/30 inline-flex max-w-full items-center gap-1.5 font-mono underline underline-offset-4 transition-colors"
            >
              <span className="truncate">{trade.upiId}</span>
              <ExternalLink className="text-muted h-3 w-3 shrink-0" />
            </button>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2 py-2.5">
          <dt className="text-muted">Reference</dt>
          <dd className="min-w-0">
            <CopyField value={trade.upiReference} />
          </dd>
        </div>
      </dl>

      <Modal
        isOpen={upiOpen}
        onClose={() => setUpiOpen(false)}
        title="Pay by UPI ID"
        description="Use these if you can't scan. Keep the reference in the note so the payment matches escrow."
        size="sm"
        footer={
          <a
            href={uri}
            className="bg-brand text-on-brand hover:bg-brand-hover flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors"
          >
            Open in UPI app
            <ExternalLink className="h-4 w-4" />
          </a>
        }
      >
        <dl className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <dt className="text-muted text-xs">Seller UPI ID</dt>
            <dd>
              <CopyField
                value={trade.upiId}
                className="w-full justify-between px-3 py-2 text-sm"
              />
            </dd>
          </div>
          <div className="space-y-1.5">
            <dt className="text-muted text-xs">Payee name</dt>
            <dd className="text-foreground font-medium">{trade.sellerName}</dd>
          </div>
          <div className="flex gap-4">
            <div className="flex-1 space-y-1.5">
              <dt className="text-muted text-xs">Amount</dt>
              <dd className="text-foreground font-semibold tabular-nums">
                {amount}
              </dd>
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <dt className="text-muted text-xs">Reference</dt>
              <dd>
                <CopyField value={trade.upiReference} />
              </dd>
            </div>
          </div>
        </dl>
      </Modal>
    </div>
  );
}
