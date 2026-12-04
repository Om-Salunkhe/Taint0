import type { Metadata } from "next";
import { AgentInfoView } from "@/components/market/AgentInfoView";

export const metadata: Metadata = {
  title: "Agent Architecture & Guardrails",
  description:
    "How Treasury, Actuary, and Recovery share authority over one underwriting balance sheet under on-chain Bloxchain guardrails.",
};

export default function AgentInfoPage() {
  return <AgentInfoView />;
}
