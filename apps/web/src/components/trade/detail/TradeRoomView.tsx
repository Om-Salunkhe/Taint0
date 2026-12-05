"use client";

import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ExternalLink, X } from "lucide-react";
import { ErrorState, Skeleton, toast } from "@taintzero/ui";
import { InlineError, RefreshError } from "@/components/shared/QueryErrors";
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
        toast.success(`${label}: finish it on the page that opened`);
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

  // A failed refresh keeps the trade on screen (with a banner below); only a trade that never loaded shows an error.
  if (!trade) {
    return (
      <ErrorState
        title="Trade not available"
        message={error?.message ?? "This trade could not be loaded."}
        onRetry={() => void refetch()}
        className="mx-auto max-w-md"
      />
    );
  }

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
      <RefreshError
        what="trade"
        error={isError ? error : null}
        updatedAt={dataUpdatedAt}
        onRetry={() => void refetch()}
        busy={isFetching}
      />
      {!config && configQuery.isError && (
        <InlineError
          message={`Couldn't load the trade settings, so cover levels and the quote window are missing below: ${configQuery.error.message}`}
          onRetry={() => void configQuery.refetch()}
          busy={configQuery.isFetching}
        />
      )}
      <header className="border-tint/[0.06] flex flex-col justify-between gap-4 border-b pb-5 lg:flex-row lg:items-end">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-foreground font-mono text-xl font-semibold tracking-tight sm:text-2xl">{trade.id}</h1>
            <ToneTag tone={trade.tone}>{trade.status}</ToneTag>
          </div>
          <p className="text-muted font-mono text-sm tabular-nums">
            {formatUsdc(trade.amountUsdc)} USDC for {formatInr(trade.amountInr)} ·{" "}
            {trade.coverHours % 24 === 0 ? `${trade.coverHours / 24} days` : `${trade.coverHours} hours`} of cover · opened{" "}
            {new Date(trade.createdAt).toLocaleString()}
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="w-56">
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
            <p className="text-warning-light text-right text-xs">The {other} has a step to take: switch view.</p>
          )}
        </div>
      </header>

      {proofUrl && (
        <div className="border-brand/30 bg-brand/[0.06] flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs">
          <span className="text-foreground-secondary">
            A proof page was opened. If your browser blocked it, open it here and sign in to the bank there.
          </span>
          <div className="flex items-center gap-2">
            <a
              href={proofUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-muted hover:text-brand inline-flex items-center gap-1 font-semibold"
            >
              Open proof page <ExternalLink className="h-3 w-3" />
            </a>
            <button type="button" aria-label="Dismiss" onClick={() => setProofUrl(null)} className="text-muted hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <BankCheckCard {...stepProps} />
          <QuotesCard {...stepProps} />
          <PaymentCard {...stepProps} />
          <CoverCard {...stepProps} />
          <RecoveryCard {...stepProps} />
          <TimelineCard trade={trade} />
        </div>
        <div className="lg:sticky lg:top-24 lg:col-span-5">
          <TradeSidebar trade={trade} />
        </div>
      </div>
    </motion.div>
  );
}
