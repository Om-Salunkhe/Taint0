import type { Metadata } from "next";
import { AgentsArenaView } from "@/components/market/AgentsArenaView";

export const metadata: Metadata = {
  title: "Insurers",
  description:
    "Sentinel, Vanguard and Alpha: their pools, quotes, approvals and x402 payments, live from the agents and Hedera.",
};

export default function AgentsPage() {
  return <AgentsArenaView />;
}
