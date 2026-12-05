"use client";

import React, { useEffect, useState } from "react";
import { HelpCircle } from "lucide-react";
import { ErrorState } from "@taintzero/ui";
import type { TradeRole } from "@taintzero/types";
import { HelpDrawer } from "@/components/shared/HelpDrawer";
import { CreateTradeSkeleton } from "@/components/trade/CreateTradeSkeleton";
import { useTradeConfig } from "@/lib/queries/config";
import { useAgentAccounts } from "@/lib/queries/account";
import { useAgentsDashboard } from "@/lib/queries/agents";
import { useRoleStore } from "@/lib/stores/role";
import { Segmented } from "./formParts";
import { SellOrderForm } from "./SellOrderForm";
import { BuyListingForm } from "./BuyListingForm";

/** How one trade runs, step by step, in the agents' terms. */
const HOW_IT_WORKS = [
  {
    title: "1. The buyer proves their bank account",
    description:
      "The buyer signs in to their own netbanking through Reclaim. The evidence service signs rounded facts (salary, balance cover, sudden incoming money), never the balance or the account number.",
  },
  {
    title: "2. Three insurers quote",
    description:
      "Sentinel, Vanguard and Alpha each price the freeze risk from those facts and post a signed menu of cover levels, or refuse, on Hedera.",
  },
  {
    title: "3. Your agent buys cover and locks the USDC",
    description:
      "It takes the cheapest offers that fill the cover, pays the fees to PolicyManager and locks the USDC in Escrow until the payment deadline.",
  },
  {
    title: "4. The buyer pays by UPI; both sides prove it",
    description:
      "When the buyer's and your payment proofs match, Escrow releases the USDC to the buyer and the cover period starts.",
  },
  {
    title: "5. A proven bank hold pays out",
    description:
      "If your bank holds money for that UPI payment, prove the hold. The pools pay the smaller of the amount held and the cover; you repay if the bank releases it.",
  },
];

export function CreateTradePage() {
  const { data: config, isError, error, refetch } = useTradeConfig();
  const { data: accounts } = useAgentAccounts();
  const { data: agents } = useAgentsDashboard();
  const role = useRoleStore((s) => s.role);
  const setRole = useRoleStore((s) => s.setRole);
  const [isHelpOpen, setIsHelpOpen] = useState(false);

  useEffect(() => {
    void useRoleStore.persist.rehydrate();
  }, []);

  if (isError) {
    return <ErrorState title="Trading is not available" message={error.message} onRetry={() => void refetch()} />;
  }
  if (!config) return <CreateTradeSkeleton />;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            {role === "seller" ? "Sell USDC with freeze cover" : "Buy USDC"}
          </h1>
          <p className="text-muted mt-1 text-sm">
            {role === "seller"
              ? "Your agent buys cover for this one trade from the insurers who price it lowest."
              : "List yourself once with a bank check; sellers see your risk group, never your account."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-48">
            <Segmented<TradeRole>
              ariaLabel="Side"
              value={role}
              onChange={setRole}
              options={[
                { value: "seller", label: "Sell" },
                { value: "buyer", label: "Buy" },
              ]}
            />
          </div>
          <button
            type="button"
            onClick={() => setIsHelpOpen(true)}
            className="border-tint/[0.08] bg-tint/[0.02] text-foreground-muted hover:bg-tint/[0.05] hover:text-foreground flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors"
          >
            <HelpCircle className="text-brand-muted h-3.5 w-3.5" />
            <span>How it works</span>
          </button>
        </div>
      </div>

      {role === "seller" ? (
        <SellOrderForm config={config} accounts={accounts} agents={agents} />
      ) : (
        <BuyListingForm config={config} />
      )}

      <HelpDrawer isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} title="One protected trade" steps={HOW_IT_WORKS} />
    </div>
  );
}
