import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, ChevronDown, XCircle } from "lucide-react";
import { EASE } from "@/components/trade/create/formParts";

/**
 * One step of the trade. The step in progress is open with a brand border; a finished step folds to one line with its
 * result and opens on click; a failed step stays open.
 */
export function StepCard({
  icon: Icon,
  title,
  state,
  summary,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  state: "done" | "active" | "failed";
  /** The result in a few words, shown on the folded line. */
  summary?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [openDone, setOpenDone] = useState(false);
  const foldable = state === "done";
  const open = !foldable || openDone;
  const border = state === "active" ? "border-brand/35 shadow-[0_0_0_4px_var(--color-brand-wash)]" : state === "failed" ? "border-danger/30" : "border-tint/[0.08]";

  return (
    <motion.section
      layout="position"
      variants={{ hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } } }}
      className={`bg-surface rounded-2xl border transition-[border-color,box-shadow] duration-300 ${border}`}
    >
      <button
        type="button"
        disabled={!foldable}
        onClick={() => setOpenDone((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-4 text-left disabled:cursor-default sm:px-6 sm:py-5"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
              state === "active" ? "bg-brand/15 text-brand" : state === "failed" ? "bg-danger/15 text-danger-light" : "bg-success/15 text-success-light"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0">
            <span className="text-foreground block text-sm font-semibold sm:text-base">{title}</span>
            <AnimatePresence initial={false}>
              {foldable && !open && summary && (
                <motion.span
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: EASE }}
                  className="text-muted block truncate text-xs"
                >
                  {summary}
                </motion.span>
              )}
            </AnimatePresence>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {state === "done" && <CheckCircle2 className="text-success-light h-4 w-4" aria-label="Done" />}
          {state === "failed" && <XCircle className="text-danger-light h-4 w-4" aria-label="Stopped" />}
          {foldable && (
            <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.25, ease: EASE }}>
              <ChevronDown className="text-muted h-4 w-4" />
            </motion.span>
          )}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="space-y-4 px-4 pb-4 sm:px-6 sm:pb-6">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
