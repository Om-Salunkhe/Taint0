"use client";

import React from "react";

export const inputBase =
  "border-tint/[0.1] bg-transparent text-foreground placeholder:text-subtle focus:border-brand rounded-xl border transition-colors focus:outline-none";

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

export function formatUsdc(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export function formatInr(n: number): string {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** Basis points as a percent: 25 → "0.25%". */
export function bpsPct(bps: number): string {
  return `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
}
