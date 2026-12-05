import type { Metadata } from "next";
import { AgentInfoView } from "@/components/market/AgentInfoView";

export const metadata: Metadata = {
  title: "How the agents work",
  description:
    "Three competing insurers, the buyer's and seller's agents and a recovery agent: who does what in a protected trade, and what the contracts stop them doing.",
};

export default function AgentInfoPage() {
  return <AgentInfoView />;
}
