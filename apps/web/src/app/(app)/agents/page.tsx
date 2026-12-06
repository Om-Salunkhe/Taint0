import type { Metadata } from "next";
import { pageMeta } from "@/lib/og/meta";
import { AgentsArenaView } from "@/components/market/AgentsArenaView";

export const metadata: Metadata = pageMeta(
  "Insurers",
  "Sentinel, Vanguard and Alpha: their pools, quotes, approvals and x402 payments, live from the agents and Hedera.",
);

export default function AgentsPage() {
  return <AgentsArenaView />;
}
