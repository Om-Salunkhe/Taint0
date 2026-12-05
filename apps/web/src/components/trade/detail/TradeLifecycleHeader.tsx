"use client";

import React from "react";
import { ArrowLeft } from "lucide-react";
import { Link, toast } from "@taintzero/ui";
import type { TradeRecord } from "@taintzero/types";
import { StatusTag } from "@/components/shared/StatusTag";
import { useAccountState, useUpdateAccount } from "@/lib/queries/account";

export interface HeaderQuickAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "default" | "brand" | "danger";
}

export interface TradeLifecycleHeaderProps {
  trade: TradeRecord;
  quickActions?: HeaderQuickAction[];
}

export function TradeLifecycleHeader({
  trade,
  quickActions = [],
}: TradeLifecycleHeaderProps) {
  const { data: accountData } = useAccountState();
  const updateAccount = useUpdateAccount();

  const activeRole = accountData?.activeAccount.role ?? "seller";
  const demoAccounts = accountData?.demoAccounts ?? [];

  const handleSwitchRole = async (targetRole: "seller" | "buyer") => {
    if (activeRole === targetRole) return;
    const match = demoAccounts.find((a) => a.role === targetRole);
    if (!match) return;
    try {
      await updateAccount.mutateAsync({
        action: "switch_account",
        accountId: match.id,
      });
      toast.success(
        `Viewing as ${targetRole === "seller" ? "Seller" : "Buyer"}`,
      );
    } catch {
      toast.error("Failed to switch view");
    }
  };

  return (
    <div className="border-tint/[0.06] space-y-4 border-b pb-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/trades"
          animated={false}
          className="text-muted hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>My Trades</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {quickActions.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={item.disabled}
              onClick={item.onClick}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                item.tone === "danger"
                  ? "border-danger/30 bg-danger/10 text-danger-light hover:bg-danger/20"
                  : item.tone === "brand"
                    ? "border-brand/30 bg-brand/10 text-brand-muted hover:bg-brand/20"
                    : "border-tint/[0.1] bg-tint/[0.03] text-foreground-muted hover:text-foreground"
              }`}
            >
              {item.label}
            </button>
          ))}

          <div
            role="group"
            aria-label="Preview role"
            className="border-tint/[0.08] bg-surface-inset flex items-center rounded-lg border p-0.5 text-xs"
          >
            {(["seller", "buyer"] as const).map((role) => {
              const isActive = activeRole === role;
              return (
                <button
                  key={role}
                  type="button"
                  disabled={updateAccount.isPending}
                  onClick={() => {
                    void handleSwitchRole(role);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium capitalize transition-colors ${
                    isActive
                      ? "bg-tab-active text-tab-active-fg ring-tab-active-ring shadow-sm ring-1"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  {role}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-foreground font-mono text-2xl font-semibold tracking-tight sm:text-3xl">
            {trade.id}
          </h1>
          <StatusTag status={trade.status} size="md" />
        </div>

        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs sm:text-sm">
          <span className="text-foreground text-base font-semibold tabular-nums sm:text-lg">
            ₹{trade.amountInr.toLocaleString("en-IN")}
          </span>
          <span className="text-muted font-mono tabular-nums">
            {trade.amountUsdt} {trade.tokenSymbol}
          </span>
          <span className="text-subtle">·</span>
          <span className="text-muted">
            {activeRole === "buyer"
              ? `Seller: ${trade.sellerName}`
              : `Buyer: ${trade.buyer}`}
          </span>
        </div>
      </div>
    </div>
  );
}
