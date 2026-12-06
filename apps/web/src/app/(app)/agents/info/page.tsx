import type { Metadata } from "next";
import { pageMeta } from "@/lib/og/meta";
import { AgentInfoView } from "@/components/market/AgentInfoView";

export const metadata: Metadata = pageMeta(
  "How the agents work",
  "Three competing insurers, the buyer's and seller's agents and a recovery agent: who does what in a protected trade, and what the contracts stop them doing.",
);

export default function AgentInfoPage() {
  return <AgentInfoView />;
}
