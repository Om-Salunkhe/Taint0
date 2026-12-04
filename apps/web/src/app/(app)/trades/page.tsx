import type { Metadata } from "next";
import { TradesHubView } from "@/components/trade/TradesHubView";

export const metadata: Metadata = {
  title: "Protected Trades & Claims",
  description:
    "Track covered P2P orders, active Hedera escrow shields, UPI settlement status, and automated bank freeze claim payouts.",
  openGraph: {
    title: "Protected Trades & Claims | Taint Zero",
    description:
      "Track covered P2P orders, active Hedera escrow shields, UPI settlement status, and automated bank freeze claim payouts.",
  },
};

export default function TradesPage() {
  return <TradesHubView />;
}
