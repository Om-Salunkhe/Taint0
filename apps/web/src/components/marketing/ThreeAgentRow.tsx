"use client";

import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { getAgent3DModel } from "@/lib/agents/models";
import { useFirmOverview } from "@/lib/queries/firm";

export function ThreeAgentRow() {
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const { data: firm } = useFirmOverview();
  const departments = firm?.departments ?? [];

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
            One underwriting firm. Three separated powers.
          </h2>

          <p className="text-muted mx-auto mt-3 max-w-xl text-sm leading-relaxed font-light">
            Instead of bots undercutting their own balance sheet, three
            specialized departments govern one shared pool under on-chain
            Bloxchain guardrails.
          </p>
        </motion.div>

        <div className="mt-20 grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-8">
          {departments.map((dept, index) => {
            const isSelected = selectedAgent === dept.ens;
            const { Component: AgentComponent, color } = getAgent3DModel(
              dept.ens,
              index,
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
                  {dept.summary}
                </p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
