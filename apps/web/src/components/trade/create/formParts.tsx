"use client";

import React from "react";
import { Bot } from "lucide-react";
import { SelectModal } from "@taintzero/ui";
import type { TradeTokenSymbol } from "@taintzero/types";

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
      className="bg-tab-track grid gap-1 rounded-xl p-1"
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
                ? "bg-tab-active text-tab-active-fg ring-tab-active-ring shadow-sm ring-1"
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

/** A dropdown entry. Disabled entries may be values the form can't hold yet (e.g. upcoming tokens). */
export type ChipOption<T extends string> =
  | { value: T; disabled?: false; note?: string; detail?: string }
  | { value: string; disabled: true; note?: string; detail?: string };

/** Currency/token chip inside an amount input. Opens a modal list of choices. */
export function ChipMenu<T extends string>({
  value,
  options,
  onChange,
  title,
  description,
}: {
  value: T;
  options: readonly ChipOption<T>[];
  onChange: (next: T) => void;
  /** Modal heading, e.g. "Choose crypto". */
  title: string;
  description?: string;
}) {
  return (
    <SelectModal
      value={value}
      options={options}
      title={title}
      description={description}
      ariaLabel={title}
      triggerClassName="bg-tint/[0.06] text-foreground hover:bg-tint/[0.1] flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3 sm:py-2 sm:text-sm"
      onChange={(next) => {
        const opt = options.find((o) => o.value === next);
        if (opt && !opt.disabled) onChange(opt.value);
      }}
    />
  );
}

/** Token choices for the amount chip: tradable tokens first, then upcoming ones, each with its ₹ rate. */
export function tokenChipOptions(config: {
  tokens: readonly { id: TradeTokenSymbol; rateInr: number }[];
  upcomingTokens: readonly { id: string; rateInr: number; note: string }[];
}): ChipOption<TradeTokenSymbol>[] {
  return [
    ...config.tokens.map((t) => ({
      value: t.id,
      detail: formatRate(t.rateInr),
    })),
    ...config.upcomingTokens.map((t) => ({
      value: t.id,
      disabled: true as const,
      note: t.note,
      detail: formatRate(t.rateInr),
    })),
  ];
}

/** ₹ per token: paise for small rates, whole rupees for large ones. */
export function formatRate(inr: number): string {
  const digits = inr >= 1000 ? 0 : 2;
  return `₹${inr.toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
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
