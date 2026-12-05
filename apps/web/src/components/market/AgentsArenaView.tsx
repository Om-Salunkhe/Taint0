"use client";

import React, { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Skeleton, ErrorState, toast } from "@taintzero/ui";
import { AgentsHeader } from "@/components/market/AgentsHeader";
import { PoolsSection } from "@/components/market/PoolsSection";
import { ApprovalQueueSection } from "@/components/market/ApprovalQueueSection";
import { DecisionsTable } from "@/components/market/DecisionsTable";
import { RefreshError } from "@/components/shared/QueryErrors";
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
          ? "Approved: the insurer is quoting the trade again"
          : "Rejected",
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

  if (!data) {
    return (
      <ErrorState
        title="Could not load the insurers"
        message={error?.message ?? "The agents service did not answer."}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="min-w-0 space-y-6"
    >
      <RefreshError
        what="insurers"
        error={isError ? error : null}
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
        isPending={approvalDecision.isPending}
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
