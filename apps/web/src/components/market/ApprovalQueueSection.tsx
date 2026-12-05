"use client";

import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, Check, CheckCircle2, ShieldAlert, X } from "lucide-react";
import { Tag } from "@taintzero/ui";
import type { InsurerApproval, InsurerView } from "@taintzero/types";

export interface ApprovalQueueSectionProps {
  approvals: InsurerApproval[];
  insurers: InsurerView[];
  isPending: boolean;
  onDecide: (approvalId: string, decision: "approve" | "reject") => void;
}

export function ApprovalQueueSection({ approvals, insurers, isPending, onDecide }: ApprovalQueueSectionProps) {
  const reduceMotion = useReducedMotion();
  const pendingItems = approvals.filter((item) => item.status === "pending");
  const nameOf = (key: string) => insurers.find((i) => i.key === key)?.name ?? key;

  if (pendingItems.length === 0) {
    return (
      <div className="border-line bg-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:px-5 sm:py-3.5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="text-success-light h-4 w-4 shrink-0" />
          <span className="text-foreground font-medium">Approval queue</span>
          <Tag variant="success" size="sm">
            Clear
          </Tag>
        </div>
        <span className="text-muted text-2xs sm:text-xs">
          No trades above an insurer&apos;s approval size are waiting
        </span>
      </div>
    );
  }

  return (
    <section aria-label="Approval queue" className="border-warning/30 bg-surface overflow-hidden rounded-2xl border">
      <div className="border-line flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5 sm:py-3.5">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <ShieldAlert className="text-warning-light h-4 w-4 shrink-0" />
          <h2 className="text-foreground text-xs font-semibold sm:text-sm">Approval queue</h2>
          <Tag variant="warning" size="sm" dot>
            A person decides
          </Tag>
        </div>

        <span className="text-warning-light font-mono text-xs tabular-nums">{pendingItems.length} pending</span>
      </div>

      <div className="divide-line-subtle divide-y">
        <AnimatePresence initial={false}>
          {pendingItems.map((item) => (
            <motion.div
              key={item.id}
              layout={!reduceMotion}
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5 sm:py-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs sm:gap-2">
                  <span className="text-foreground font-mono font-semibold">{item.tradeId}</span>
                  <span className="text-subtle">·</span>
                  <span className="text-foreground font-semibold tabular-nums">
                    ₹{item.amountInr.toLocaleString("en-IN")}
                  </span>
                  <span className="text-subtle">·</span>
                  <span className="text-brand-muted font-mono">{nameOf(item.insurer)}</span>
                </div>
                <p className="text-muted flex items-start gap-1.5 text-xs">
                  <AlertTriangle className="text-warning-light mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="leading-snug">{item.reason}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => onDecide(item.id, "approve")}
                  className="bg-success-emphasis text-on-brand hover:bg-success flex flex-1 items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 sm:flex-initial sm:px-3"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Approve</span>
                </button>

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => onDecide(item.id, "reject")}
                  className="border-danger/30 bg-danger/10 text-danger-light hover:bg-danger/20 flex flex-1 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 sm:flex-initial sm:px-3"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Reject</span>
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}
