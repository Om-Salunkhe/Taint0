"use client";

import React, { useEffect, useId, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Tag } from "@taintzero/ui";
import type { UnderwriterPool } from "@taintzero/types";
import { getAgent3DModel } from "@/lib/agents/models";

interface PoolsSectionProps {
  pools: UnderwriterPool[];
  selectedFilter: string;
  onSelect: (ens: string) => void;
}

function getDepartmentMeta(ens: string): {
  role: string;
  variant: "success" | "brand" | "warning";
  hoverData: string;
} {
  if (ens.includes("treasury")) {
    return {
      role: "Liquidity & Spend",
      variant: "success",
      hoverData:
        "Utilization: 20% / 80% cap · Auto Limit: ₹2L · Gates x402 spend",
    };
  }
  if (ens.includes("actuary")) {
    return {
      role: "Pricing & Risk Cap",
      variant: "brand",
      hoverData:
        "Formula: PD×LGD + r_cap·U² + M · Risk Cap: 10.0% · Margin: 0.25%",
    };
  }
  return {
    role: "Subrogation & Lien",
    variant: "warning",
    hoverData: "Upfront SLA: 4.2s · RBI Window: 20d · Write-Off: 2-of-2",
  };
}

export function PoolsSection({
  pools,
  selectedFilter,
  onSelect,
}: PoolsSectionProps) {
  const headingId = useId();
  const reduceMotion = useReducedMotion();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  return (
    <section aria-labelledby={headingId} className="w-full space-y-3 py-2">
      <div className="flex items-center justify-between text-xs">
        {selectedFilter !== "all" && (
          <button
            type="button"
            onClick={() => onSelect("all")}
            className="text-brand-muted hover:text-brand font-mono text-xs transition-colors"
          >
            Clear filter
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
        {pools.map((pool, index) => {
          const isSelected = selectedFilter === pool.ens;
          const { Component: AgentModel, color } = getAgent3DModel(
            pool.ens,
            index,
          );
          const meta = getDepartmentMeta(pool.ens);

          return (
            <motion.div
              key={pool.id}
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              onClick={() => onSelect(isSelected ? "all" : pool.ens)}
              className="group relative flex cursor-pointer flex-col p-2 text-left"
            >
              <div className="relative h-64 w-full">
                {isMounted ? (
                  <AgentModel
                    title={pool.name}
                    description={meta.hoverData}
                    color={color}
                    isSelected={isSelected}
                    className="h-full w-full"
                    style={{ minHeight: "100%", height: "100%" }}
                  />
                ) : (
                  <div className="h-full w-full" />
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    className={`text-base font-semibold tracking-tight transition-colors ${
                      isSelected
                        ? "text-brand"
                        : "text-foreground group-hover:text-brand"
                    }`}
                  >
                    {pool.name}
                  </span>
                  <span className="text-muted font-mono text-xs">
                    · {pool.ens}
                  </span>
                </div>

                <Tag variant={meta.variant} size="sm" dot={isSelected}>
                  {meta.role}
                </Tag>
              </div>

              <p className="text-muted mt-2 text-xs leading-relaxed font-light">
                {pool.strategyBio}
              </p>

              {isSelected && (
                <motion.span
                  layoutId="pool-selection-indicator"
                  className="bg-brand absolute right-2 bottom-0 left-2 h-0.5 rounded-full"
                  transition={{ type: "spring", stiffness: 380, damping: 32 }}
                />
              )}
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}
