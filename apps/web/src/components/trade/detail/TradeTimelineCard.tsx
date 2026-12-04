"use client";

import React from "react";
import { Check, Circle, ShieldAlert } from "lucide-react";
import type { ClaimRecord, PolicyRecord, TradeRecord } from "@taintzero/types";

export interface TradeTimelineCardProps {
  trade: TradeRecord;
  policy: PolicyRecord | null;
  claim: ClaimRecord | null;
}

interface TimelineStage {
  id: string;
  title: string;
  subtitle: string;
  state: "done" | "active" | "pending" | "blocked";
}

export function TradeTimelineCard({
  trade,
  policy,
  claim,
}: TradeTimelineCardProps) {
  const isBlocked = trade.status === "Blocked" || trade.status === "Cancelled";
  const bankDone = trade.status !== "Awaiting Bank Check";
  const coverDone = Boolean(policy);
  const upiDone = Boolean(trade.upiPaid);
  const releaseDone = Boolean(trade.usdtReleased);
  const claimDone = Boolean(claim || trade.status === "Claim Paid");

  const stages: TimelineStage[] = [
    {
      id: "bank",
      title: "Buyer bank verification",
      subtitle: isBlocked
        ? "High freeze risk flagged"
        : bankDone
          ? (trade.quoteSummary ?? "Verified clean account")
          : "Buyer verifies bank privately via link",
      state: isBlocked ? "blocked" : bankDone ? "done" : "active",
    },
    {
      id: "cover",
      title: "Freeze cover & escrow lock",
      subtitle: coverDone
        ? `${trade.amountUsdt} ${trade.tokenSymbol} locked · ₹${trade.quoteFeeInr ?? policy?.premiumPaidInr ?? 40} cover fee`
        : trade.status === "Pending Approval"
          ? "Held for underwriter sign-off (> ₹2,00,000)"
          : trade.status === "Quote Ready"
            ? `Cover ready at ₹${trade.quoteFeeInr ?? 40} (${trade.quoteFeePct ?? 0.44}%)`
            : "Unlocks after bank check",
      state: isBlocked
        ? "pending"
        : coverDone
          ? "done"
          : trade.status === "Quote Ready" ||
              trade.status === "Pending Approval"
            ? "active"
            : "pending",
    },
    {
      id: "settlement",
      title: "UPI payment & crypto release",
      subtitle: releaseDone
        ? `₹${trade.amountInr.toLocaleString("en-IN")} settled · ${trade.amountUsdt} ${trade.tokenSymbol} released`
        : upiDone
          ? `UPI verified (UTR ${trade.utrMasked ?? "••••8901"}) · Ready to release`
          : coverDone
            ? `Awaiting ₹${trade.amountInr.toLocaleString("en-IN")} UPI transfer`
            : "Awaiting escrow lock",
      state: releaseDone ? "done" : coverDone ? "active" : "pending",
    },
    {
      id: "shield",
      title: claimDone
        ? "Lien payout & 20-day recovery"
        : "Freeze shield active",
      subtitle: claimDone
        ? `₹${(claim?.payoutInr ?? trade.amountInr).toLocaleString("en-IN")} paid upfront · RBI dispute letter ready`
        : releaseDone
          ? `Covered for ${trade.coverWindow} against cybercell holds`
          : "Activates upon trade completion",
      state: claimDone ? "done" : releaseDone ? "active" : "pending",
    },
  ];

  return (
    <section className="border-tint/[0.08] bg-surface rounded-2xl border p-6">
      <h3 className="text-foreground text-sm font-semibold">Trade progress</h3>

      <ol className="mt-5 space-y-5">
        {stages.map((stage, idx) => {
          const isLast = idx === stages.length - 1;
          return (
            <li key={stage.id} className="relative flex items-start gap-3.5">
              {!isLast && (
                <span
                  aria-hidden
                  className={`absolute top-6 bottom-[-20px] left-[11px] w-px ${
                    stage.state === "done" ? "bg-success/40" : "bg-tint/[0.08]"
                  }`}
                />
              )}

              <span
                className={`relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs ${
                  stage.state === "done"
                    ? "border-success/40 bg-success/15 text-success-light"
                    : stage.state === "active"
                      ? "border-brand bg-brand/15 text-brand-muted ring-brand/20 ring-4"
                      : stage.state === "blocked"
                        ? "border-danger/40 bg-danger/15 text-danger-light"
                        : "border-tint/[0.12] bg-surface-inset text-subtle"
                }`}
              >
                {stage.state === "done" ? (
                  <Check className="h-3.5 w-3.5" />
                ) : stage.state === "blocked" ? (
                  <ShieldAlert className="h-3.5 w-3.5" />
                ) : (
                  <Circle className="h-2 w-2 fill-current" />
                )}
              </span>

              <div className="min-w-0 flex-1 pb-1">
                <p
                  className={`text-sm font-medium ${
                    stage.state === "pending" ? "text-muted" : "text-foreground"
                  }`}
                >
                  {stage.title}
                </p>
                <p className="text-muted mt-0.5 text-xs leading-relaxed">
                  {stage.subtitle}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
