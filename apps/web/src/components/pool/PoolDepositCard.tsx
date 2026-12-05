"use client";

import React, { useState } from "react";
import { Loader2, Wallet } from "lucide-react";
import { useAppKit } from "@reown/appkit/react";
import { toast } from "@taintzero/ui";
import type { PoolOverviewResponse } from "@taintzero/types";
import { usePoolAction, type PoolActionInput } from "@/lib/queries/pool";
import { usdc } from "./format";

type Mode = PoolActionInput["action"];

export interface PoolDepositCardProps {
  pool: PoolOverviewResponse;
  /** Connected wallet; undefined means the card asks to connect first. */
  address: string | undefined;
}

export function PoolDepositCard({ pool, address }: PoolDepositCardProps) {
  const { open } = useAppKit();
  const poolAction = usePoolAction();
  const [mode, setMode] = useState<Mode>("deposit");
  const [amount, setAmount] = useState("");

  const position = pool.position;
  const parsed = Number(amount);
  const maxWithdraw = position?.depositedUsdc ?? 0;
  const isValidAmount =
    parsed > 0 && (mode === "deposit" || parsed <= maxWithdraw);
  const projectedYearUsdc =
    mode === "deposit" && parsed > 0 ? (parsed * pool.apyPct) / 100 : 0;

  const submit = async () => {
    if (!address || !isValidAmount) return;
    try {
      await poolAction.mutateAsync({ action: mode, address, amountUsdc: parsed });
      toast.success(
        mode === "deposit"
          ? `Deposited ${usdc(parsed)} USDC`
          : `Withdrew ${usdc(parsed)} USDC`,
      );
      setAmount("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Pool action failed");
    }
  };

  return (
    <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-4 sm:p-6">
      <div className="bg-tab-track grid grid-cols-2 gap-1 rounded-xl p-1">
        {(["deposit", "withdraw"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            aria-pressed={mode === m}
            className={`rounded-lg py-2 text-xs font-medium capitalize transition-colors sm:text-sm ${
              mode === m
                ? "bg-tab-active text-tab-active-fg ring-tab-active-ring shadow-sm ring-1"
                : "text-muted hover:text-foreground"
            }`}
          >
            {m}
          </button>
        ))}
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="pool-amount"
          className="text-foreground-muted block text-xs font-medium"
        >
          Amount
        </label>
        <div className="border-tint/[0.1] focus-within:border-brand flex items-center gap-2 rounded-xl border px-3 py-2.5 transition-colors sm:px-4 sm:py-3">
          <input
            id="pool-amount"
            type="number"
            inputMode="decimal"
            min={0}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className="text-foreground placeholder:text-subtle w-full min-w-0 bg-transparent text-xl font-semibold tabular-nums focus:outline-none"
          />
          {mode === "withdraw" && maxWithdraw > 0 && (
            <button
              type="button"
              onClick={() => setAmount(String(maxWithdraw))}
              className="text-brand-muted hover:text-brand shrink-0 text-xs font-semibold"
            >
              MAX
            </button>
          )}
          <span className="bg-tint/[0.06] text-foreground shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium">
            USDC
          </span>
        </div>
        {projectedYearUsdc > 0 && (
          <p className="text-muted text-xs tabular-nums">
            ≈ {usdc(projectedYearUsdc)} USDC / year at {pool.apyPct}% APY
          </p>
        )}
      </div>

      <dl className="divide-tint/[0.06] border-tint/[0.08] divide-y rounded-xl border px-4 text-xs">
        <Row label="Your deposit" value={`${usdc(position?.depositedUsdc ?? 0)} USDC`} />
        <Row
          label="Earned"
          value={`${usdc(position?.earnedUsdc ?? 0)} USDC`}
          accent
        />
        <Row label="Pool share" value={`${position?.sharePct ?? 0}%`} />
      </dl>

      {address ? (
        <button
          type="button"
          disabled={!isValidAmount || poolAction.isPending}
          onClick={() => void submit()}
          className="bg-brand text-on-brand hover:bg-brand-hover flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold capitalize transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        >
          {poolAction.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          {isValidAmount ? `${mode} ${usdc(parsed)} USDC` : "Enter an amount"}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void open()}
          className="bg-brand text-on-brand hover:bg-brand-hover flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors"
        >
          <Wallet className="h-4 w-4" />
          Connect wallet to {mode}
        </button>
      )}

      <p className="text-subtle text-[11px] leading-relaxed">
        Testnet preview: deposits are simulated until the pool contract is
        deployed. Reserved cover ({usdc(pool.reservedUsdc)} USDC) can&apos;t be
        withdrawn while policies are open.
      </p>
    </section>
  );
}

function Row({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd
        className={`font-semibold tabular-nums ${
          accent ? "text-success-light" : "text-foreground"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
