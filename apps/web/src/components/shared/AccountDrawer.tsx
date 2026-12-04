"use client";

import React from "react";
import { Drawer, Tag, toast } from "@taintzero/ui";
import type { AccountStateResponse } from "@taintzero/types";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Coins,
  Shield,
  Wallet,
} from "lucide-react";
import { CopyField } from "@/components/shared/CopyField";
import { ExplorerLink } from "@/components/shared/ExplorerLink";
import { useUpdateAccount } from "@/lib/queries/account";

export interface AccountDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  accountData: AccountStateResponse | undefined;
}

export function AccountDrawer({
  isOpen,
  onClose,
  accountData,
}: AccountDrawerProps) {
  const updateAccount = useUpdateAccount();

  const activeAccount = accountData?.activeAccount;
  const demoAccounts = accountData?.demoAccounts ?? [];
  const tokens = accountData?.tokens ?? [];

  const handleSwitchAccount = async (accountId: string, label: string) => {
    if (activeAccount?.id === accountId) return;
    try {
      await updateAccount.mutateAsync({
        action: "switch_account",
        accountId,
      });
      toast.success(`Switched to ${label}`);
      onClose();
    } catch {
      toast.error("Failed to switch demo account");
    }
  };

  const handleAssociateToken = async (symbol: "USDT" | "USDC") => {
    try {
      await updateAccount.mutateAsync({
        action: "associate_token",
        symbol,
      });
      toast.success(`${symbol} associated on Hedera HTS`);
    } catch {
      toast.error(`Failed to associate ${symbol}`);
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <Wallet className="text-brand-muted h-4 w-4" />
          <span>Demo Wallet & Role</span>
        </div>
      }
      description="Switch between Seller and Buyer demo identities to test both sides of an insured P2P trade."
      width="md"
    >
      {!accountData || !activeAccount ? (
        <p className="text-muted py-8 text-center text-xs">
          Loading account state...
        </p>
      ) : (
        <div className="space-y-6">
          <section className="border-tint/[0.08] bg-surface-inset space-y-3 rounded-xl border p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="text-success-light h-4 w-4 shrink-0" />
                <span className="text-foreground text-sm font-semibold">
                  {activeAccount.legalName}
                </span>
              </div>
              <Tag
                variant={activeAccount.role === "seller" ? "brand" : "success"}
                dot
              >
                {activeAccount.role === "seller" ? "Seller" : "Buyer"}
              </Tag>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <CopyField value={activeAccount.id} label="Hedera ID" />
              <ExplorerLink
                type="account"
                value={activeAccount.id}
                label="HashScan"
              />
            </div>

            <p className="text-muted text-xs leading-relaxed">
              {activeAccount.role === "seller"
                ? "Create covered sell orders, select competing underwriter quotes, lock USDT escrow, and claim instant payouts if a bank hold hits."
                : "Prove clean fiat provenance with a zkTLS bank passport, view underwriter risk pricing, and settle INR via UPI to unlock escrowed USDT."}
            </p>
          </section>

          <section className="space-y-2.5">
            <h4 className="text-muted text-xs font-semibold tracking-wider uppercase">
              Switch Active Identity
            </h4>
            <div className="space-y-2.5">
              {demoAccounts.map((acc) => {
                const isActive = acc.id === activeAccount.id;
                const isSeller = acc.role === "seller";
                return (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={updateAccount.isPending}
                    onClick={() => {
                      void handleSwitchAccount(acc.id, acc.label);
                    }}
                    className={`w-full rounded-xl border p-4 text-left transition-all ${
                      isActive
                        ? "border-brand bg-brand/10 ring-brand/30 ring-1"
                        : "border-tint/[0.08] bg-tint/[0.02] hover:border-tint/[0.16] hover:bg-tint/[0.04]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                            isSeller
                              ? "bg-brand/15 text-brand-muted"
                              : "bg-success/15 text-success-light"
                          }`}
                        >
                          {isSeller ? (
                            <ArrowUpRight className="h-4 w-4" />
                          ) : (
                            <ArrowDownLeft className="h-4 w-4" />
                          )}
                        </span>
                        <div>
                          <p className="text-foreground text-xs font-semibold">
                            {acc.label}
                          </p>
                          <p className="text-muted font-mono text-[11px]">
                            {acc.id}
                          </p>
                        </div>
                      </div>
                      {isActive ? (
                        <span className="bg-brand text-on-brand inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                          <Check className="h-3 w-3" />
                          Active
                        </span>
                      ) : (
                        <span className="text-brand-muted text-xs font-medium">
                          Switch
                        </span>
                      )}
                    </div>

                    <div className="text-muted border-tint/[0.06] mt-3 flex items-center justify-between border-t pt-2.5 font-mono text-[11px]">
                      <span>{acc.usdtBalance}</span>
                      <span>{acc.usdcBalance}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Coins className="text-muted h-3.5 w-3.5" />
              <h4 className="text-muted text-xs font-semibold tracking-wider uppercase">
                Hedera HTS Balances
              </h4>
            </div>
            <div className="divide-tint/[0.06] border-tint/[0.08] divide-y rounded-xl border">
              {tokens.map((token) => (
                <div
                  key={token.symbol}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div>
                    <p className="text-foreground font-semibold">
                      {token.symbol}
                    </p>
                    <p className="text-muted font-mono text-[11px]">
                      {token.tokenId}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-foreground font-mono font-medium">
                      {token.balance}
                    </span>
                    {token.associated ? (
                      <Tag variant="success" size="sm">
                        Associated
                      </Tag>
                    ) : (
                      <button
                        type="button"
                        disabled={updateAccount.isPending}
                        onClick={() => {
                          void handleAssociateToken(token.symbol);
                        }}
                        className="border-brand/40 bg-brand/10 text-brand-muted hover:bg-brand/20 rounded-lg border px-2.5 py-1 text-[11px] font-medium"
                      >
                        Associate
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </Drawer>
  );
}
