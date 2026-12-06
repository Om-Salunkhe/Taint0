import { liveOrNull, renderOg } from "@/lib/og/ticket";
import { tradeCard } from "@/lib/og/cards";
import { TRADE_ID, loadTrade } from "@/server/trades";

export const alt = "A protected trade on Taint Zero";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
// The trade is read from the agents when a link is shared.
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!TRADE_ID.test(id)) return renderOg(tradeCard("", null));
  return renderOg(tradeCard(id, await liveOrNull(() => loadTrade(id))));
}
