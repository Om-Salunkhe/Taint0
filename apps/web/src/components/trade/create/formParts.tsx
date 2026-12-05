"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bot, Check, ChevronDown } from "lucide-react";

export type JumpTarget = "amount" | "window" | "underwriter" | "upi";

export const inputBase =
  "border-tint/[0.1] bg-transparent text-foreground placeholder:text-subtle focus:border-brand rounded-xl border transition-colors focus:outline-none";

/** Wraps a field so the preview ticket can scroll to and flash it. */
export function Highlight({
  id,
  active,
  children,
}: {
  id: JumpTarget;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      id={`field-${id}`}
      className={`rounded-2xl transition-all duration-300 ${
        active ? "bg-brand/[0.08] ring-brand/40 p-1.5 ring-1" : ""
      }`}
    >
      {children}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5 sm:space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-foreground-muted block text-xs font-medium">
          {label}
        </span>
        {hint && <span className="text-muted text-[11px]">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-danger-light mt-1 text-xs">{message}</p>;
}

/** Equal-width option buttons; the active one is raised. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: readonly { value: T; label: React.ReactNode }[];
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="bg-tint/[0.05] grid gap-1 rounded-xl p-1"
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
      }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors sm:text-sm ${
              active
                ? "bg-surface-elevated text-foreground shadow-sm"
                : "text-muted hover:text-foreground"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/** Small dropdown for a currency/token chip inside an amount input. */
export function ChipMenu<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; disabled?: boolean; note?: string }[];
  onChange: (next: T) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-expanded={open}
        className="bg-tint/[0.06] text-foreground hover:bg-tint/[0.1] flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3 sm:py-2 sm:text-sm"
      >
        {value}
        <ChevronDown
          className={`text-muted h-3.5 w-3.5 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
            className="border-tint/[0.12] bg-surface-elevated absolute top-full right-0 z-30 mt-1.5 w-36 rounded-xl border p-1 shadow-xl"
          >
            {options.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={opt.disabled}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className="text-foreground hover:bg-tint/[0.06] flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
              >
                <span>{opt.value}</span>
                {opt.note ? (
                  <span className="text-muted text-[10px]">{opt.note}</span>
                ) : (
                  value === opt.value && (
                    <Check className="text-brand h-3.5 w-3.5" />
                  )
                )}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The agent's rate. Read-only by design: nobody negotiates it. */
export function AgentRateBadge({
  rate,
  token,
}: {
  rate: number;
  token: string;
}) {
  return (
    <span className="border-brand/25 bg-brand/[0.07] text-brand-muted inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium">
      <Bot className="h-3 w-3" />
      <span>Agent rate</span>
      <span className="text-foreground font-mono tabular-nums">
        ₹{rate.toFixed(2)}/{token}
      </span>
    </span>
  );
}

export function formatCrypto(n: number): string {
  return n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatInr(n: number): string {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}
