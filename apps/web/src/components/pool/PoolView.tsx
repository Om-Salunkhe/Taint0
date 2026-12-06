"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ExternalLink, Lock } from "lucide-react";
import { ErrorState, Skeleton } from "@taintzero/ui";
import type { PoolInsurerRow, PoolOverviewResponse } from "@taintzero/types";
import { OfflineBanner, RefreshError } from "@/components/shared/QueryErrors";
import { usePoolOverview } from "@/lib/queries/pool";
import { usdc } from "./format";

export function PoolView() {
  const reduceMotion = useReducedMotion();
  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = usePoolOverview();

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mx-auto w-full max-w-7xl space-y-6"
    >
      <header className="space-y-1.5">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">Insurer pools</h1>
        <p className="text-muted max-w-2xl text-sm">Live balances and limits from each insurer&apos;s pool contract.</p>
      </header>

      {isLoading ? (
        <PoolSkeleton />
      ) : !data ? (
        <ErrorState
          title="Couldn't load the pools"
          message={error?.message ?? "Try again in a moment."}
          onRetry={() => void refetch()}
        />
      ) : (
        <>
          <RefreshError
            what="pools"
            error={isError ? error : null}
            updatedAt={dataUpdatedAt}
            onRetry={() => void refetch()}
            busy={isFetching}
          />
          {data.totals.feesEarnedUsdc === null && (
            <OfflineBanner
              title="Agents are offline"
              message="Pool balances are live from the chain. Fees and claims will show again once the agents are back."
            />
          )}
          <PoolStats pool={data} />
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
            <section className="border-tint/[0.08] bg-surface space-y-4 rounded-2xl border p-4 sm:p-6 lg:col-span-8">
              <div>
                <h2 className="text-foreground text-sm font-semibold sm:text-base">Per insurer</h2>
                <p className="text-muted mt-1 text-xs">The red mark is where a pool stops taking new cover.</p>
              </div>
              <ul className="space-y-5">
                {data.insurers.map((row) => (
                  <InsurerRow key={row.key} row={row} network={data.network} />
                ))}
              </ul>
            </section>
            <aside className="border-tint/[0.08] bg-surface space-y-3 rounded-2xl border p-4 sm:p-6 lg:col-span-4">
              <div className="text-foreground flex items-center gap-2 text-sm font-semibold">
                <Lock className="text-muted h-4 w-4" /> Deposits
              </div>
              <p className="text-muted text-xs leading-relaxed">
                {data.depositsOpen
                  ? "Deposits are open."
                  : "Coming soon. For now, only each pool's owner can add or withdraw funds."}
              </p>
            </aside>
          </div>
        </>
      )}
    </motion.div>
  );
}

function PoolStats({ pool }: { pool: PoolOverviewResponse }) {
  const t = pool.totals;
  const agentsDown = "Needs the agents";
  const tiles = [
    { label: "In the pools", value: `${usdc(t.balanceUsdc)} USDC`, sub: `${usdc(t.promisedUsdc)} USDC promised to active cover` },
    { label: "In use", value: `${t.utilizationPct}%`, sub: "of the pools' balance" },
    {
      label: "Fees earned",
      value: t.feesEarnedUsdc === null ? null : `${usdc(t.feesEarnedUsdc)} USDC`,
      sub: t.totalPolicies === null ? agentsDown : `${t.totalPolicies} policies`,
    },
    {
      label: "Claims paid",
      value: t.claimsPaidUsdc === null ? null : `${usdc(t.claimsPaidUsdc)} USDC`,
      sub: t.activePolicies === null ? agentsDown : `${t.activePolicies} active cover`,
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((x) => (
        <div key={x.label} className="border-tint/[0.08] bg-surface rounded-2xl border p-3.5 sm:p-4">
          <p className="text-muted text-xs">{x.label}</p>
          {x.value === null ? (
            <p className="text-muted mt-1.5 text-sm">Unavailable</p>
          ) : (
            <p className="text-foreground mt-1.5 text-lg font-semibold tabular-nums sm:text-xl">{x.value}</p>
          )}
          <p className="text-subtle mt-1 text-[11px]">{x.sub}</p>
        </div>
      ))}
    </div>
  );
}

function InsurerRow({ row, network }: { row: PoolInsurerRow; network: string }) {
  const used = row.pool?.utilizationPct ?? 0;
  const stop = row.stopLinePct;
  const nearStop = stop !== null && used >= stop * 0.8;
  return (
    <li className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <span className="text-foreground text-sm font-semibold">
          {row.name} <span className="text-muted font-mono text-xs font-normal">{row.ens}</span>
        </span>
        <span className="text-muted tabular-nums">
          {row.pool ? `${usdc(row.pool.balanceUsdc)} USDC · ${used}% in use` : "Balance unavailable"}
          {stop !== null && ` · stops at ${stop}%`}
        </span>
      </div>
      <div
        className="bg-tint/[0.06] relative h-2 overflow-hidden rounded-full"
        role="meter"
        aria-label={`${row.name} pool in use`}
        aria-valuenow={used}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`h-full rounded-full ${nearStop ? "bg-warning-light" : "bg-brand"}`} style={{ width: `${Math.min(used, 100)}%` }} />
        {stop !== null && <div className="bg-danger-light absolute top-0 h-full w-0.5" style={{ left: `${stop}%` }} aria-hidden />}
      </div>
      <div className="text-muted flex flex-wrap justify-between gap-2 text-[11px] tabular-nums">
        <span>
          {row.limits
            ? `Up to ${usdc(row.limits.maxPerTradeUsdc)} USDC per trade · ${usdc(row.limits.maxTotalUsdc)} USDC total`
            : "Limits unavailable"}
        </span>
        <span>
          {row.feesEarnedUsdc === null || row.claimsPaidUsdc === null
            ? "Fees and claims unavailable"
            : `Fees ${usdc(row.feesEarnedUsdc)} · claims ${usdc(row.claimsPaidUsdc)} USDC`}
        </span>
        {row.pool?.source === "contract" && (
          <a
            href={`https://hashscan.io/${network}/contract/${row.pool.poolId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand-muted hover:text-brand inline-flex items-center gap-1"
          >
            Contract <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    </li>
  );
}

function PoolSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}
