"use client";

import React, { useState } from "react";
import { Download, Loader2, ShieldCheck } from "lucide-react";
import type { ClaimRecord, TradeRecord } from "@taintzero/types";

export interface ClaimAndDisputeStepProps {
  trade: TradeRecord;
  claim: ClaimRecord | null;
  isPending: boolean;
  onVerifyHold: (holdId: string) => void;
  onCancelReport?: () => void;
}

function downloadDisputeLetter(trade: TradeRecord, claim: ClaimRecord | null) {
  const holdId = claim?.holdId ?? trade.holdId ?? "HOLD-HDFC-882109";
  const amount = (claim?.payoutInr ?? trade.amountInr).toLocaleString("en-IN");
  const lines = [
    "TAINT ZERO — BANK LIEN CONTESTATION & SUBROGATION NOTICE",
    "========================================================",
    "",
    `Date: ${new Date().toISOString().slice(0, 10)}`,
    `Trade Reference: ${trade.id}`,
    `Bank Hold / Lien ID: ${holdId}`,
    `Disputed UPI Reference (UTR): ${trade.upiReference}`,
    `Covered Amount: INR ${amount}`,
    `Seller UPI Account: ${trade.upiId}`,
    "",
    "To: The Branch Manager / Nodal Cybercell Officer,",
    "",
    `This notice accompanies a verified subrogation claim under the 20-day RBI dispute window for the lien placed on ${trade.upiReference} (Hold Reference: ${holdId}).`,
    "",
    "1. Underlying Transaction Provenance:",
    `   - Counterparty verified via zero-knowledge TLS bank attestation prior to settlement.`,
    `   - Crypto escrow (${trade.amountUsdt} ${trade.tokenSymbol}) was locked and released strictly against matching UTR ${trade.upiReference}.`,
    "",
    "2. Upfront Seller Settlement & Subrogation:",
    `   - Seller has been reimbursed INR ${amount} upfront by Taint Zero Recovery Desk.`,
    "   - Under the RBI 20-day reply window, please treat this dossier as formal contestation evidence to lift the freeze or route cleared funds.",
    "",
    `Cryptographic Evidence Hash: ${claim?.evidenceHash ?? "0xfe89a024cb5110aa"}`,
  ];

  const blob = new Blob([lines.join("\n")], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `TaintZero-Dispute-${trade.id}.txt`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function ClaimAndDisputeStep({
  trade,
  claim,
  isPending,
  onVerifyHold,
  onCancelReport,
}: ClaimAndDisputeStepProps) {
  const [holdId, setHoldId] = useState(trade.holdId ?? "HOLD-HDFC-882109");

  if (trade.status === "Claim Paid" || claim) {
    const payoutInr = claim?.payoutInr ?? trade.amountInr;

    return (
      <section className="border-success/30 bg-success/[0.06] space-y-5 rounded-2xl border p-6 shadow-xl">
        <div className="space-y-2">
          <div className="text-success-light flex items-center gap-2 text-lg font-semibold">
            <ShieldCheck className="h-5 w-5 shrink-0" />
            <span>
              ₹{payoutInr.toLocaleString("en-IN")} ({trade.amountUsdt} USDC)
              Paid to Your Wallet
            </span>
          </div>
          <p className="text-foreground-secondary text-sm leading-relaxed">
            You&apos;ve been paid upfront in {claim?.timeToPayoutSeconds ?? 4.2}
            s. Taint Zero is now contesting the lien under the 20-day RBI
            window.
          </p>
        </div>

        <button
          type="button"
          onClick={() => downloadDisputeLetter(trade, claim)}
          className="bg-brand text-on-brand hover:bg-brand-hover flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors"
        >
          <Download className="h-4 w-4" />
          <span>Download Bank Dispute Letter</span>
        </button>
      </section>
    );
  }

  return (
    <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-6 shadow-xl">
      <div className="space-y-1.5">
        <h2 className="text-foreground text-lg font-semibold">
          Verify the active hold on your bank account
        </h2>
        <p className="text-muted text-sm">
          Confirm the bank hold reference for UTR {trade.upiReference}. Your
          payout settles immediately upon verification.
        </p>
      </div>

      <div className="space-y-2">
        <label
          htmlFor="hold-reference-input"
          className="text-foreground-muted block text-xs font-medium"
        >
          Bank hold reference
        </label>
        <input
          id="hold-reference-input"
          type="text"
          value={holdId}
          onChange={(e) => setHoldId(e.target.value)}
          className="border-tint/[0.1] bg-surface-inset text-foreground focus:border-brand h-12 w-full rounded-xl border px-4 font-mono text-sm focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={isPending || !holdId.trim()}
          onClick={() => onVerifyHold(holdId.trim())}
          className="bg-brand text-on-brand hover:bg-brand-hover flex h-12 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-50"
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Verifying hold & paying out...</span>
            </>
          ) : (
            <span>Verify Hold & Get Paid</span>
          )}
        </button>

        {onCancelReport && (
          <button
            type="button"
            onClick={onCancelReport}
            className="border-tint/[0.1] text-muted hover:text-foreground h-12 rounded-xl border px-4 text-xs font-medium"
          >
            Cancel
          </button>
        )}
      </div>
    </section>
  );
}
