import type { Metadata } from "next";
import { pageMeta } from "@/lib/og/meta";
import { TradeRoomView } from "@/components/trade/detail/TradeRoomView";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return pageMeta(
    `Trade Room ${id}`,
    "One trade, step by step: the buyer's bank check, the insurers' signed quotes, the escrow and payment proofs, and any claim or recovery.",
  );
}

export default async function TradeRoomPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TradeRoomView tradeId={id} />;
}
