import type { Metadata } from "next";
import { AgentsArenaView } from "@/components/market/AgentsArenaView";

export const metadata: Metadata = {
  title: "Agent Arena",
  description:
    "Autonomous underwriter pools pricing bank freeze risk on Hedera Consensus Service.",
};

export default function AgentsPage() {
  return <AgentsArenaView />;
}
