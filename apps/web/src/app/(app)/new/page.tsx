import type { Metadata } from "next";
import { CreateTradePage as CreateTradeView } from "@/components/trade/create/CreateTradeView";

export const metadata: Metadata = {
  title: "Create Order",
  description:
    "Lock escrow collateral, verify buyer zkTLS bank passport, and request competing freeze cover quotes.",
};

export default function CreateTradePage() {
  return <CreateTradeView />;
}
