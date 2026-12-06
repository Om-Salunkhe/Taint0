"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, HelpCircle, Loader2, Wallet } from "lucide-react";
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
import { InlineError, OfflineBanner, RefreshError } from "@/components/shared/QueryErrors";
import { useSellOrder } from "./SellOrderForm";
import { useBuyListing } from "./BuyListingForm";

/** How one trade runs, step by step. */
const HOW_IT_WORKS = [
  {
    title: "1. The buyer verifies their bank",
    description:
      "The buyer signs in to their own netbanking. Only rounded facts are shared, like whether a salary arrives. Never the balance or the account number.",
  },
  {
    title: "2. Three insurers quote",
    description: "Sentinel, Vanguard and Alpha each price the risk of a bank freeze and offer cover, or decline.",
  },
  {
    title: "3. Your agent buys cover and locks the USDC",
    description:
      "It takes the cheapest offers that fill the cover, pays the fees, and holds your USDC in escrow until the buyer pays.",
  },
  {
    title: "4. The buyer pays by UPI",
    description: "Both of you confirm the payment from your banks. Once they match, the USDC goes to the buyer and your cover starts.",
  },
  {
    title: "5. If your bank freezes money, you're paid",
    description:
      "Prove the hold and the insurers pay up to your cover. If the bank later releases the money, you pay it back.",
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
    // The settings route answers even with the agents down (agentsOnline: false); failing outright means this app's
    // own server couldn't be reached.
    if (configQuery.isError) {
      return (
        <ErrorState
          title="Couldn't load the order form"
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
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">New trade</h1>
          <p className="text-muted mt-1 text-sm">
            <Swap id={role}>
              {role === "seller"
                ? "Sell USDC with cover against bank freezes."
                : "Get verified once, then sellers can find you."}
            </Swap>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsHelpOpen(true)}
          className="border-tint/[0.08] bg-tint/[0.02] text-foreground-muted hover:bg-tint/[0.05] hover:text-foreground flex items-center justify-center gap-1.5 self-start rounded-xl border px-3 py-2 text-xs font-medium transition-colors sm:self-auto sm:px-3.5"
        >
          <HelpCircle className="text-brand-muted h-3.5 w-3.5" />
          <span>How it works</span>
        </button>
      </motion.div>

      {!config.agentsOnline && (
        <OfflineBanner
          title="Agents are offline"
          message="You can fill in and preview your order, but it can't be sent until they're back. This page checks again on its own."
          onRetry={() => void configQuery.refetch()}
          busy={configQuery.isFetching}
        />
      )}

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
        offline={!config.agentsOnline}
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
  offline,
}: {
  config: TradeConfig;
  accounts: Loaded<AgentAccountsResponse>;
  agents: Loaded<AgentsDashboardResponse>;
  role: TradeRole;
  onRoleChange: (role: TradeRole) => void;
  /** The agents can't be reached: the form previews, but can't be sent. */
  offline: boolean;
}) {
  const { highlight, jumpTo } = useOrderLayout();
  const sell = useSellOrder({ config, accounts, agents, highlight, offline });
  const buy = useBuyListing({ config, highlight, offline });
  const order = role === "seller" ? sell : buy;
  const { submit } = order;
  const ready = submit.isValid && !submit.isPending && !offline;
  const formId = "order-form";

  const form = (
    <form
      id={formId}
      onSubmit={(e) => {
        if (offline) return e.preventDefault();
        void submit.onSubmit(e);
      }}
      className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-4 sm:space-y-6 sm:p-6"
    >
      <NetworkRow network={config.network} ready={config.contractsReady} />
      <SideSwitch role={role} onChange={onRoleChange} token={config.token.symbol} />
      <AutoHeight className="-m-1.5" innerClassName="p-1.5">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={role} {...swapIn}>
            {order.fields}
          </motion.div>
        </AnimatePresence>
      </AutoHeight>
    </form>
  );

  // A wallet step comes first: connect (the button opens the wallet window) or fix the wallet (button disabled).
  const gate = !submit.isPending && !offline ? submit.gate : undefined;
  const active = gate ? Boolean(gate.onClick) : ready;
  const label = submit.isPending ? "pending" : offline ? "offline" : gate ? `gate-${gate.label}` : `${role}-${submit.isValid}`;
  const position = (
    <PositionCard rows={order.position}>
      <motion.button
        type={gate ? "button" : "submit"}
        form={gate ? undefined : formId}
        onClick={gate?.onClick}
        disabled={!active}
        aria-disabled={!active}
        whileTap={active ? { scale: 0.985 } : undefined}
        className={`mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors sm:mt-5 sm:h-12 ${
          active
            ? "bg-brand text-on-brand hover:bg-brand-hover"
            : "bg-tint/[0.06] text-foreground-secondary cursor-not-allowed opacity-70"
        }`}
      >
        <Swap id={label} className="gap-2">
          {gate ? (
            <>
              <Wallet className="h-4 w-4 shrink-0" />
              <span>{gate.label}</span>
            </>
          ) : submit.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{submit.pendingLabel}</span>
            </>
          ) : offline ? (
            <span>Unavailable while agents are offline</span>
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
          {submit.note && (
            <motion.p key={role} {...swapIn} className="text-muted mt-3 text-center text-[11px] leading-relaxed">
              {submit.note}
            </motion.p>
          )}
        </AnimatePresence>
      </AutoHeight>
    </PositionCard>
  );

  const ticket = <OrderTicket network={config.network} token={config.token.symbol} {...order.ticket} onJumpTo={jumpTo} />;
  const aside = (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={role} {...swapIn}>
        {order.aside}
      </motion.div>
    </AnimatePresence>
  );

  return <OrderLayout form={form} ticket={ticket} position={position} aside={aside} />;
}
