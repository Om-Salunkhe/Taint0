import type { Metadata } from "next";
import { TradesHubView } from "@/components/trade/TradesHubView";

export const metadata: Metadata = {
  title: "Protected Trades & Claims",
  description:
    "Every trade the buyer's and seller's agents are running: bank checks, quotes, escrow, UPI payment proofs and claims.",
  openGraph: {
    title: "Protected Trades & Claims | Taint Zero",
    description:
      "Every trade the buyer's and seller's agents are running: bank checks, quotes, escrow, UPI payment proofs and claims.",
  },
};

export default function TradesPage() {
  return <TradesHubView />;
}
