"use client";

import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import type { InsurerView } from "@taintzero/types";
import { getInsurer3DModel } from "@/lib/agents/models";
import { useAgentsDashboard } from "@/lib/queries/agents";
import { Skeleton } from "@taintzero/ui";
import { InlineError } from "@/components/shared/QueryErrors";

/** One line on how an insurer prices, from its served settings. */
function summary(i: InsurerView): string {
  const s = i.settings;
  const groups = s.groups.join(", ");
  const data =
    s.fraudCheck === "sell" ? "It sells its own fraud check to the others." : s.fraudCheck === "buy" ? "It buys a fraud check over x402 when no salary is shown." : "It uses no outside data.";
  return `A ${i.style} insurer: covers risk groups ${groups}, lets its model move a price ±${s.bandPct}%, and stops quoting at ${s.stopLinePct}% pool use. ${data}`;
}

export function ThreeAgentRow() {
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const { data, isLoading, isError, error, refetch, isFetching } = useAgentsDashboard();
  const insurers = data?.insurers ?? [];

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const handleToggle = (ens: string) => {
    setSelectedAgent((prev) => (prev === ens ? null : ens));
  };

  return (
    <section className="border-tint/[0.06] relative z-10 w-full py-32">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="text-center"
        >
          <h2 className="text-foreground text-3xl font-light tracking-tight sm:text-4xl">
            Three insurers compete for every trade.
          </h2>

          <p className="text-muted mx-auto mt-3 max-w-xl text-sm leading-relaxed font-light">
            Each runs its own pool and its own view of risk, and posts a signed
            price for every trade. Code checks every offer before it is signed;
            the contracts enforce the limits.
          </p>
        </motion.div>

        {!data && isError && (
          <InlineError
            className="mx-auto mt-12 max-w-xl"
            message={`The insurers' live settings couldn't be loaded: ${error.message}`}
            onRetry={() => void refetch()}
            busy={isFetching}
          />
        )}
        <div className="mt-20 grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-8">
          {isLoading &&
            [0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col">
                <Skeleton className="h-64 w-full rounded-2xl" />
                <Skeleton className="mt-4 h-5 w-40 rounded" />
                <Skeleton className="mt-2 h-10 w-full rounded" />
              </div>
            ))}
          {insurers.map((dept, index) => {
            const isSelected = selectedAgent === dept.ens;
            const { Component: AgentComponent, color } = getInsurer3DModel(
              dept.key,
            );

            return (
              <motion.div
                key={dept.ens}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: index * 0.08 }}
                onClick={() => handleToggle(dept.ens)}
                className="group flex cursor-pointer flex-col"
              >
                <div className="relative h-64 w-full">
                  {isMounted ? (
                    <AgentComponent
                      color={color}
                      isSelected={isSelected}
                      showTooltip={false}
                      className="h-full w-full"
                      style={{ minHeight: "100%", height: "100%" }}
                    />
                  ) : (
                    <div className="h-full w-full" />
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-baseline gap-2">
                  <span
                    className={`text-base font-semibold tracking-tight transition-colors ${
                      isSelected
                        ? "text-brand"
                        : "text-foreground group-hover:text-brand"
                    }`}
                  >
                    {dept.name}
                  </span>
                  <span className="text-muted font-mono text-xs">
                    · {dept.ens}
                  </span>
                </div>

                <p className="text-muted mt-2 text-xs leading-relaxed font-light">
                  {summary(dept)}
                </p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
