"use client";

import React, { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { MorphingAgentBlock } from "@taintzero/ui";
import type { UnderwriterChoice, UnderwriterTier } from "@taintzero/types";
import { getInsurerModel } from "@/lib/agents/models";

/**
 * Insurer names in a column; the picked insurer's 3D shape on the right.
 * Switching insurer morphs the shape instead of swapping it.
 */
export function UnderwriterPicker({
  value,
  tiers,
  onChange,
}: {
  value: UnderwriterChoice;
  tiers: readonly UnderwriterTier[];
  onChange: (id: UnderwriterChoice) => void;
}) {
  const reduceMotion = useReducedMotion();
  // WebGL only runs in the browser; render the canvas after mount.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const model = getInsurerModel(value);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-stretch gap-3 sm:gap-4">
      <div
        role="radiogroup"
        aria-label="Underwriter"
        className="flex flex-col gap-2"
      >
        {tiers.map((tier) => {
          const active = tier.id === value;
          const color = getInsurerModel(tier.id).color;
          return (
            <button
              key={tier.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(tier.id)}
              className={`flex flex-1 items-center gap-2.5 rounded-xl border px-3 py-3 text-left text-sm font-semibold transition-colors ${
                active
                  ? "border-brand/50 bg-brand/[0.07] text-foreground"
                  : "border-tint/[0.1] text-foreground-muted hover:border-tint/[0.2] hover:text-foreground"
              }`}
            >
              <span
                aria-hidden
                className="h-2 w-2 shrink-0 rounded-full transition-opacity"
                style={{ backgroundColor: color, opacity: active ? 1 : 0.35 }}
              />
              {tier.name}
            </button>
          );
        })}
      </div>

      <div className="relative h-44 sm:h-48" aria-hidden>
        {mounted && (
          <MorphingAgentBlock
            agentKey={model.agentKey}
            color={model.color}
            enableOrbit={false}
            showTooltip={false}
            reducedMotion={Boolean(reduceMotion)}
            className="h-full w-full"
            style={{ minHeight: "100%", height: "100%" }}
          />
        )}
      </div>
    </div>
  );
}
