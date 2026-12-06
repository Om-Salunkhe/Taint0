"use client";

import React, { useEffect, useId, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Tag } from "@taintzero/ui";
import type { InsurerKey, InsurerView } from "@taintzero/types";
import { getInsurer3DModel } from "@/lib/agents/models";

interface PoolsSectionProps {
  insurers: InsurerView[];
  selectedFilter: string;
  onSelect: (key: InsurerKey | "all") => void;
}

const STYLE_TAG: Record<InsurerView["style"], "success" | "brand" | "warning"> = {
  careful: "success",
  balanced: "brand",
  bold: "warning",
};

const usdc = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const pct = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

function summary(i: InsurerView): string {
  const s = i.settings;
  const fraud =
    s.fraudCheck === "sell" ? "sells fraud checks" : s.fraudCheck === "buy" ? "buys fraud checks" : "no outside data";
  return `Covers group ${s.groups.join(", ")} · ${pct(s.marginBps)} margin · AI may adjust price ±${s.bandPct}% · stops quoting at ${s.stopLinePct}% pool use · ${fraud}`;
}

export function PoolsSection({ insurers, selectedFilter, onSelect }: PoolsSectionProps) {
  const headingId = useId();
  const reduceMotion = useReducedMotion();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  return (
    <section aria-labelledby={headingId} className="w-full space-y-3 py-2">
      <h2 id={headingId} className="sr-only">
        Insurer pools
      </h2>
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
        {insurers.map((ins) => {
          const isSelected = selectedFilter === ins.key;
          const { Component: AgentModel, color } = getInsurer3DModel(ins.key);
          const description = summary(ins);

          return (
            <motion.div
              key={ins.key}
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              onClick={() => onSelect(isSelected ? "all" : ins.key)}
              className="group relative flex cursor-pointer flex-col p-2 text-left"
            >
              <div className="relative h-64 w-full">
                {isMounted ? (
                  <AgentModel
                    title={ins.name}
                    description={description}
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
                      isSelected ? "text-brand" : "text-foreground group-hover:text-brand"
                    }`}
                  >
                    {ins.name}
                  </span>
                  <span className="text-muted font-mono text-xs">· {ins.ens}</span>
                </div>

                <Tag variant={ins.paused ? "danger" : STYLE_TAG[ins.style]} size="sm" dot={isSelected} className="capitalize">
                  {ins.paused ? "Paused" : ins.style}
                </Tag>
              </div>

              <dl className="mt-3 grid grid-cols-3 gap-2 font-mono text-xs">
                <div>
                  <dt className="text-muted text-[10px] uppercase">Pool</dt>
                  <dd className="text-foreground tabular-nums">
                    {ins.pool ? `${usdc(ins.pool.balanceUsdc)} USDC` : <span className="text-muted">Unavailable</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted text-[10px] uppercase">Promised</dt>
                  <dd className="text-foreground tabular-nums">
                    {ins.pool ? `${ins.pool.utilizationPct}% / ${ins.settings.stopLinePct}%` : <span className="text-muted">Unavailable</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted text-[10px] uppercase">Policies</dt>
                  <dd className="text-foreground tabular-nums">
                    {ins.scorecard.activePolicies} live · {ins.scorecard.totalPolicies}
                  </dd>
                </div>
              </dl>

              <p className="text-muted mt-2 text-xs leading-relaxed font-light">
                {ins.paused
                  ? `Paused until ${new Date(ins.paused.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. ${ins.paused.reason}`
                  : ins.poolError
                    ? "Pool balance couldn't be read right now."
                    : description}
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
