"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { AgentsTotals } from "@taintzero/types";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";

interface AgentsHeaderProps {
  /** Left out while the insurers can't be loaded: the heading shows on its own. */
  totals?: AgentsTotals;
  contractsReady?: boolean;
}

export function AgentsHeader({ totals, contractsReady }: AgentsHeaderProps) {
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
          Insurers
        </h1>
        <p className="text-muted mt-1 text-sm">
          Live quotes, pools and approvals.
        </p>
        {contractsReady === false && (
          <p className="text-warning-light mt-2 text-xs">
            Contracts aren&apos;t deployed yet, so no cover can be bought.
          </p>
        )}
      </div>

      {totals && (

      <div className="border-tint/[0.08] bg-tint/[0.02] divide-tint/[0.08] grid grid-cols-2 divide-x divide-y self-start rounded-xl border sm:flex sm:divide-y-0 lg:self-auto">
        <div className="px-3.5 py-2 font-mono">
          <span className="text-muted block text-[10px] tracking-wider uppercase">
            In pools
          </span>
          <span className="text-foreground text-sm font-semibold tabular-nums">
            <AnimatedNumber
              value={totals.balanceUsdc}
              suffix=" USDC"
              decimals={2}
              duration={1}
            />
          </span>
        </div>

        <div className="px-3.5 py-2 font-mono">
          <span className="text-muted block text-[10px] tracking-wider uppercase">
            Cover promised
          </span>
          <span className="text-foreground text-sm font-semibold tabular-nums">
            <AnimatedNumber
              value={totals.utilizationPct}
              suffix="%"
              decimals={1}
              duration={1}
            />
          </span>
        </div>

        <div className="px-3.5 py-2 font-mono">
          <span className="text-muted block text-[10px] tracking-wider uppercase">
            Awaiting approval
          </span>
          <span
            className={`text-sm font-semibold tabular-nums ${
              totals.pendingApprovals > 0
                ? "text-warning-light"
                : "text-success-light"
            }`}
          >
            <AnimatedNumber value={totals.pendingApprovals} duration={0.8} />
          </span>
        </div>

        <div className="px-3.5 py-2 font-mono">
          <span className="text-muted block text-[10px] tracking-wider uppercase">
            Fraud checks paid
          </span>
          <span className="text-brand-muted text-sm font-semibold tabular-nums">
            <AnimatedNumber
              value={totals.x402SpentUsdc}
              prefix="$"
              decimals={2}
              duration={1}
            />
          </span>
        </div>
      </div>
      )}
    </motion.div>
  );
}
