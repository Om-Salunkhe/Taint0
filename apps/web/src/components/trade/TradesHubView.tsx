"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { EmptyState, ErrorState, Link, Skeleton } from "@taintzero/ui";
import type { TradeRecord } from "@taintzero/types";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";
import { StatusTag } from "@/components/shared/StatusTag";
import { fadeInUp, TRANSITIONS } from "@/lib/motion";
import { useAccountState } from "@/lib/queries/account";
import { useTradesList } from "@/lib/queries/trades";

type TabId = "all" | "active" | "action" | "completed";

const ACTIVE_STATUSES = new Set([
  "Awaiting Bank Check",
  "Quote Ready",
  "Pending Approval",
  "Escrow Locked",
  "Payment Verified",
]);

function getTradeStepSummary(
  trade: TradeRecord,
  role: "seller" | "buyer"
): { label: string; needsAction: boolean; completedCount: number } {
  const bankDone = trade.status !== "Awaiting Bank Check";
  const coverDone = Boolean(trade.policyId);
  const upiDone = Boolean(trade.upiPaid);
  const settledDone =
    trade.status === "Settled" || trade.status === "Claim Paid";

  const completedCount = [bankDone, coverDone, upiDone, settledDone].filter(
    Boolean
  ).length;

  if (trade.status === "Blocked") {
    return {
      label: "Blocked — High freeze risk",
      needsAction: role === "seller",
      completedCount: 1,
    };
  }
  if (trade.status === "Cancelled") {
    return { label: "Closed", needsAction: false, completedCount: 0 };
  }
  if (trade.status === "Claim Paid") {
    return {
      label: "Hold paid out · Dispute letter ready",
      needsAction: false,
      completedCount: 4,
    };
  }
  if (trade.status === "Settled") {
    return {
      label: `Protected for ${trade.coverWindow}`,
      needsAction: false,
      completedCount: 4,
    };
  }
  if (trade.status === "Pending Approval") {
    return {
      label: "Pending underwriter review",
      needsAction: false,
      completedCount: 1,
    };
  }

  if (role === "buyer") {
    if (trade.status === "Awaiting Bank Check") {
      return {
        label: "Verify bank account",
        needsAction: true,
        completedCount,
      };
    }
    if (trade.status === "Quote Ready") {
      return {
        label: "Waiting for seller to lock escrow",
        needsAction: false,
        completedCount,
      };
    }
    if (trade.status === "Escrow Locked") {
      return {
        label: `Pay ₹${trade.amountInr.toLocaleString("en-IN")} via UPI`,
        needsAction: true,
        completedCount,
      };
    }
    if (trade.status === "Payment Verified") {
      return {
        label: "Waiting for crypto release",
        needsAction: false,
        completedCount,
      };
    }
  }

  if (trade.status === "Awaiting Bank Check") {
    return {
      label: "Share link with buyer",
      needsAction: false,
      completedCount,
    };
  }
  if (trade.status === "Quote Ready") {
    return {
      label: `Lock ${trade.amountUsdt} ${trade.tokenSymbol} & activate cover`,
      needsAction: true,
      completedCount,
    };
  }
  if (trade.status === "Escrow Locked") {
    return {
      label: "Waiting for buyer UPI",
      needsAction: false,
      completedCount,
    };
  }
  if (trade.status === "Payment Verified") {
    return {
      label: `Release ${trade.amountUsdt} ${trade.tokenSymbol}`,
      needsAction: true,
      completedCount,
    };
  }

  return { label: trade.action, needsAction: false, completedCount };
}

function getTradeIcon(trade: TradeRecord) {
  if (trade.status === "Claim Paid" || trade.status === "Settled") {
    return (
      <div className="border-success/25 bg-success/10 text-success-light flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border sm:h-10 sm:w-10">
        <ShieldCheck className="h-4 w-4 sm:h-5 sm:w-5" />
      </div>
    );
  }
  if (trade.status === "Blocked" || trade.status === "Cancelled") {
    return (
      <div className="border-danger/25 bg-danger/10 text-danger-light flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border sm:h-10 sm:w-10">
        <ShieldAlert className="h-4 w-4 sm:h-5 sm:w-5" />
      </div>
    );
  }
  if (trade.status === "Escrow Locked" || trade.status === "Payment Verified") {
    return (
      <div className="border-brand/25 bg-brand/10 text-brand-muted flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border sm:h-10 sm:w-10">
        <Lock className="h-4 w-4 sm:h-5 sm:w-5" />
      </div>
    );
  }
  return (
    <div className="border-warning/25 bg-warning/10 text-warning-light flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border sm:h-10 sm:w-10">
      <Clock className="h-4 w-4 sm:h-5 sm:w-5" />
    </div>
  );
}

export function TradesHubView() {
  const reduceMotion = useReducedMotion();
  const { data, isLoading, isError, refetch } = useTradesList();
  const { data: accountData } = useAccountState();

  const [tab, setTab] = useState<TabId>("all");
  const [query, setQuery] = useState("");

  const activeRole = accountData?.activeAccount.role ?? "seller";
  const trades = useMemo(() => data?.trades ?? [], [data]);
  const policies = useMemo(() => data?.policies ?? [], [data]);
  const claims = useMemo(() => data?.claims ?? [], [data]);

  const enriched = useMemo(() => {
    return trades.map((trade) => ({
      trade,
      summary: getTradeStepSummary(trade, activeRole),
    }));
  }, [trades, activeRole]);

  const counts = useMemo(() => {
    const active = enriched.filter((x) =>
      ACTIVE_STATUSES.has(x.trade.status)
    ).length;
    const action = enriched.filter((x) => x.summary.needsAction).length;
    const completed = enriched.length - active;
    return {
      all: enriched.length,
      active,
      action,
      completed,
    };
  }, [enriched]);

  const metrics = useMemo(() => {
    const totalVolumeInr = trades.reduce((sum, t) => sum + t.amountInr, 0);
    const activeShields = policies.filter((p) => p.status === "Active").length;
    const settledClaimsInr = claims.reduce((sum, c) => sum + c.payoutInr, 0);
    return {
      totalVolumeInr,
      activeShields,
      actionCount: counts.action,
      settledClaimsInr,
    };
  }, [trades, policies, claims, counts.action]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter(({ trade, summary }) => {
      if (tab === "active" && !ACTIVE_STATUSES.has(trade.status)) return false;
      if (tab === "action" && !summary.needsAction) return false;
      if (tab === "completed" && ACTIVE_STATUSES.has(trade.status))
        return false;

      if (!q) return true;
      return [
        trade.id,
        trade.buyer,
        trade.sellerName,
        trade.status,
        summary.label,
      ].some((v) =>
        String(v ?? "")
          .toLowerCase()
          .includes(q)
      );
    });
  }, [enriched, tab, query]);

  const pillTransition = reduceMotion
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 380, damping: 32 };

  if (isLoading) {
    return (
      <div className="min-w-0 space-y-4 sm:space-y-6">
        <Skeleton className="h-10 w-48 rounded-xl sm:h-12 sm:w-64" />
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          <Skeleton className="h-20 rounded-2xl sm:h-24" />
          <Skeleton className="h-20 rounded-2xl sm:h-24" />
          <Skeleton className="h-20 rounded-2xl sm:h-24" />
          <Skeleton className="h-20 rounded-2xl sm:h-24" />
        </div>
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Failed to load trades"
        message="Could not fetch your trades."
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const tabs: { id: TabId; label: string; count: number }[] = [
    { id: "all", label: "All Trades", count: counts.all },
    { id: "active", label: "Active", count: counts.active },
    { id: "action", label: "Action Needed", count: counts.action },
    { id: "completed", label: "Completed", count: counts.completed },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: reduceMotion ? 0 : 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={TRANSITIONS.page}
      className="min-w-0 space-y-4 sm:space-y-6"
    >
      <div className="border-tint/[0.06] flex flex-col justify-between gap-3 border-b pb-4 sm:flex-row sm:items-end sm:pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
              My Trades
            </h1>
            {trades.length > 0 && (
              <span className="border-line bg-surface-elevated text-muted rounded-full border px-2 py-0.5 font-mono text-xs tabular-nums">
                {trades.length}
              </span>
            )}
          </div>
          <p className="text-muted mt-1 text-xs font-light sm:text-sm">
            Track protected P2P orders, live escrow settlement, and freeze
            payouts
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        {[
          {
            label: "Protected Volume",
            value: metrics.totalVolumeInr,
            prefix: "₹",
            sub: `${trades.length} total trades`,
            accent: "text-foreground",
          },
          {
            label: "Active Shields",
            value: metrics.activeShields,
            sub: "Covered against holds",
            accent: "text-brand-muted",
          },
          {
            label: "Action Needed",
            value: metrics.actionCount,
            sub: `Waiting on ${activeRole}`,
            accent:
              metrics.actionCount > 0
                ? "text-warning-light"
                : "text-foreground",
          },
          {
            label: "Claims Paid",
            value: metrics.settledClaimsInr,
            prefix: "₹",
            sub: `${claims.length} upfront payout`,
            accent: "text-success-light",
          },
        ].map((card, index) => (
          <motion.div
            key={card.label}
            variants={fadeInUp}
            initial="hidden"
            animate="visible"
            custom={reduceMotion ? 0 : index * 0.06}
            whileHover={reduceMotion ? undefined : { y: -2 }}
            transition={{ duration: 0.2 }}
            className="border-tint/[0.08] bg-surface hover:border-tint/[0.15] rounded-2xl border p-3.5 transition-colors sm:p-4"
          >
            <span className="text-muted text-xs">{card.label}</span>
            <p
              className={`mt-1 text-xl font-semibold tabular-nums sm:text-2xl ${card.accent}`}
            >
              <AnimatedNumber
                value={card.value}
                prefix={card.prefix}
                duration={1.1}
              />
            </p>
            <span className="text-2xs text-muted block truncate sm:mt-0.5">
              {card.sub}
            </span>
          </motion.div>
        ))}
      </div>

      <div className="border-line bg-surface overflow-hidden rounded-2xl border">
        <div className="border-line flex flex-col justify-between gap-3 border-b p-3.5 sm:p-4 lg:flex-row lg:items-center">
          <div
            role="group"
            aria-label="Filter trades"
            className="no-scrollbar border-line bg-surface-inset flex max-w-full items-center gap-1 self-start overflow-x-auto rounded-xl border p-1 text-xs"
          >
            {tabs.map((item) => {
              const isSelected = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setTab(item.id)}
                  className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium whitespace-nowrap transition-colors sm:px-3 ${
                    isSelected
                      ? "text-brand-muted"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="trades-hub-tab-pill"
                      transition={pillTransition}
                      className="bg-brand-wash ring-brand-wash-border absolute inset-0 rounded-lg ring-1"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                  <span className="text-2xs relative z-10 font-mono tabular-nums opacity-75">
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search
              aria-hidden
              className="text-subtle pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search trade ID, buyer, or status..."
              aria-label="Search trades"
              className="border-line bg-surface-inset text-foreground placeholder:text-subtle focus-visible:border-brand focus-visible:ring-brand/30 h-9 w-full rounded-xl border pr-8 pl-9 text-xs transition-colors outline-none focus-visible:ring-2 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="text-subtle hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded p-1"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No trades match this view"
              description={
                query || tab !== "all"
                  ? "Try switching tabs or clearing your search."
                  : "Create your first protected trade to get started."
              }
              action={
                query || tab !== "all" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTab("all");
                      setQuery("");
                    }}
                    className="border-line bg-surface-elevated text-foreground hover:border-line-strong rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors"
                  >
                    Reset filters
                  </button>
                ) : (
                  <Link
                    href="/new"
                    animated={false}
                    className="bg-brand text-on-brand hover:bg-brand-hover inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Trade</span>
                  </Link>
                )
              }
            />
          </div>
        ) : (
          <div className="divide-line-subtle divide-y">
            <AnimatePresence mode="popLayout" initial={false}>
              {filtered.map(({ trade, summary }, index) => {
                const isBlocked =
                  trade.status === "Blocked" || trade.status === "Cancelled";
                const ctaLabel =
                  trade.status === "Claim Paid" ? "View Letter" : "Open";
                const counterparty =
                  activeRole === "buyer"
                    ? `Seller: ${trade.sellerName}`
                    : `Buyer: ${trade.buyer}`;

                return (
                  <motion.div
                    key={trade.id}
                    layout={!reduceMotion}
                    initial={
                      reduceMotion ? { opacity: 1 } : { opacity: 0, y: 8 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                    transition={{
                      duration: 0.24,
                      delay: reduceMotion ? 0 : Math.min(index * 0.04, 0.2),
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  >
                    <Link
                      href={`/trades/${trade.id}`}
                      animated={false}
                      className="group hover:bg-surface-elevated/45 flex flex-col justify-between gap-3 p-3.5 transition-colors sm:flex-row sm:items-center sm:gap-4 sm:px-6 sm:py-5"
                    >
                      <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-4">
                        {getTradeIcon(trade)}

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-foreground group-hover:text-brand-muted font-mono text-xs font-semibold transition-colors sm:text-sm">
                              {trade.id}
                            </span>
                            <StatusTag status={trade.status} />
                            <span className="text-muted font-mono text-3xs sm:text-xs">
                              {trade.updated}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span
                              className={
                                summary.needsAction
                                  ? "text-brand-muted font-medium"
                                  : "text-muted"
                              }
                            >
                              {summary.label}
                            </span>
                            <span className="text-subtle">·</span>
                            <span className="text-muted truncate">
                              {counterparty}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4 sm:justify-end sm:gap-6">
                        <div
                          className="hidden items-center gap-1 md:flex"
                          aria-hidden
                        >
                          {[1, 2, 3, 4].map((step) => {
                            const filled = step <= summary.completedCount;
                            return (
                              <span
                                key={step}
                                className={`h-1.5 w-6 rounded-full transition-colors ${
                                  isBlocked && step === 1
                                    ? "bg-danger"
                                    : filled
                                    ? trade.status === "Settled" ||
                                      trade.status === "Claim Paid"
                                      ? "bg-success"
                                      : "bg-brand"
                                    : "bg-tint/[0.08]"
                                }`}
                              />
                            );
                          })}
                        </div>

                        <div className="text-left tabular-nums sm:min-w-[100px] sm:text-right">
                          <p className="text-foreground text-xs font-semibold sm:text-sm">
                            ₹{trade.amountInr.toLocaleString("en-IN")}
                          </p>
                          <p className="text-muted font-mono text-2xs sm:text-xs">
                            {trade.amountUsdt} {trade.tokenSymbol}
                          </p>
                        </div>

                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all sm:gap-1.5 sm:px-3.5 sm:py-2 ${
                            summary.needsAction
                              ? "border-brand/40 bg-brand/10 text-brand-muted group-hover:bg-brand group-hover:text-on-brand"
                              : "border-line bg-surface-elevated text-foreground group-hover:border-brand/40 group-hover:text-brand-muted"
                          }`}
                        >
                          {trade.status === "Claim Paid" && (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          <span>{ctaLabel}</span>
                          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                        </span>
                      </div>
                    </Link>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>
    </motion.div>
  );
}
