"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, HelpCircle, Loader2 } from "lucide-react";
import { ErrorState } from "@taintzero/ui";
import type { AgentAccountsResponse, AgentsDashboardResponse, TradeConfig, TradeRole } from "@taintzero/types";
import { HelpDrawer } from "@/components/shared/HelpDrawer";
import { CreateTradeSkeleton } from "@/components/trade/CreateTradeSkeleton";
import { useTradeConfig } from "@/lib/queries/config";
import { useAgentAccounts } from "@/lib/queries/account";
import { useAgentsDashboard } from "@/lib/queries/agents";
import { useRoleStore } from "@/lib/stores/role";
import { AutoHeight, EASE, NetworkRow, OrderLayout, PositionCard, SideSwitch, useOrderLayout } from "./formParts";
import { OrderTicket, Swap } from "./OrderTicket";
import type { Loaded } from "./orderSpec";
import { InlineError, RefreshError } from "@/components/shared/QueryErrors";
import { useSellOrder } from "./SellOrderForm";
import { useBuyListing } from "./BuyListingForm";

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
  const configQuery = useTradeConfig();
  const accountsQuery = useAgentAccounts();
  const agentsQuery = useAgentsDashboard();
  const config = configQuery.data;
  const role = useRoleStore((s) => s.role);
  const setRole = useRoleStore((s) => s.setRole);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  // The side is kept on this device; wait for it so the page doesn't flash the wrong form.
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    void Promise.resolve(useRoleStore.persist.rehydrate()).finally(() => setHydrated(true));
  }, []);

  if (!config) {
    if (configQuery.isError) {
      return (
        <ErrorState
          title="Trading is not available"
          message={configQuery.error.message}
          onRetry={() => void configQuery.refetch()}
          className="mx-auto max-w-md"
        />
      );
    }
    return <CreateTradeSkeleton />;
  }
  if (!hydrated) return <CreateTradeSkeleton />;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: EASE }}
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">Create an order</h1>
          <p className="text-muted mt-1 text-sm">
            <Swap id={role}>
              {role === "seller"
                ? "Your agent buys cover for this one trade from the insurers who price it lowest."
                : "List yourself once with a bank check; sellers see your risk group, never your account."}
            </Swap>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsHelpOpen(true)}
          className="border-tint/[0.08] bg-tint/[0.02] text-foreground-muted hover:bg-tint/[0.05] hover:text-foreground flex items-center justify-center gap-1.5 self-start rounded-xl border px-3 py-2 text-xs font-medium transition-colors sm:self-auto sm:px-3.5"
        >
          <HelpCircle className="text-brand-muted h-3.5 w-3.5" />
          <span>How P2P works</span>
        </button>
      </motion.div>

      <RefreshError
        what="trade settings"
        error={configQuery.isError ? configQuery.error : null}
        updatedAt={configQuery.dataUpdatedAt}
        onRetry={() => void configQuery.refetch()}
        busy={configQuery.isFetching}
      />

      <OrderPage
        config={config}
        accounts={{
          data: accountsQuery.data,
          error: accountsQuery.isError ? accountsQuery.error : null,
          retry: () => void accountsQuery.refetch(),
          busy: accountsQuery.isFetching,
        }}
        agents={{
          data: agentsQuery.data,
          error: agentsQuery.isError ? agentsQuery.error : null,
          retry: () => void agentsQuery.refetch(),
          busy: agentsQuery.isFetching,
        }}
        role={role}
        onRoleChange={setRole}
      />

      <HelpDrawer isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} title="One protected trade" steps={HOW_IT_WORKS} />
    </div>
  );
}

const swapIn = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.14, ease: EASE } },
};

/**
 * The form card, position card and ticket render once and stay mounted; switching side swaps only the fields and
 * values inside them. Both sides keep their own form state, so switching back keeps what was typed.
 */
function OrderPage({
  config,
  accounts,
  agents,
  role,
  onRoleChange,
}: {
  config: TradeConfig;
  accounts: Loaded<AgentAccountsResponse>;
  agents: Loaded<AgentsDashboardResponse>;
  role: TradeRole;
  onRoleChange: (role: TradeRole) => void;
}) {
  const { mobileTab, setMobileTab, highlight, jumpTo } = useOrderLayout();
  const sell = useSellOrder({ config, accounts, agents, highlight });
  const buy = useBuyListing({ config, highlight });
  const order = role === "seller" ? sell : buy;
  const { submit } = order;
  const ready = submit.isValid && !submit.isPending;

  const form = (
    <form onSubmit={(e) => void submit.onSubmit(e)} className="space-y-4">
      <section className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-4 sm:space-y-6 sm:p-6">
        <NetworkRow network={config.network} ready={config.contractsReady} />
        <SideSwitch role={role} onChange={onRoleChange} token={config.token.symbol} />
        <AutoHeight className="-m-1.5" innerClassName="p-1.5">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={role} {...swapIn}>
              {order.fields}
            </motion.div>
          </AnimatePresence>
        </AutoHeight>
      </section>

      <PositionCard rows={order.position} onInspect={() => setMobileTab("preview")}>
        <motion.button
          type="submit"
          disabled={!ready}
          whileTap={ready ? { scale: 0.985 } : undefined}
          className={`mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors sm:mt-5 sm:h-12 sm:text-sm ${
            ready
              ? "bg-brand text-on-brand hover:bg-brand-hover"
              : "bg-tint/[0.06] text-foreground-secondary cursor-not-allowed opacity-70"
          }`}
        >
          <Swap id={submit.isPending ? "pending" : `${role}-${submit.isValid}`} className="gap-2">
            {submit.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{submit.pendingLabel}</span>
              </>
            ) : submit.isValid ? (
              <>
                <span>{submit.idleLabel}</span>
                <ArrowUpRight className="h-4 w-4 shrink-0" />
              </>
            ) : (
              <span>{submit.incompleteLabel}</span>
            )}
          </Swap>
        </motion.button>
        <AutoHeight>
          <AnimatePresence initial={false}>
            {submit.error && (
              <motion.div
                key="submit-error"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2, ease: EASE }}
                className="mt-3"
              >
                <InlineError message={submit.error} />
              </motion.div>
            )}
          </AnimatePresence>
        </AutoHeight>
        <AutoHeight>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={role} {...swapIn} className="text-muted mt-3 text-center text-[11px] leading-relaxed">
              {submit.note}
            </motion.p>
          </AnimatePresence>
        </AutoHeight>
      </PositionCard>
    </form>
  );

  const preview = (
    <>
      <OrderTicket network={config.network} token={config.token.symbol} {...order.ticket} onJumpTo={jumpTo} />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={role} {...swapIn}>
          {order.aside}
        </motion.div>
      </AnimatePresence>
    </>
  );

  return <OrderLayout mobileTab={mobileTab} onMobileTab={setMobileTab} form={form} preview={preview} />;
}
