"use client";

import React from "react";
import { useFormContext } from "react-hook-form";
import { ArrowDownLeft, ArrowUpRight, Loader2, Shield } from "lucide-react";
import type { TradeSide } from "@taintzero/types";
import type { TradeOrderFormValues } from "@/lib/schemas/trade";
import { BuyOrderFields } from "@/components/trade/create/BuyOrderFields";
import { SellOrderFields } from "@/components/trade/create/SellOrderFields";
import {
  Field,
  formatCrypto,
  formatInr,
  type JumpTarget,
} from "@/components/trade/create/formParts";
import {
  useOrderQuote,
  type OrderQuote,
} from "@/components/trade/create/useOrderQuote";
import { useTradeConfig } from "@/components/trade/create/TradeConfigContext";

export interface OrderFormCardProps {
  onSideChange: (side: TradeSide) => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  targetHighlight: JumpTarget | null;
  onSwitchToPreview?: () => void;
}

export function OrderFormCard({
  onSideChange,
  onSubmit,
  isSubmitting,
  targetHighlight,
  onSwitchToPreview,
}: OrderFormCardProps) {
  const { network } = useTradeConfig();
  const {
    formState: { isValid },
  } = useFormContext<TradeOrderFormValues>();
  const order = useOrderQuote();

  const isBuySide = order.side === "buy";
  const canSubmit = isValid && !isSubmitting;
  const idleLabel = isBuySide ? "Create Buy Order" : "Find Buyers & Protect";

  return (
    <div className="space-y-4">
      <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-4 sm:space-y-6 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-foreground-muted text-xs font-medium">
            Network
          </span>
          <span className="text-foreground flex flex-wrap items-center gap-1.5 text-xs font-medium sm:text-sm">
            <span className="bg-tint/[0.08] flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold">
              {network.symbol}
            </span>
            <span>{network.name}</span>
            <span className="text-success-light text-xs font-normal">
              · {network.statusLabel}
            </span>
          </span>
        </div>

        <Field label="I want to">
          <div className="bg-tab-track grid grid-cols-2 gap-1 rounded-xl p-1">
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
                  order.side === key
                    ? "bg-tab-active text-tab-active-fg ring-tab-active-ring shadow-sm ring-1"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>
                  {label} {order.token}
                </span>
              </button>
            ))}
          </div>
        </Field>

        {order.side === "sell" ? (
          <SellOrderFields order={order} highlight={targetHighlight} />
        ) : (
          <BuyOrderFields order={order} highlight={targetHighlight} />
        )}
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
          {positionRows(order).map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-3 py-2.5 sm:py-3"
            >
              <dt className="text-muted">{row.label}</dt>
              <dd className="text-foreground text-right font-semibold tabular-nums">
                {row.value}
                {row.sub && (
                  <span className="text-muted ml-1.5 font-normal sm:ml-2">
                    {row.sub}
                  </span>
                )}
              </dd>
            </div>
          ))}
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
              <span>Creating order...</span>
            </>
          ) : (
            <>
              <span>{isValid ? idleLabel : "Complete the order details"}</span>
              {canSubmit && <ArrowUpRight className="h-4 w-4 shrink-0" />}
            </>
          )}
        </button>
      </section>
    </div>
  );
}

interface PositionRow {
  label: string;
  value: string;
  sub?: string;
}

function positionRows(order: OrderQuote): PositionRow[] {
  const t = order.token;

  if (order.side === "buy") {
    return [
      { label: "You pay", value: formatInr(order.fiatAmount), sub: "via UPI" },
      {
        label: "You receive",
        value: `${formatCrypto(order.cryptoAmount)} ${t}`,
        sub: `@ ₹${order.rate.toFixed(2)}`,
      },
      {
        label: "Possible cover lock",
        value: "10–30%",
        sub: "held until seller's cover ends",
      },
    ];
  }

  const q = order.quote;
  return [
    {
      label: "Buyer receives",
      value: `${formatCrypto(q.soldCrypto)} ${t}`,
      sub: formatInr(q.receiveInr),
    },
    {
      label: "Cover premium",
      value: `${formatCrypto(q.premiumCrypto)} ${t}`,
      sub: `${q.premiumPct}% · ${
        order.premiumSource === "deduct" ? "deducted" : "from wallet"
      }`,
    },
    {
      label: "Total from wallet",
      value: `${formatCrypto(q.walletDebitCrypto)} ${t}`,
    },
    {
      label: "You receive",
      value: formatInr(q.receiveInr),
      sub: "via UPI",
    },
  ];
}
