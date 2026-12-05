"use client";

import React, { useEffect } from "react";
import { useFormContext } from "react-hook-form";
import type {
  CoverWindowOption,
  PremiumSource,
  TradeTokenSymbol,
} from "@taintzero/types";
import { useUpiStore } from "@/lib/stores/upi";
import { UnderwriterPicker } from "./UnderwriterPicker";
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
  tokenChipOptions,
  type JumpTarget,
} from "./formParts";

const CHANGE = { shouldValidate: true, shouldDirty: true } as const;

export interface SellOrderFieldsProps {
  order: {
    token: TradeTokenSymbol;
    rate: number;
    coverWindow: CoverWindowOption;
    underwriter: SellOrderFormValues["underwriter"];
    premiumSource: PremiumSource;
    upiId: string;
    quote: SellQuote;
  };
  highlight: JumpTarget | null;
}

export function SellOrderFields({ order, highlight }: SellOrderFieldsProps) {
  const {
    register,
    setValue,
    formState: { errors, dirtyFields },
  } = useFormContext<SellOrderFormValues>();
  const { token, quote } = order;
  const config = useTradeConfig();
  const { coverWindows, pricing, limits, orderDefaults } = config;
  const tokenOptions = tokenChipOptions(config);

  // Remember the seller's UPI ID on this device once they've typed a valid one.
  const setSavedUpi = useUpiStore((s) => s.setUpiId);
  const upiDirty = Boolean(dirtyFields.upiId);
  const upiInvalid = Boolean(errors.upiId);
  useEffect(() => {
    if (upiDirty && !upiInvalid && order.upiId) setSavedUpi(order.upiId);
  }, [order.upiId, upiDirty, upiInvalid, setSavedUpi]);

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
              title="Choose crypto"
              description="Agent rate in ₹ per token. USDT and USDC are live."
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
          <UnderwriterPicker
            value={order.underwriter}
            tiers={pricing.underwriterTiers}
            onChange={(id) => setValue("underwriter", id, CHANGE)}
          />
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
