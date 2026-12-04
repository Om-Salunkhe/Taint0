import type { Metadata } from "next";
import { TradeRoomView } from "@/components/trade/detail/TradeRoomView";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Trade Room ${id}`,
    description:
      "Inspect buyer zkTLS passport, competing AI underwriter bids, Hedera escrow custody, and automated bank freeze claim settlement.",
  };
}

export default async function TradeRoomPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TradeRoomView tradeId={id} />;
}
