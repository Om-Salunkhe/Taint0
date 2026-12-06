"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Search, X } from "lucide-react";
import { EmptyState, ErrorState, Link, Skeleton } from "@taintzero/ui";
import type { TradeSummary } from "@taintzero/types";
import { ToneTag } from "@/components/shared/StatusTag";
import { OfflineBanner, RefreshError } from "@/components/shared/QueryErrors";
import { isServiceDown } from "@/lib/queries/http";
import { ListingsPanel } from "@/components/trade/create/BuyListingForm";
import { formatInr, formatUsdc } from "@/components/trade/create/formParts";
import { useAgentAccounts } from "@/lib/queries/account";
import { useTradesList } from "@/lib/queries/trades";
import { useRoleStore } from "@/lib/stores/role";

type TabId = "all" | "action" | "active" | "closed";

const OPEN = new Set(["bank_check", "quoting", "approval", "escrow", "payment", "hold"]);
const ENDED = new Set(["closed", "repaid"]);

export function TradesHubView() {
  const reduceMotion = useReducedMotion();
  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = useTradesList();
  const accountsQuery = useAgentAccounts();
  const accounts = accountsQuery.data;
  const balance = accounts?.seller.usdcBalance;
  const role = useRoleStore((s) => s.role);
  const [tab, setTab] = useState<TabId>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    void useRoleStore.persist.rehydrate();
  }, []);

  const trades = data?.trades ?? [];
  const counts = useMemo(
    () => ({
      all: trades.length,
      action: trades.filter((t) => t.waitingOn === role).length,
      active: trades.filter((t) => !ENDED.has(t.stage)).length,
      closed: trades.filter((t) => ENDED.has(t.stage)).length,
    }),
    [trades, role],
  );
  const shown = trades.filter((t) => {
    if (tab === "action" && t.waitingOn !== role) return false;
    if (tab === "active" && ENDED.has(t.stage)) return false;
    if (tab === "closed" && !ENDED.has(t.stage)) return false;
    return !query.trim() || t.id.toLowerCase().includes(query.trim().toLowerCase());
  });

  // The agents are down: either the list came from the contracts alone, or nothing could load at all.
  const chainOnly = data?.agentsOnline === false;
  const offline = (!data && isError && isServiceDown(error)) || chainOnly;

  // Without the trades list, a count of 0 would be a lie: show that it's loading or unavailable.
  const count = (keep: (t: (typeof trades)[number]) => boolean): string | null =>
    data ? String(trades.filter(keep).length) : isLoading ? "…" : null;

  const tiles = [
    { label: "In progress", value: count((t) => OPEN.has(t.stage)) },
    { label: "Cover running", value: count((t) => t.stage === "covered") },
    { label: "Claims paid", value: count((t) => t.stage === "claimed" || t.stage === "repaid") },
    {
      label: "Seller balance",
      value: balance?.value != null ? `${formatUsdc(balance.value)} USDC` : accountsQuery.isLoading ? "…" : null,
      sub: accounts?.seller.debtUsdc.value
        ? `Owes ${formatUsdc(accounts.seller.debtUsdc.value)} USDC from a claim`
        : undefined,
    },
  ];

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mx-auto w-full max-w-7xl space-y-6"
    >
      <header>
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">Trades</h1>
        <p className="text-muted mt-1 text-sm">Your protected trades, newest first.</p>
      </header>

      {offline && (
        <OfflineBanner
          title="Agents are offline"
          message={
            chainOnly
              ? "Showing trades from the contracts. Trades not yet insured show up when the agents are back."
              : "Your trades will show up as soon as they're back. This page checks again on its own."
          }
          onRetry={() => void refetch()}
          busy={isFetching}
        />
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="border-tint/[0.08] bg-surface rounded-2xl border p-3.5 sm:p-4">
            <p className="text-muted text-xs">{t.label}</p>
            {t.value === null ? (
              <p className="text-muted mt-1.5 text-sm">Unavailable</p>
            ) : (
              <p className="text-foreground mt-1.5 text-lg font-semibold tabular-nums">{t.value}</p>
            )}
            {t.sub && <p className="text-warning-light mt-1 text-[11px]">{t.sub}</p>}
          </div>
        ))}
      </div>

      <RefreshError
        what="trades"
        error={isError && data ? error : null}
        updatedAt={dataUpdatedAt}
        onRetry={() => void refetch()}
        busy={isFetching}
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section className="border-line bg-surface overflow-hidden rounded-2xl border lg:col-span-8">
          <div className="border-line flex flex-col gap-3 border-b p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div role="group" aria-label="Filter trades" className="bg-surface-inset border-line flex gap-1 overflow-x-auto rounded-xl border p-1 text-xs">
              {(
                [
                  ["all", "All"],
                  ["action", "Needs you"],
                  ["active", "Open"],
                  ["closed", "Ended"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tab === id}
                  onClick={() => setTab(id)}
                  className={`rounded-lg px-2.5 py-1.5 font-medium whitespace-nowrap sm:px-3 ${
                    tab === id ? "bg-brand-wash text-brand-muted" : "text-muted hover:text-foreground"
                  }`}
                >
                  {label} <span className="tabular-nums opacity-70">{counts[id]}</span>
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="text-subtle pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search trade ID"
                aria-label="Search by trade ID"
                className="border-line bg-surface-inset text-foreground placeholder:text-subtle h-9 w-full rounded-xl border pr-8 pl-9 text-xs outline-none"
              />
              {query && (
                <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="text-subtle absolute top-1/2 right-2 -translate-y-1/2">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full rounded-xl" />
              ))}
            </div>
          ) : offline && !data ? (
            <div className="p-6">
              <EmptyState title="Trades unavailable" description="They'll load here once the agents are back online." />
            </div>
          ) : isError && !data ? (
            <div className="p-4">
              <ErrorState title="Couldn't load your trades" message={error.message} onRetry={() => void refetch()} />
            </div>
          ) : shown.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title={trades.length === 0 ? (chainOnly ? "No insured trades" : "No trades yet") : "No matches"}
                description={
                  trades.length === 0
                    ? chainOnly
                      ? "None of your trades is on-chain yet."
                      : "Open a protected trade to get started."
                    : "Try another filter or search."
                }
              />
            </div>
          ) : (
            <ul className="divide-line-subtle divide-y">
              {shown.map((t) => (
                <TradeRow key={t.id} trade={t} yourStep={t.waitingOn === role} />
              ))}
            </ul>
          )}
        </section>

        <div className="lg:col-span-4">
          <ListingsPanel />
        </div>
      </div>
    </motion.div>
  );
}

function TradeRow({ trade, yourStep }: { trade: TradeSummary; yourStep: boolean }) {
  return (
    <li>
      <Link
        href={`/trades/${trade.id}`}
        animated={false}
        className="hover:bg-tint/[0.03] flex items-center justify-between gap-3 px-4 py-3.5 transition-colors"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-foreground font-mono text-sm font-semibold">{trade.id}</span>
            <ToneTag tone={trade.tone}>{trade.status}</ToneTag>
            {trade.syncing && <ToneTag tone="brand">Confirming on-chain…</ToneTag>}
            {yourStep && <span className="text-warning-light text-[11px] font-semibold">Needs you</span>}
          </div>
          <p className="text-muted font-mono text-xs tabular-nums">
            {formatUsdc(trade.amountUsdc)} USDC · {formatInr(trade.amountInr)}
            {trade.coverPct ? ` · ${trade.coverPct}% cover` : ""} · {new Date(trade.createdAt).toLocaleString()}
          </p>
        </div>
        <ArrowRight className="text-muted h-4 w-4 shrink-0" />
      </Link>
    </li>
  );
}
