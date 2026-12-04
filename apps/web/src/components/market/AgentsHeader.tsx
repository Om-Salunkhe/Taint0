"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { FirmPoolHealth } from "@taintzero/types";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";

interface AgentsHeaderProps {
  poolHealth: FirmPoolHealth;
}

export function AgentsHeader({ poolHealth }: AgentsHeaderProps) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="border-tint/[0.06] flex flex-col justify-between gap-4 border-b pb-5 lg:flex-row lg:items-end"
    >
      <div>
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          Firm Console
        </h1>
        <p className="text-muted mt-1 text-sm font-light">
          Shared underwriting balance sheet, Bloxchain human co-sign queue, and
          live agent decision log
        </p>
      </div>

      <div className="border-tint/[0.08] bg-tint/[0.02] divide-tint/[0.08] grid grid-cols-2 divide-x divide-y self-start rounded-xl border sm:flex sm:divide-y-0 lg:self-auto">
        <div className="px-3.5 py-2 font-mono">
          <span className="text-muted block text-[10px] tracking-wider uppercase">
            Shared Pool
          </span>
          <span className="text-foreground text-sm font-semibold tabular-nums">
            <AnimatedNumber
              value={Number((poolHealth.sharedPoolInr / 100000).toFixed(1))}
              prefix="₹"
              suffix="L"
              decimals={1}
              duration={1}
            />
          </span>
        </div>

        <div className="px-3.5 py-2 font-mono">
          <span className="text-muted block text-[10px] tracking-wider uppercase">
            Utilization (U)
          </span>
          <span className="text-foreground text-sm font-semibold tabular-nums">
            <AnimatedNumber
              value={poolHealth.utilizationPct}
              suffix={`% / ${poolHealth.maxUtilizationPct}% cap`}
              duration={1}
            />
          </span>
        </div>

        <div className="px-3.5 py-2 font-mono">
          <span className="text-muted block text-[10px] tracking-wider uppercase">
            Pending Reviews
          </span>
          <span
            className={`text-sm font-semibold tabular-nums ${
              poolHealth.pendingReviews > 0
                ? "text-warning-light"
                : "text-success-light"
            }`}
          >
            <AnimatedNumber value={poolHealth.pendingReviews} duration={0.8} />
          </span>
        </div>

        <div className="px-3.5 py-2 font-mono">
          <span className="text-muted block text-[10px] tracking-wider uppercase">
            24h x402 Spend
          </span>
          <span className="text-brand-muted text-sm font-semibold tabular-nums">
            <AnimatedNumber
              value={poolHealth.x402Spend24hUsd}
              prefix="$"
              decimals={2}
              duration={1}
            />
          </span>
        </div>
      </div>
    </motion.div>
  );
}
