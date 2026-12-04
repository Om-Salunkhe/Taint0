import React from "react";

export interface MoneyAmountProps {
  inr: number;
  usdt?: number;
  direction?: "row" | "column";
  inrClassName?: string;
  usdtClassName?: string;
}

export function MoneyAmount({
  inr,
  usdt,
  direction = "column",
  inrClassName = "text-sm font-medium text-foreground",
  usdtClassName = "text-xs font-mono text-muted",
}: MoneyAmountProps) {
  const formattedInr = inr.toLocaleString("en-IN", {
    maximumFractionDigits: 0,
  });

  const calculatedUsdt = usdt ?? (inr / 89.5).toFixed(2);

  return (
    <div
      className={`flex ${direction === "row" ? "items-baseline gap-2" : "flex-col"}`}
    >
      <span className={inrClassName}>₹{formattedInr}</span>
      <span className={usdtClassName}>({calculatedUsdt} USDT)</span>
    </div>
  );
}
