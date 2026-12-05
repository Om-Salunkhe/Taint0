"use client";

import React from "react";
import { useFormContext } from "react-hook-form";
import type { TradeTokenSymbol } from "@taintzero/types";
import type { BuyOrderFormValues } from "@/lib/schemas/trade";
import {
  AgentRateBadge,
  ChipMenu,
  Field,
  tokenChipOptions,
  type ChipOption,
  FieldError,
  Highlight,
  formatCrypto,
  inputBase,
  type JumpTarget,
} from "./formParts";
import { useTradeConfig } from "./TradeConfigContext";

export interface BuyOrderFieldsProps {
  order: { token: TradeTokenSymbol; rate: number; cryptoAmount: number };
  highlight: JumpTarget | null;
}

export function BuyOrderFields({ order, highlight }: BuyOrderFieldsProps) {
  const {
    register,
    setValue,
    formState: { errors },
  } = useFormContext<BuyOrderFormValues>();
  const config = useTradeConfig();
  const { fiatCurrencies, limits } = config;
  const tokenOptions = tokenChipOptions(config);
  const fiatOptions: ChipOption<string>[] = fiatCurrencies.map((c) =>
    c.disabled
      ? { value: c.value, disabled: true, note: c.note }
      : { value: c.value, note: c.note },
  );
  const fiat = fiatCurrencies.find((c) => !c.disabled)?.value ?? "INR";

  return (
    <>
      <Highlight id="amount" active={highlight === "amount"}>
        <Field
          label="You spend"
          hint={<AgentRateBadge rate={order.rate} token={order.token} />}
        >
          <div
            className={`${inputBase} focus-within:border-brand flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3.5`}
          >
            <span className="text-muted text-xl font-semibold sm:text-2xl">
              ₹
            </span>
            <input
              type="number"
              inputMode="numeric"
              {...register("fiatAmount", { valueAsNumber: true })}
              placeholder="0"
              aria-label="Amount of INR to spend"
              className="text-foreground placeholder:text-subtle w-full min-w-0 bg-transparent text-xl font-semibold tabular-nums focus:outline-none sm:text-2xl"
            />
            <ChipMenu
              value={fiat}
              options={fiatOptions}
              title="Choose currency"
              description="INR is live. More currencies are coming."
              onChange={() => {}}
            />
          </div>
          <div className="text-muted mt-1.5 flex items-center justify-between text-xs">
            <span className="font-mono tabular-nums">
              ≈ {formatCrypto(order.cryptoAmount)} {order.token}
            </span>
            <span>Min ₹{limits.buy.minInr.toLocaleString("en-IN")}</span>
          </div>
          <FieldError message={errors.fiatAmount?.message} />
        </Field>
      </Highlight>

      <Field label="You receive">
        <div
          className={`${inputBase} flex h-11 items-center justify-between gap-3 pr-1.5 pl-3 sm:h-12 sm:pl-4`}
        >
          <span className="text-foreground font-mono text-sm tabular-nums">
            {formatCrypto(order.cryptoAmount)}
          </span>
          <ChipMenu
            value={order.token}
            options={tokenOptions}
            title="Choose crypto"
            description="Agent rate in ₹ per token. USDT and USDC are live."
            onChange={(t) =>
              setValue("tokenSymbol", t, {
                shouldValidate: true,
                shouldDirty: true,
              })
            }
          />
        </div>
      </Field>
    </>
  );
}
