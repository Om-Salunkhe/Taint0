"use client";

import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ExternalLink, X } from "lucide-react";
import { EmptyState, ErrorState, Link, Skeleton, toast } from "@taintzero/ui";
import { InlineError, OfflineBanner, RefreshError } from "@/components/shared/QueryErrors";
import { HttpError, isServiceDown } from "@/lib/queries/http";
import type { TradeRole } from "@taintzero/types";
import { ToneTag } from "@/components/shared/StatusTag";
import { Segmented, formatInr, formatUsdc } from "@/components/trade/create/formParts";
import { useTradeAction, useTradeDetail, type TradeActionInput } from "@/lib/queries/trades";
import { useTradeConfig } from "@/lib/queries/config";
import { useRoleStore } from "@/lib/stores/role";
import { BankCheckCard, CoverCard, PaymentCard, QuotesCard, RecoveryCard, TimelineCard } from "./TradeSteps";
import { TradeSidebar } from "./TradeSidebar";

export interface TradeRoomViewProps {
  tradeId: string;
}

/** Runs a step on the trade; a step that starts a proof opens its page. */
export type RunAction = (label: string, input: TradeActionInput) => Promise<void>;

export function TradeRoomView({ tradeId }: TradeRoomViewProps) {
  const reduceMotion = useReducedMotion();
  const { data: trade, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = useTradeDetail(tradeId);
  const configQuery = useTradeConfig();
  const config = configQuery.data;
  const action = useTradeAction(tradeId);
  const role = useRoleStore((s) => s.role);
  const setRole = useRoleStore((s) => s.setRole);
  const [proofUrl, setProofUrl] = useState<string | null>(null);

  useEffect(() => {
    void useRoleStore.persist.rehydrate();
  }, []);

  const run: RunAction = async (label, input) => {
    try {
      const result = await action.mutateAsync(input);
      if (result.verificationUrl) {
        setProofUrl(result.verificationUrl);
        window.open(result.verificationUrl, "_blank", "noopener,noreferrer");
        toast.success(`${label}. Finish it in the tab that just opened.`);
      } else {
        toast.success(label);
      }
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl space-y-6">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <Skeleton className="h-52 w-full rounded-2xl" />
            <Skeleton className="h-64 w-full rounded-2xl" />
          </div>
          <Skeleton className="h-[420px] w-full rounded-2xl lg:col-span-5" />
        </div>
      </div>
    );
  }

  // A failed refresh keeps the trade on screen (with a banner); only a trade that never loaded shows an error.
  if (!trade) {
    const missing = error instanceof HttpError && error.status === 404;
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <BackToTrades />
        {missing ? (
          <EmptyState title="Trade not found" description={`There's no trade with the ID ${tradeId}. Check the link.`} />
        ) : isServiceDown(error) ? (
          <>
            <OfflineBanner
              title="Agents are offline"
              message="This trade has nothing on-chain yet, so it loads once they're back. This page checks again on its own."
              onRetry={() => void refetch()}
              busy={isFetching}
            />
            <EmptyState title={tradeId} description="Trade details are unavailable right now." />
          </>
        ) : (
          <ErrorState
            title="Couldn't open this trade"
            message={error?.message ?? "Try again in a moment."}
            onRetry={() => void refetch()}
          />
        )}
      </div>
    );
  }

  // The trade came from the contracts alone, or the agents stopped answering after it loaded: keep it on screen, but
  // no step can run until they're back.
  const stale = isError && isServiceDown(error);
  const offline = !trade.agentsOnline || stale;

  const actions = trade.actions[role];
  const other: TradeRole = role === "seller" ? "buyer" : "seller";
  const otherHasActions = trade.actions[other].length > 0;
  const stepProps = { trade, role, actions, run, pending: action.isPending, config };

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mx-auto w-full max-w-7xl space-y-6 pb-10"
    >
      <BackToTrades />
      {offline && (
        <OfflineBanner
          title="Agents are offline"
          message={
            !trade.agentsOnline
              ? "Showing what the contracts hold. Proofs, quotes and activity come back with the agents; actions are paused until then."
              : `Showing this trade as of ${new Date(dataUpdatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Actions are paused until they're back.`
          }
          onRetry={() => void refetch()}
          busy={isFetching}
        />
      )}
      <RefreshError
        what="trade"
        error={isError && !stale ? error : null}
        updatedAt={dataUpdatedAt}
        onRetry={() => void refetch()}
        busy={isFetching}
      />
      {!config && configQuery.isError && (
        <InlineError
          message={`Couldn't load the trade settings, so cover levels may be missing below. ${configQuery.error.message}`}
          onRetry={() => void configQuery.refetch()}
          busy={configQuery.isFetching}
        />
      )}
      <header className="border-tint/[0.06] flex flex-col justify-between gap-4 border-b pb-5 lg:flex-row lg:items-end">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-foreground font-mono text-xl font-semibold tracking-tight sm:text-2xl">{trade.id}</h1>
            <ToneTag tone={trade.tone}>{trade.status}</ToneTag>
            {trade.syncing && (
              <span title="The agents and the contracts don't agree yet, usually because a transaction is still confirming.">
                <ToneTag tone="brand">Confirming on-chain…</ToneTag>
              </span>
            )}
          </div>
          <p className="text-muted font-mono text-sm tabular-nums">
            {formatUsdc(trade.amountUsdc)} USDC for {formatInr(trade.amountInr)} ·{" "}
            {trade.coverHours % 24 === 0 ? `${trade.coverHours / 24} days` : `${trade.coverHours} hours`} of cover · opened{" "}
            {new Date(trade.createdAt).toLocaleString()}
          </p>
          {trade.chain.error && (
            <p className="text-warning-light text-xs">
              Couldn&apos;t read this trade from the contracts right now, so amounts are the agents&apos; copy.
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <div className="w-full sm:w-56">
            <Segmented<TradeRole>
              ariaLabel="View as"
              value={role}
              onChange={setRole}
              options={[
                { value: "seller", label: "Seller view" },
                { value: "buyer", label: "Buyer view" },
              ]}
            />
          </div>
          {otherHasActions && actions.length === 0 && (
            <p className="text-warning-light text-xs lg:text-right">Waiting on the {other}. Switch view to act for them.</p>
          )}
        </div>
      </header>

      {proofUrl && (
        <div className="border-brand/30 bg-brand/[0.06] flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs">
          <span className="text-foreground-secondary">We opened your bank sign-in in a new tab. Don&apos;t see it?</span>
          <div className="flex items-center gap-2">
            <a
              href={proofUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-muted hover:text-brand inline-flex items-center gap-1 font-semibold"
            >
              Open it <ExternalLink className="h-3 w-3" />
            </a>
            <button type="button" aria-label="Dismiss" onClick={() => setProofUrl(null)} className="text-muted hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        {/* A disabled fieldset disables every button and input inside it, so no step runs while the agents are down. */}
        <fieldset disabled={offline} className="min-w-0 space-y-4 lg:col-span-7">
          <BankCheckCard {...stepProps} />
          <QuotesCard {...stepProps} />
          <PaymentCard {...stepProps} />
          <CoverCard {...stepProps} />
          <RecoveryCard {...stepProps} />
          <TimelineCard trade={trade} />
        </fieldset>
        <div className="lg:sticky lg:top-24 lg:col-span-5">
          <TradeSidebar trade={trade} />
        </div>
      </div>
    </motion.div>
  );
}

function BackToTrades() {
  return (
    <Link
      href="/trades"
      animated={false}
      className="text-muted hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> All trades
    </Link>
  );
}
