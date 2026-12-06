"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, FileText, Info, Shield } from "lucide-react";
import type { TradeRole } from "@taintzero/types";

export const EASE = [0.22, 1, 0.36, 1] as const;

export const inputBase =
  "border-tint/[0.1] bg-transparent text-foreground placeholder:text-subtle focus:border-brand rounded-xl border transition-colors focus:outline-none";

/** Fields the preview ticket can jump to. */
export type JumpTarget = "amount" | "price" | "upi" | "cover" | "level" | "buyer";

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
        <span className="text-foreground-muted block text-xs font-medium">{label}</span>
        {hint && <span className="text-muted text-right text-[11px]">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function FieldError({ message }: { message?: string }) {
  return (
    <AnimatePresence initial={false}>
      {message && (
        <motion.p
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.2, ease: EASE }}
          className="text-danger-light mt-1 overflow-hidden text-xs"
        >
          {message}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

/** Wraps a field so the preview ticket can scroll to it and flash it. */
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
      className={`rounded-2xl transition-all duration-300 ${active ? "bg-brand/[0.08] ring-brand/40 p-1.5 ring-1" : ""}`}
    >
      {children}
    </div>
  );
}

/** Equal-width option buttons; the active one is raised, and slides between options. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  layoutId,
}: {
  value: T;
  options: readonly { value: T; label: React.ReactNode }[];
  onChange: (next: T) => void;
  ariaLabel: string;
  /** Unique per control on the page, so the raised pill animates between options. */
  layoutId?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="bg-tab-track grid gap-1 rounded-xl p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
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
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors sm:text-sm ${
              active ? "text-tab-active-fg" : "text-muted hover:text-foreground"
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
                className="bg-tab-active ring-tab-active-ring absolute inset-0 rounded-lg shadow-sm ring-1"
              />
            )}
            <span className="relative flex flex-col items-center gap-0.5">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** "I want to: Sell USDC / Buy USDC". */
export function SideSwitch({
  role,
  onChange,
  token,
}: {
  role: TradeRole;
  onChange: (role: TradeRole) => void;
  token: string;
}) {
  return (
    <Field label="I want to">
      <Segmented<TradeRole>
        ariaLabel="Side"
        layoutId="side-switch"
        value={role}
        onChange={onChange}
        options={[
          {
            value: "seller",
            label: (
              <span className="flex items-center gap-1.5 py-0.5">
                <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                Sell {token}
              </span>
            ),
          },
          {
            value: "buyer",
            label: (
              <span className="flex items-center gap-1.5 py-0.5">
                <ArrowDownLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                Buy {token}
              </span>
            ),
          },
        ]}
      />
    </Field>
  );
}

/** The network line at the top of the form card. */
export function NetworkRow({ network, ready }: { network: string; ready: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-foreground-muted text-xs font-medium">Network</span>
      <span className="text-foreground flex flex-wrap items-center gap-1.5 text-xs font-medium sm:text-sm">
        <span className="bg-tint/[0.08] flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold">
          ℏ
        </span>
        <span className="capitalize">Hedera {network}</span>
        <span className={`text-xs font-normal ${ready ? "text-success-light" : "text-warning-light"}`}>
          · {ready ? "Contracts live" : "Contracts not available yet"}
        </span>
      </span>
    </div>
  );
}

export function Notice({ tone, children }: { tone: "warning" | "info"; children: React.ReactNode }) {
  const Icon = tone === "warning" ? AlertTriangle : Info;
  return (
    <motion.p
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }}
      transition={{ duration: 0.3, ease: EASE }}
      className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
        tone === "warning"
          ? "border-warning/30 bg-warning/10 text-warning-light"
          : "border-tint/[0.08] bg-surface text-muted"
      }`}
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{children}</span>
    </motion.p>
  );
}

/** Animates its height to fit its content, so swapping what's inside doesn't make the page jump. */
export function AutoHeight({
  children,
  className,
  innerClassName,
}: {
  children: React.ReactNode;
  className?: string;
  /** Padding goes here (it is measured); margins go in `className`. */
  innerClassName?: string;
}) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");

  useEffect(() => {
    const el = inner.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.getBoundingClientRect().height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <motion.div
      initial={false}
      animate={{ height }}
      transition={{ duration: 0.3, ease: EASE }}
      className={`overflow-hidden ${className ?? ""}`}
    >
      <div ref={inner} className={innerClassName}>
        {children}
      </div>
    </motion.div>
  );
}

/** Mobile tabs, plus the ticket's "jump to this field" flash. */
export function useOrderLayout() {
  const [mobileTab, setMobileTab] = useState<"form" | "preview">("form");
  const [highlight, setHighlight] = useState<JumpTarget | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const jumpTo = useCallback((target: JumpTarget) => {
    setMobileTab("form");
    if (timeout.current) clearTimeout(timeout.current);
    setHighlight(target);
    timeout.current = setTimeout(() => setHighlight(null), 1200);
    setTimeout(() => {
      document.getElementById(`field-${target}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }, []);

  return { mobileTab, setMobileTab, highlight, jumpTo };
}

const columnVariants = {
  hidden: { opacity: 0, y: 14 },
  visible: (i: number) => ({ opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE, delay: i * 0.08 } }),
};

/** Form on the left, ticket on the right; tabs between them on small screens. */
export function OrderLayout({
  mobileTab,
  onMobileTab,
  form,
  preview,
}: {
  mobileTab: "form" | "preview";
  onMobileTab: (tab: "form" | "preview") => void;
  form: React.ReactNode;
  preview: React.ReactNode;
}) {
  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="border-tint/[0.08] bg-tab-track grid grid-cols-2 gap-1 rounded-xl border p-1 lg:hidden">
        {(
          [
            { key: "form", Icon: FileText, label: "Order details" },
            { key: "preview", Icon: Shield, label: "Shield ticket" },
          ] as const
        ).map(({ key, Icon, label }) => (
          <button
            key={key}
            type="button"
            onClick={() => onMobileTab(key)}
            className={`relative flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              mobileTab === key ? "text-tab-active-fg" : "text-muted hover:text-foreground"
            }`}
          >
            {mobileTab === key && (
              <motion.span
                layoutId="mobile-order-tab"
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
                className="bg-tab-active ring-tab-active-ring absolute inset-0 rounded-lg shadow-sm ring-1"
              />
            )}
            <Icon className="relative h-3.5 w-3.5" />
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <motion.div
          custom={0}
          variants={columnVariants}
          initial="hidden"
          animate="visible"
          className={`space-y-4 lg:col-span-7 ${mobileTab === "form" ? "block" : "hidden lg:block"}`}
        >
          {form}
        </motion.div>
        <motion.div
          custom={1}
          variants={columnVariants}
          initial="hidden"
          animate="visible"
          className={`space-y-4 lg:sticky lg:top-24 lg:col-span-5 ${mobileTab === "preview" ? "block" : "hidden lg:block"}`}
        >
          {preview}
        </motion.div>
      </div>
    </div>
  );
}

/** One "My position" line. `value === null` shows a loading bar. */
export interface PositionRow {
  label: string;
  value: React.ReactNode | null;
  sub?: React.ReactNode;
}

export function PositionCard({
  rows,
  onInspect,
  children,
}: {
  rows: PositionRow[];
  onInspect: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="border-tint/[0.08] bg-surface rounded-2xl border p-4 sm:p-6">
      <div className="flex items-center justify-between">
        <h3 className="text-foreground text-sm font-semibold sm:text-base">My position</h3>
        <button
          type="button"
          onClick={onInspect}
          className="text-brand-muted hover:text-brand flex items-center gap-1 text-xs font-medium lg:hidden"
        >
          <Shield className="h-3.5 w-3.5" />
          <span>Inspect ticket</span>
        </button>
      </div>
      <dl className="divide-tint/[0.06] mt-3 divide-y text-xs sm:mt-4 sm:text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3 py-2.5 sm:py-3">
            <dt className="text-muted">{row.label}</dt>
            <dd className="text-foreground text-right font-semibold tabular-nums">
              {row.value === null ? (
                <span className="bg-tint/[0.08] inline-block h-4 w-24 animate-pulse rounded" />
              ) : (
                row.value
              )}
              {row.sub && row.value !== null && (
                <span className="text-muted ml-1.5 font-normal sm:ml-2">{row.sub}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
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

/** Hours as the form shows them: "7 days", "12 h". */
export function hoursLabel(h: number): string {
  if (h % 24 === 0) return `${h / 24} day${h === 24 ? "" : "s"}`;
  return `${h} h`;
}
