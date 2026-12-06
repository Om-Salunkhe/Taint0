import type { Metadata } from "next";
import { pageMeta } from "@/lib/og/meta";
import { CreateTradePage as CreateTradeView } from "@/components/trade/create/CreateTradeView";

export const metadata: Metadata = pageMeta(
  "New trade",
  "Open a protected sale of USDC for rupees, or list a buy order. The buyer proves their bank account and three insurers quote cover.",
);

export default function CreateTradePage() {
  return <CreateTradeView />;
}
