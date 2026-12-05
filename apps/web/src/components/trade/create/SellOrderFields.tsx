"use client";

import React from "react";
import { useFormContext } from "react-hook-form";
import { Lock } from "lucide-react";
import type { CoverWindowOption, PremiumSource } from "@taintzero/types";
import type { SellOrderFormValues } from "@/lib/schemas/trade";
import type { SellQuote } from "@/lib/pricing/cover";
import { useTradeConfig } from "./TradeConfigContext";
import {
  AgentRateBadge,
  ChipMenu,
  Field,
  FieldError,
  Highlight,
  Segmented,
  formatCrypto,
  formatInr,
  inputBase,
  type JumpTarget,
} from "./formParts";

const CHANGE = { shouldValidate: true, shouldDirty: true } as const;

export interface SellOrderFieldsProps {
  order: {
    token: "USDT" | "USDC";
    rate: number;
    coverWindow: CoverWindowOption;
    underwriter: SellOrderFormValues["underwriter"];
    premiumSource: PremiumSource;
    quote: SellQuote;
  };
  highlight: JumpTarget | null;
}

export function SellOrderFields({ order, highlight }: SellOrderFieldsProps) {
  const {
    register,
    setValue,
    formState: { errors },
  } = useFormContext<SellOrderFormValues>();
  const { token, quote } = order;
  const { coverWindows, pricing, limits, tokens, orderDefaults } =
    useTradeConfig();
  const tokenOptions = tokens.map((t) => ({ value: t.id }));

  return (
    <>
      <Highlight id="amount" active={highlight === "amount"}>
        <Field
          label="You sell"
          hint={<AgentRateBadge rate={order.rate} token={token} />}
        >
          <div
            className={`${inputBase} focus-within:border-brand flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3.5`}
          >
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              {...register("cryptoAmount", { valueAsNumber: true })}
              placeholder="0.00"
              aria-label={`Amount of ${token} to sell`}
              className="text-foreground placeholder:text-subtle w-full min-w-0 bg-transparent text-xl font-semibold tabular-nums focus:outline-none sm:text-2xl"
            />
            <ChipMenu
              value={token}
              options={tokenOptions}
              onChange={(t) => setValue("tokenSymbol", t, CHANGE)}
            />
          </div>
          <div className="text-muted mt-1.5 flex items-center justify-between text-xs">
            <span className="font-mono tabular-nums">
              ≈ {formatInr(quote.receiveInr)} INR
            </span>
            <span>
              Min {limits.sell.minCrypto} {token}
            </span>
          </div>
          <FieldError message={errors.cryptoAmount?.message} />
        </Field>
      </Highlight>

      <Highlight id="window" active={highlight === "window"}>
        <Field label="Cover period" hint="Longer cover, higher premium">
          <Segmented
            ariaLabel="Cover period"
            value={order.coverWindow}
            onChange={(w) => setValue("coverWindow", w, CHANGE)}
            options={coverWindows.map((w) => ({
              value: w.value,
              label: (
                <>
                  <span>{w.label}</span>
                  <span className="text-muted font-mono text-[10px] font-normal tabular-nums">
                    {pricing.coverWindowPremiumPct[w.value]}%
                  </span>
                </>
              ),
            }))}
          />
        </Field>
      </Highlight>

      <Highlight id="underwriter" active={highlight === "underwriter"}>
        <Field label="Underwriter">
          <div
            role="radiogroup"
            aria-label="Underwriter"
            className="grid grid-cols-2 gap-2"
          >
            {pricing.underwriterTiers.map((tier) => {
              const active = tier.id === order.underwriter;
              const { min, max } = tier.buyerLockPct;
              return (
                <button
                  key={tier.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setValue("underwriter", tier.id, CHANGE)}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? "border-brand/50 bg-brand/[0.07]"
                      : "border-tint/[0.1] hover:border-tint/[0.2]"
                  }`}
                >
                  <span className="text-foreground block text-sm font-semibold">
                    {tier.name}
                  </span>
                  <span className="text-muted mt-0.5 block text-[11px] leading-snug">
                    {tier.summary}
                  </span>
                  <span className="text-foreground-muted mt-2 inline-flex items-center gap-1 text-[11px]">
                    <Lock className="h-3 w-3" />
                    Buyer lock {min === max ? `${min}%` : `${min}–${max}%`}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-muted mt-2 text-xs">
            Buyer collateral locked for the cover window:{" "}
            <span className="text-foreground font-mono tabular-nums">
              {lockRange(quote.buyerLockCrypto)} {token}
            </span>
          </p>
        </Field>
      </Highlight>

      <Field label="Pay premium">
        <Segmented
          ariaLabel="Premium source"
          value={order.premiumSource}
          onChange={(p) => setValue("premiumSource", p, CHANGE)}
          options={[
            { value: "deduct", label: "Deduct from crypto" },
            { value: "separate", label: "Pay separately" },
          ]}
        />
        <p className="text-muted mt-2 text-xs tabular-nums">
          {order.premiumSource === "deduct"
            ? `${formatCrypto(
                quote.soldCrypto,
              )} ${token} goes to the buyer, ${formatCrypto(
                quote.premiumCrypto,
              )} ${token} to the pool.`
            : `All ${formatCrypto(
                quote.soldCrypto,
              )} ${token} goes to the buyer; ${formatCrypto(
                quote.premiumCrypto,
              )} ${token} premium is paid from your wallet.`}
        </p>
      </Field>

      <Highlight id="upi" active={highlight === "upi"}>
        <Field label="Your UPI ID">
          <input
            type="text"
            {...register("upiId")}
            placeholder={orderDefaults.sell.upiId}
            className={`${inputBase} h-11 w-full px-3 text-xs font-medium sm:h-12 sm:px-4 sm:text-sm`}
          />
          <FieldError message={errors.upiId?.message} />
        </Field>
      </Highlight>
    </>
  );
}

function lockRange({ min, max }: { min: number; max: number }): string {
  return min === max
    ? formatCrypto(min)
    : `${formatCrypto(min)}–${formatCrypto(max)}`;
}
