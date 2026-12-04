"use client";

import React, { useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowUpRight,
  ArrowDownLeft,
  ChevronDown,
  Check,
  Minus,
  Plus,
  Loader2,
  Shield,
} from "lucide-react";
import type { TradeSide } from "@taintzero/types";
import type { TradeOrderFormValues } from "@/lib/schemas/trade";
import { TRADE_BUILDER_CONFIG } from "@/lib/mock/data";

export interface OrderFormCardProps {
  onSideChange: (side: TradeSide) => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  targetHighlight: string | null;
  onSwitchToPreview?: () => void;
}

const inputBase =
  "border-tint/[0.1] bg-transparent text-foreground placeholder:text-subtle focus:border-brand rounded-xl border transition-colors focus:outline-none";

function Highlight({
  id,
  active,
  children,
}: {
  id: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      id={id}
      className={`rounded-2xl transition-all duration-300 ${
        active ? "bg-brand/[0.08] ring-1 ring-brand/40 p-1.5" : ""
      }`}
    >
      {children}
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5 sm:space-y-2">
      <label className="text-foreground-muted block text-xs font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

export function OrderFormCard({
  onSideChange,
  onSubmit,
  isSubmitting,
  targetHighlight,
  onSwitchToPreview,
}: OrderFormCardProps) {
  const config = TRADE_BUILDER_CONFIG;
  const [windowMenuOpen, setWindowMenuOpen] = useState(false);
  const [tokenMenuOpen, setTokenMenuOpen] = useState(false);

  const {
    register,
    setValue,
    formState: { errors, isValid },
  } = useFormContext<TradeOrderFormValues>();
  const values = useWatch<TradeOrderFormValues>();

  const side = values.side ?? "sell";
  const tokenSymbol = values.tokenSymbol ?? "USDT";
  const inrAmount = values.inrAmount ?? 0;
  const rate = values.rate ?? config.rateConfig.defaultRate;
  const coverWindow = values.coverWindow ?? "90d";

  const selectedWindow = config.coverWindows.find(
    (w) => w.value === coverWindow
  );
  const parsedInr = Number(inrAmount) || 0;
  const activeRate = rate > 0 ? rate : config.rateConfig.defaultRate;
  const tokenAmount =
    parsedInr > 0 ? (parsedInr / activeRate).toFixed(2) : "0.00";
  const estimatedMinFee = Math.round(parsedInr * 0.0044);
  const estimatedMaxFee = Math.round(parsedInr * 0.0175);

  const isBuySide = side === "buy";
  const canSubmit = isValid && !isSubmitting;

  const primaryLabel = !isValid
    ? "Enter trade amount & UPI ID"
    : isSubmitting
    ? "Creating protected trade..."
    : isBuySide
    ? "Create Buy Order"
    : "Create Protected Trade";

  return (
    <div className="space-y-4">
      <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-4 sm:space-y-6 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-foreground-muted text-xs font-medium">
            Network
          </span>
          <span className="text-foreground flex flex-wrap items-center gap-1.5 text-xs font-medium sm:text-sm">
            <span className="bg-tint/[0.08] flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold">
              {config.network.symbol}
            </span>
            <span>{config.network.name}</span>
            <span className="text-success-light text-xs font-normal">
              · {config.network.statusLabel}
            </span>
          </span>
        </div>

        <Field label="I want to">
          <div className="bg-tint/[0.05] grid grid-cols-2 gap-1 rounded-xl p-1">
            {(
              [
                { key: "sell", Icon: ArrowUpRight, label: "Sell" },
                { key: "buy", Icon: ArrowDownLeft, label: "Buy" },
              ] as const
            ).map(({ key, Icon, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => onSideChange(key)}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors sm:gap-2 sm:py-2.5 sm:text-sm ${
                  side === key
                    ? "bg-surface-elevated text-foreground shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>
                  {label} {tokenSymbol}
                </span>
              </button>
            ))}
          </div>
        </Field>

        <Highlight id="field-amount" active={targetHighlight === "amount"}>
          <Field
            label={isBuySide ? "INR payment amount" : "Trade amount (INR)"}
          >
            <div
              className={`${inputBase} focus-within:border-brand flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3.5`}
            >
              <span className="text-muted text-xl font-semibold sm:text-2xl">
                ₹
              </span>
              <input
                type="number"
                {...register("inrAmount", { valueAsNumber: true })}
                placeholder="0"
                className="text-foreground placeholder:text-subtle w-full min-w-0 bg-transparent text-xl font-semibold tabular-nums focus:outline-none sm:text-2xl"
              />
              <button
                type="button"
                onClick={() =>
                  setValue("inrAmount", 200000, {
                    shouldValidate: true,
                    shouldDirty: true,
                  })
                }
                className="text-brand-muted hover:text-brand shrink-0 px-1 text-xs font-semibold transition-colors"
              >
                MAX
              </button>
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setTokenMenuOpen((p) => !p)}
                  className="bg-tint/[0.06] text-foreground hover:bg-tint/[0.1] flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3 sm:py-2 sm:text-sm"
                >
                  {tokenSymbol}
                  <ChevronDown
                    className={`text-muted h-3.5 w-3.5 transition-transform ${
                      tokenMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                <AnimatePresence>
                  {tokenMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.15 }}
                      className="border-tint/[0.12] bg-surface-elevated absolute top-full right-0 z-30 mt-1.5 w-32 rounded-xl border p-1 shadow-xl"
                    >
                      {(["USDT", "USDC"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setValue("tokenSymbol", t, {
                              shouldValidate: true,
                              shouldDirty: true,
                            });
                            setTokenMenuOpen(false);
                          }}
                          className="text-foreground hover:bg-tint/[0.06] flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm"
                        >
                          {t}
                          {tokenSymbol === t && (
                            <Check className="text-brand h-3.5 w-3.5" />
                          )}
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
            <div className="text-muted mt-1.5 flex items-center justify-between text-xs">
              <span className="font-mono tabular-nums">
                ≈ {tokenAmount} {tokenSymbol}
              </span>
              <span>
                Min ₹{config.rateConfig.minInrLimit.toLocaleString("en-IN")}
              </span>
            </div>
            {errors.inrAmount && (
              <p className="text-danger-light mt-1 text-xs">
                {errors.inrAmount.message}
              </p>
            )}
          </Field>
        </Highlight>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
          <Highlight id="field-window" active={targetHighlight === "window"}>
            <div className="relative">
              <Field label="Cover period">
                <button
                  type="button"
                  onClick={() => setWindowMenuOpen((p) => !p)}
                  className={`${inputBase} hover:border-tint/[0.2] flex h-11 w-full items-center justify-between px-3 text-xs font-medium sm:h-12 sm:px-4 sm:text-sm`}
                >
                  {selectedWindow ? (
                    <span className="flex items-center gap-2 truncate">
                      <span>{selectedWindow.label}</span>
                      <span className="text-muted text-xs font-normal">
                        {selectedWindow.badge}
                      </span>
                    </span>
                  ) : (
                    <span className="text-subtle">Select window</span>
                  )}
                  <ChevronDown
                    className={`text-muted h-4 w-4 shrink-0 transition-transform ${
                      windowMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </Field>

              <AnimatePresence>
                {windowMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.15 }}
                    className="border-tint/[0.12] bg-surface-elevated absolute top-full right-0 left-0 z-20 mt-1.5 rounded-xl border p-1 shadow-xl"
                  >
                    {config.coverWindows.map((opt) => {
                      const active = opt.value === coverWindow;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setValue("coverWindow", opt.value, {
                              shouldValidate: true,
                              shouldDirty: true,
                            });
                            setWindowMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors sm:py-2.5 sm:text-sm ${
                            active
                              ? "bg-tint/[0.07] text-foreground"
                              : "text-foreground-muted hover:bg-tint/[0.04]"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            {opt.label}
                            <span className="text-muted text-xs">
                              {opt.badge}
                            </span>
                          </span>
                          {active && (
                            <Check className="text-brand h-3.5 w-3.5" />
                          )}
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </Highlight>

          <Field label={`Agreed rate (INR / ${tokenSymbol})`}>
            <div
              className={`${inputBase} flex h-11 items-center justify-between pr-2 pl-3 sm:h-12 sm:pl-4`}
            >
              <span className="text-foreground text-xs font-semibold tabular-nums sm:text-sm">
                ₹{rate.toFixed(2)}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Decrease rate"
                  onClick={() =>
                    setValue(
                      "rate",
                      Math.max(
                        config.rateConfig.minRate,
                        Number((rate - config.rateConfig.rateStep).toFixed(2))
                      ),
                      { shouldValidate: true, shouldDirty: true }
                    )
                  }
                  className="text-foreground-muted hover:bg-tint/[0.08] hover:text-foreground flex h-7 w-7 items-center justify-center rounded-lg transition-colors sm:h-8 sm:w-8"
                >
                  <Minus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Increase rate"
                  onClick={() =>
                    setValue(
                      "rate",
                      Number((rate + config.rateConfig.rateStep).toFixed(2)),
                      { shouldValidate: true, shouldDirty: true }
                    )
                  }
                  className="text-foreground-muted hover:bg-tint/[0.08] hover:text-foreground flex h-7 w-7 items-center justify-center rounded-lg transition-colors sm:h-8 sm:w-8"
                >
                  <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                </button>
              </div>
            </div>
          </Field>
        </div>

        <Highlight id="field-upi" active={targetHighlight === "upi"}>
          <Field label={isBuySide ? "Seller UPI ID" : "Your UPI ID"}>
            <input
              type="text"
              {...register("upiId")}
              placeholder="rajesh@okhdfcbank"
              className={`${inputBase} h-11 w-full px-3 text-xs font-medium sm:h-12 sm:px-4 sm:text-sm`}
            />
            {errors.upiId && (
              <p className="text-danger-light mt-1 text-xs">
                {errors.upiId.message}
              </p>
            )}
          </Field>
        </Highlight>
      </section>

      <section className="border-tint/[0.08] bg-surface rounded-2xl border p-4 sm:p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-foreground text-sm font-semibold sm:text-base">
            My position
          </h3>
          {onSwitchToPreview && (
            <button
              type="button"
              onClick={onSwitchToPreview}
              className="text-brand-muted hover:text-brand flex items-center gap-1 text-xs font-medium lg:hidden"
            >
              <Shield className="h-3.5 w-3.5" />
              <span>Inspect Ticket</span>
            </button>
          )}
        </div>

        <dl className="divide-tint/[0.06] mt-3 divide-y text-xs sm:mt-4 sm:text-sm">
          <div className="flex items-center justify-between py-2.5 sm:py-3">
            <dt className="text-muted">Trade value</dt>
            <dd className="text-foreground font-semibold tabular-nums">
              ₹{parsedInr.toLocaleString("en-IN")}
              <span className="text-muted ml-1.5 font-normal sm:ml-2">
                {tokenAmount} {tokenSymbol}
              </span>
            </dd>
          </div>
          <div className="flex items-center justify-between py-2.5 sm:py-3">
            <dt className="text-muted">
              {isBuySide ? "Protected delivery" : "Escrowed collateral"}
            </dt>
            <dd className="text-foreground font-semibold tabular-nums">
              {tokenAmount} {tokenSymbol}
            </dd>
          </div>
          <div className="flex items-center justify-between py-2.5 sm:py-3">
            <dt className="text-muted">Estimated cover fee</dt>
            <dd className="text-foreground text-right font-semibold tabular-nums">
              ₹{estimatedMinFee} – ₹{estimatedMaxFee}
              <span className="text-muted ml-1.5 font-normal sm:ml-2">
                0.44% – 1.75%
              </span>
            </dd>
          </div>
        </dl>

        <button
          type="button"
          disabled={!canSubmit}
          onClick={onSubmit}
          className={`mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors sm:mt-5 sm:h-12 sm:text-sm ${
            canSubmit
              ? "bg-brand text-on-brand hover:bg-brand-hover"
              : "bg-tint/[0.06] text-foreground-secondary cursor-not-allowed opacity-70"
          }`}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>
                {isBuySide
                  ? "Creating buy order..."
                  : "Creating protected trade..."}
              </span>
            </>
          ) : (
            <>
              <span>{primaryLabel}</span>
              {canSubmit && <ArrowUpRight className="h-4 w-4 shrink-0" />}
            </>
          )}
        </button>
      </section>
    </div>
  );
}
