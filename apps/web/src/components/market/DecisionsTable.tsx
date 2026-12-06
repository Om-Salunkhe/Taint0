"use client";

import React, { useMemo, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  X,
  ChevronRight,
} from "lucide-react";
import {
  DataTable,
  RowExpandToggle,
  type ColumnDef,
  EmptyState,
} from "@taintzero/ui";
import { StatusTag } from "@/components/shared/StatusTag";
import { ExpandedDecisionRow } from "@/components/market/ExpandedDecisionRow";
import type { HcsTopic, InsurerQuoteEvent } from "@taintzero/types";

interface DecisionsTableProps {
  events: InsurerQuoteEvent[];
  /** The HCS topic the quotes are posted on. */
  quotesTopic?: HcsTopic;
  selectedFilter: string;
  searchQuery: string;
  isLoading?: boolean;
  onFilterChange: (filter: string) => void;
  onSearchChange: (query: string) => void;
  onReset: () => void;
}

const FILTER_TABS = [
  { id: "all", label: "All" },
  { id: "sentinel", label: "Sentinel" },
  { id: "vanguard", label: "Vanguard" },
  { id: "alpha", label: "Alpha" },
  { id: "refuse", label: "Refused" },
] as const;

/** Salaried and settled buyers (groups A, B) are the low-risk ones. */
const isLowRisk = (ev: InsurerQuoteEvent) => ev.group === "A" || ev.group === "B";

const feePct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

function getOutcomeLabel(ev: InsurerQuoteEvent): string {
  if (ev.decision === "refuse") return `${ev.insurerName} · refused`;
  const menu = ev.offers.map((o) => `${o.coverPct}% for ${feePct(o.feeBps)}`).join(" · ");
  return `${ev.insurerName} · ${menu}`;
}

function formatAmount(ev: InsurerQuoteEvent): string {
  const parts: string[] = [];
  if (ev.tradeUsdc !== undefined) parts.push(`${ev.tradeUsdc.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`);
  if (ev.tradeInr !== undefined) parts.push(`₹${ev.tradeInr.toLocaleString("en-IN")}`);
  return parts.join(" · ") || "—";
}

function timeAgo(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function DecisionsTable({
  events,
  quotesTopic,
  selectedFilter,
  searchQuery,
  isLoading = false,
  onFilterChange,
  onSearchChange,
  onReset,
}: DecisionsTableProps) {
  const reduceMotion = useReducedMotion();
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const toggleMobileExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const columns = useMemo<ColumnDef<InsurerQuoteEvent>[]>(
    () => [
      {
        id: "expander",
        enableSorting: false,
        header: () => <span className="sr-only">Expand</span>,
        meta: { className: "w-12 !pr-0" },
        cell: ({ row }) => (
          <RowExpandToggle
            isExpanded={row.getIsExpanded()}
            onToggleAction={() => row.toggleExpanded()}
          />
        ),
      },
      {
        accessorKey: "tradeId",
        header: "Trade",
        cell: ({ row }) => {
          const clean = isLowRisk(row.original);
          return (
            <div className="flex items-center gap-3">
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                  clean
                    ? "border-success/20 bg-success/10 text-success-light"
                    : "border-danger/20 bg-danger/10 text-danger-light"
                }`}
              >
                {clean ? (
                  <ShieldCheck aria-hidden className="h-3.5 w-3.5" />
                ) : (
                  <ShieldAlert aria-hidden className="h-3.5 w-3.5" />
                )}
              </div>
              <span className="text-foreground font-mono text-sm font-semibold">
                {row.original.tradeId}
              </span>
            </div>
          );
        },
      },
      {
        id: "amount",
        enableSorting: false,
        header: "Amount",
        cell: ({ row }) => (
          <span className="text-foreground font-medium tabular-nums">
            {formatAmount(row.original)}
          </span>
        ),
      },
      {
        accessorKey: "group",
        header: "Risk group",
        cell: ({ row }) => (
          <span className="text-muted text-xs">
            {row.original.group} · {row.original.groupLabel}
          </span>
        ),
      },
      {
        id: "outcome",
        enableSorting: false,
        header: "Insurer & offer",
        cell: ({ row }) => (
          <div className="flex items-center gap-2.5">
            <StatusTag status={row.original.decision === "quote" ? "Quote" : "Decline"} />
            <span className="text-foreground-secondary text-xs">
              {getOutcomeLabel(row.original)}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Time",
        enableSorting: false,
        meta: { align: "right" },
        cell: ({ row }) => (
          <span className="text-muted font-mono text-xs whitespace-nowrap">
            {timeAgo(row.original.createdAt)}
          </span>
        ),
      },
    ],
    []
  );

  const hasActiveFilters =
    selectedFilter !== "all" || searchQuery.trim() !== "";

  const pillTransition = reduceMotion
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 380, damping: 32 };

  return (
    <div className="border-line bg-surface min-w-0 overflow-hidden rounded-2xl border">
      <div className="border-line flex flex-col gap-3 border-b p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div
            role="group"
            aria-label="Filter by insurer or outcome"
            className="no-scrollbar border-line bg-surface-inset flex max-w-full items-center gap-1 self-start overflow-x-auto rounded-xl border p-1 text-xs"
          >
            {FILTER_TABS.map((tab) => {
              const active = selectedFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onFilterChange(tab.id)}
                  className={`focus-visible:ring-brand/40 relative rounded-lg px-3 py-1.5 font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 ${
                    active
                      ? "text-brand-muted"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="quotes-feed-tab-pill"
                      transition={pillTransition}
                      className="bg-brand-wash ring-brand-wash-border absolute inset-0 rounded-lg ring-1"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              aria-hidden
              className="text-subtle pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search trade, insurer or group"
              aria-label="Search quotes by trade, insurer or risk group"
              className="border-line bg-surface-inset text-foreground placeholder:text-subtle focus-visible:border-brand focus-visible:ring-brand/30 h-9 w-full rounded-xl border pr-8 pl-9 text-xs transition-colors outline-none focus-visible:ring-2 [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear search"
                className="text-subtle hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onReset}
              className="text-muted hover:text-foreground flex items-center gap-1 rounded-md px-1.5 py-1 text-xs transition-colors"
            >
              <X aria-hidden className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <span
          className="text-muted font-mono text-xs"
          aria-live="polite"
          aria-atomic="true"
        >
          {isLoading
            ? "Loading…"
            : `${events.length} ${events.length === 1 ? "quote" : "quotes"}`}
        </span>
      </div>

      <div className="divide-line-subtle divide-y md:hidden">
        {isLoading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="bg-tint/[0.04] h-20 animate-pulse rounded-xl"
              />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title={hasActiveFilters ? "No matches" : "No quotes yet"}
              description={
                hasActiveFilters
                  ? "Try another filter or search."
                  : "Quotes appear here as insurers price trades."
              }
            />
          </div>
        ) : (
          events.map((ev) => {
            const isExpanded = Boolean(expandedIds[ev.id]);
            return (
              <div key={ev.id} className="p-3.5 sm:p-4">
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={() => toggleMobileExpand(ev.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleMobileExpand(ev.id);
                    }
                  }}
                  className="w-full cursor-pointer space-y-1.5 text-left outline-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="text-foreground font-mono text-xs font-semibold sm:text-sm">
                        {ev.tradeId}
                      </span>
                      <span className="text-foreground text-xs font-medium tabular-nums">
                        {formatAmount(ev)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <StatusTag status={ev.decision === "quote" ? "Quote" : "Decline"} />
                      <ChevronRight
                        className={`text-muted h-4 w-4 transition-transform duration-200 ${
                          isExpanded ? "rotate-90" : ""
                        }`}
                      />
                    </div>
                  </div>

                  <div className="text-muted flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="truncate">
                      {ev.groupLabel} · {getOutcomeLabel(ev)}
                    </span>
                    <span className="font-mono text-3xs sm:text-xs">
                      {timeAgo(ev.createdAt)}
                    </span>
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="pt-3">
                        <ExpandedDecisionRow event={ev} quotesTopic={quotesTopic} />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })
        )}
      </div>

      <div className="hidden md:block">
        <DataTable
          ariaLabel="Insurer quotes"
          columns={columns}
          data={events}
          isLoading={isLoading}
          keyExtractor={(row) => row.id}
          renderSubComponent={({ row }) => <ExpandedDecisionRow event={row} quotesTopic={quotesTopic} />}
          emptyState={
            <div className="pb-8">
              <EmptyState
                title={hasActiveFilters ? "No matches" : "No quotes yet"}
                description={
                  hasActiveFilters
                    ? "Try another filter or search."
                    : "Quotes appear here as insurers price trades."
                }
              />
            </div>
          }
        />
      </div>
    </div>
  );
}
