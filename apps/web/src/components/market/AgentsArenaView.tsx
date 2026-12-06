"use client";

import React, { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { EmptyState, Skeleton, ErrorState, toast } from "@taintzero/ui";
import { AgentsHeader } from "@/components/market/AgentsHeader";
import { PoolsSection } from "@/components/market/PoolsSection";
import { ApprovalQueueSection } from "@/components/market/ApprovalQueueSection";
import { DecisionsTable } from "@/components/market/DecisionsTable";
import { OfflineBanner, RefreshError } from "@/components/shared/QueryErrors";
import { isServiceDown } from "@/lib/queries/http";
import { useAgentsDashboard, useApprovalDecision } from "@/lib/queries/agents";

export function AgentsArenaView() {
  const reduceMotion = useReducedMotion();
  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = useAgentsDashboard({ live: true });
  const approvalDecision = useApprovalDecision();

  const [selectedFilter, setSelectedFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const filteredEvents = useMemo(() => {
    if (!data?.quotes) return [];
    return data.quotes.filter((ev) => {
      if (selectedFilter === "refuse") {
        if (ev.decision !== "refuse") return false;
      } else if (selectedFilter !== "all" && ev.insurer !== selectedFilter) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          ev.tradeId.toLowerCase().includes(q) ||
          ev.insurerName.toLowerCase().includes(q) ||
          ev.groupLabel.toLowerCase().includes(q) ||
          ev.ens.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data?.quotes, selectedFilter, searchQuery]);

  const handleReset = () => {
    setSelectedFilter("all");
    setSearchQuery("");
  };

  const handleDecision = async (
    approvalId: string,
    decision: "approve" | "reject",
  ) => {
    try {
      await approvalDecision.mutateAsync({ approvalId, decision });
      toast.success(
        decision === "approve"
          ? "Approved. The insurer will quote this trade now."
          : "Rejected. The insurer won't quote this trade.",
      );
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  if (isLoading) {
    return (
      <div className="min-w-0 space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <Skeleton className="h-10 w-72 rounded-xl" />
          <Skeleton className="h-10 w-80 rounded-xl" />
        </div>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
        <Skeleton className="h-14 w-full rounded-2xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  // Nothing loaded: keep the page's heading and say why below it, instead of replacing the page.
  if (!data) {
    return (
      <div className="min-w-0 space-y-6">
        <AgentsHeader />
        {isServiceDown(error) ? (
          <>
            <OfflineBanner
              title="Agents are offline"
              message="Quotes, pools and approvals will show up as soon as they're back. This page checks again on its own."
              onRetry={() => void refetch()}
              busy={isFetching}
            />
            <EmptyState title="Insurers unavailable" description="Nothing to show until the agents are back online." />
          </>
        ) : (
          <ErrorState
            title="Couldn't load the insurers"
            message={error?.message ?? "Try again in a moment."}
            onRetry={() => void refetch()}
          />
        )}
      </div>
    );
  }

  // Loaded once, then the agents stopped answering: keep the data, pause decisions.
  const offline = isError && isServiceDown(error);

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="min-w-0 space-y-6"
    >
      {offline && (
        <OfflineBanner
          title="Agents are offline"
          message={`Showing data from ${new Date(dataUpdatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Approvals are paused until they're back.`}
          onRetry={() => void refetch()}
          busy={isFetching}
        />
      )}
      <RefreshError
        what="insurers"
        error={isError && !offline ? error : null}
        updatedAt={dataUpdatedAt}
        onRetry={() => void refetch()}
        busy={isFetching}
      />
      <AgentsHeader totals={data.totals} contractsReady={data.contractsReady} />

      <PoolsSection
        insurers={data.insurers}
        selectedFilter={selectedFilter}
        onSelect={setSelectedFilter}
      />

      <ApprovalQueueSection
        approvals={data.approvals}
        insurers={data.insurers}
        isPending={approvalDecision.isPending || offline}
        onDecide={(approvalId, decision) => {
          void handleDecision(approvalId, decision);
        }}
      />

      <DecisionsTable
        events={filteredEvents}
        quotesTopic={data.topics.find((t) => t.name === "quotes")}
        selectedFilter={selectedFilter}
        searchQuery={searchQuery}
        onFilterChange={setSelectedFilter}
        onSearchChange={setSearchQuery}
        onReset={handleReset}
      />
    </motion.div>
  );
}
