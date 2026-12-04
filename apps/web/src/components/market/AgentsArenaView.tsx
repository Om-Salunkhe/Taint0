"use client";

import React, { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Skeleton, ErrorState, toast } from "@taintzero/ui";
import { AgentsHeader } from "@/components/market/AgentsHeader";
import { PoolsSection } from "@/components/market/PoolsSection";
import { ApprovalQueueSection } from "@/components/market/ApprovalQueueSection";
import { DecisionsTable } from "@/components/market/DecisionsTable";
import { useAgentAction, useAgentsDashboard } from "@/lib/queries/agents";

export function AgentsArenaView() {
  const reduceMotion = useReducedMotion();
  const { data, isLoading, isError, refetch } = useAgentsDashboard();
  const agentAction = useAgentAction();

  const [selectedFilter, setSelectedFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const filteredEvents = useMemo(() => {
    if (!data?.decisions) return [];
    return data.decisions.filter((ev) => {
      if (selectedFilter === "Decline") {
        if (ev.event !== "Decline") return false;
      } else if (selectedFilter !== "all" && ev.agentEns !== selectedFilter) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          ev.tradeId.toLowerCase().includes(q) ||
          ev.agentName.toLowerCase().includes(q) ||
          ev.buyerProfile.toLowerCase().includes(q) ||
          ev.agentEns.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data?.decisions, selectedFilter, searchQuery]);

  const handleReset = () => {
    setSelectedFilter("all");
    setSearchQuery("");
  };

  const handleApprovalAction = async (
    approvalId: string,
    action: "approve_trade" | "reject_trade",
  ) => {
    try {
      await agentAction.mutateAsync({ approvalId, action });
      toast.success(
        action === "approve_trade"
          ? "Co-sign approved on-chain"
          : "Action rejected",
      );
    } catch {
      toast.error("Failed to process co-sign action");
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

  if (isError || !data) {
    return (
      <ErrorState
        title="Could not load Firm Console"
        message="Unable to fetch consensus telemetry from the network."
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
      <AgentsHeader poolHealth={data.poolHealth} />

      <PoolsSection
        pools={data.pools}
        selectedFilter={selectedFilter}
        onSelect={setSelectedFilter}
      />

      <ApprovalQueueSection
        approvals={data.approvals}
        isPending={agentAction.isPending}
        onAction={(approvalId, action) => {
          void handleApprovalAction(approvalId, action);
        }}
      />

      <DecisionsTable
        events={filteredEvents}
        selectedFilter={selectedFilter}
        searchQuery={searchQuery}
        onFilterChange={setSelectedFilter}
        onSearchChange={setSearchQuery}
        onReset={handleReset}
      />
    </motion.div>
  );
}
