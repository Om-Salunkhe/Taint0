import type { Metadata } from "next";
import { pageMeta } from "@/lib/og/meta";
import { TradesHubView } from "@/components/trade/TradesHubView";

export const metadata: Metadata = pageMeta(
  "Protected Trades & Claims",
  "Every trade the buyer's and seller's agents are running: bank checks, quotes, escrow, UPI payment proofs and claims.",
);

export default function TradesPage() {
  return <TradesHubView />;
}
