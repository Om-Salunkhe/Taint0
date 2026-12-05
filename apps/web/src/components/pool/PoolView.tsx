"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ErrorState, Skeleton } from "@taintzero/ui";
import { useAppKitAccount } from "@reown/appkit/react";
import type { PoolOverviewResponse, PoolRiskCap } from "@taintzero/types";
import { usePoolOverview } from "@/lib/queries/pool";
import { PoolDepositCard } from "./PoolDepositCard";
import { usdc } from "./format";

export function PoolView() {
  const reduceMotion = useReducedMotion();
  const { address } = useAppKitAccount();
  const { data, isLoading, isError, refetch } = usePoolOverview(address);

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mx-auto w-full max-w-7xl space-y-6"
    >
      <header className="space-y-1.5">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          Underwriter pool
        </h1>
        <p className="text-muted max-w-2xl text-sm">
          Deposit USDC into the shared balance sheet behind every Sentinel,
          Vanguard and Alpha policy. You earn a share of seller premiums; claims
          are paid from the pool.
        </p>
      </header>

      {isLoading ? (
        <PoolSkeleton />
      ) : isError || !data ? (
        <ErrorState
          title="Pool unavailable"
          message="Could not load pool data from the agents."
          onRetry={() => void refetch()}
        />
      ) : (
        <>
          <PoolStats pool={data} />
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
            <section className="border-tint/[0.08] bg-surface space-y-4 rounded-2xl border p-4 sm:p-6 lg:col-span-7">
              <div>
                <h2 className="text-foreground text-sm font-semibold sm:text-base">
                  Risk caps
                </h2>
                <p className="text-muted mt-1 text-xs">
                  Each insurer stops quoting at its stop line, so the pool is
                  never fully committed.
                </p>
              </div>
              <ul className="space-y-4">
                {data.riskCaps.map((cap) => (
                  <RiskCapRow key={cap.insurer} cap={cap} />
                ))}
              </ul>
            </section>
            <div className="lg:sticky lg:top-24 lg:col-span-5">
              <PoolDepositCard pool={data} address={address} />
            </div>
          </div>
        </>
      )}
    </motion.div>
  );
}

function PoolStats({ pool }: { pool: PoolOverviewResponse }) {
  const tiles = [
    {
      label: "Total deposits",
      value: `${usdc(pool.totalDepositsUsdc)} USDC`,
      sub: `${usdc(pool.reservedUsdc)} reserved for cover`,
    },
    {
      label: "Utilization",
      value: `${pool.utilizationPct}%`,
      sub: "share of pool promised",
    },
    {
      label: "APY",
      value: `${pool.apyPct}%`,
      sub: "from last 30d premiums",
      accent: true,
    },
    {
      label: "Premiums · 30d",
      value: `${usdc(pool.premiums30dUsdc)} USDC`,
      sub: `${usdc(pool.claimsPaid30dUsdc)} USDC claims paid`,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <div
          key={t.label}
          className="border-tint/[0.08] bg-surface rounded-2xl border p-4"
        >
          <p className="text-muted text-xs">{t.label}</p>
          <p
            className={`mt-1.5 text-lg font-semibold tabular-nums sm:text-xl ${
              t.accent ? "text-success-light" : "text-foreground"
            }`}
          >
            {t.value}
          </p>
          <p className="text-subtle mt-1 text-[11px]">{t.sub}</p>
        </div>
      ))}
    </div>
  );
}

function RiskCapRow({ cap }: { cap: PoolRiskCap }) {
  const nearStop = cap.utilizationPct >= cap.stopLinePct * 0.8;
  return (
    <li className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <span className="text-foreground text-sm font-semibold">{cap.name}</span>
        <span className="text-muted tabular-nums">
          {cap.utilizationPct}% used · stops at {cap.stopLinePct}% · ₹
          {cap.perTradeLimitInr.toLocaleString("en-IN")}/trade
        </span>
      </div>
      <div
        className="bg-tint/[0.06] relative h-2 overflow-hidden rounded-full"
        role="meter"
        aria-label={`${cap.name} utilization`}
        aria-valuenow={cap.utilizationPct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full ${nearStop ? "bg-warning-light" : "bg-brand"}`}
          style={{ width: `${Math.min(cap.utilizationPct, 100)}%` }}
        />
        <div
          className="bg-danger-light absolute top-0 h-full w-0.5"
          style={{ left: `${cap.stopLinePct}%` }}
          aria-hidden
        />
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Skeleton className="h-64 rounded-2xl lg:col-span-7" />
        <Skeleton className="h-80 rounded-2xl lg:col-span-5" />
      </div>
    </div>
  );
}
