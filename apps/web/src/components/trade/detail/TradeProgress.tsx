"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, X } from "lucide-react";
import type { TradeDetail } from "@taintzero/types";
import { EASE } from "@/components/trade/create/formParts";
import { STEPS, progressOf, stepState } from "./tradeView";

/** The trade's path: a fill that grows to the current step and a marker that slides between steps. */
export function TradeProgress({ trade }: { trade: TradeDetail }) {
  const reduceMotion = useReducedMotion();
  const p = progressOf(trade);
  const last = STEPS.length - 1;
  const fill = Math.min(p.current, last) / last;

  return (
    <nav aria-label="Trade progress" className="relative px-1">
      <div className="bg-tint/[0.08] absolute top-[13px] right-[calc(100%/12)] left-[calc(100%/12)] h-0.5 rounded-full">
        <motion.div
          initial={reduceMotion ? false : { scaleX: 0 }}
          animate={{ scaleX: fill }}
          transition={{ duration: 0.6, ease: EASE }}
          style={{ originX: 0 }}
          className={`h-full rounded-full ${p.failed ? "bg-danger/60" : "bg-brand"}`}
        />
      </div>
      <ol className="relative grid grid-cols-6">
        {STEPS.map((label, i) => {
          const s = stepState(i, p);
          return (
            <li key={label} className="flex flex-col items-center gap-1.5" aria-current={s === "active" ? "step" : undefined}>
              <span className="relative flex h-7 w-7 items-center justify-center">
                {(s === "active" || s === "failed") && (
                  <motion.span
                    layoutId="trade-progress-marker"
                    transition={{ type: "spring", stiffness: 420, damping: 36 }}
                    className={`absolute inset-0 rounded-full ring-4 ${s === "failed" ? "ring-danger/20" : "ring-brand/20"}`}
                  />
                )}
                <motion.span
                  initial={false}
                  animate={{ scale: s === "upcoming" ? 0.82 : 1 }}
                  transition={{ duration: 0.25, ease: EASE }}
                  className={`relative flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors ${
                    s === "done"
                      ? "border-brand bg-brand text-on-brand"
                      : s === "active"
                        ? "border-brand bg-surface text-brand"
                        : s === "failed"
                          ? "border-danger bg-danger/15 text-danger-light"
                          : "border-tint/[0.12] bg-surface text-subtle"
                  }`}
                >
                  {s === "done" ? (
                    <motion.span initial={reduceMotion ? false : { scale: 0, rotate: -45 }} animate={{ scale: 1, rotate: 0 }} transition={{ duration: 0.3, ease: EASE }}>
                      <Check className="h-3.5 w-3.5" strokeWidth={3} />
                    </motion.span>
                  ) : s === "failed" ? (
                    <X className="h-3.5 w-3.5" strokeWidth={3} />
                  ) : s === "active" ? (
                    <span className="bg-brand relative flex h-2 w-2 rounded-full">
                      <span className="bg-brand absolute inset-0 animate-ping rounded-full opacity-60" />
                    </span>
                  ) : (
                    i + 1
                  )}
                </motion.span>
              </span>
              <span
                className={`text-center text-[10px] font-medium sm:text-xs ${
                  s === "active" ? "text-foreground" : s === "failed" ? "text-danger-light" : s === "done" ? "text-foreground-secondary" : "text-subtle"
                }`}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
