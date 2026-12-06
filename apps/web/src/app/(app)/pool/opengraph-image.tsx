import { liveOrNull, renderOg } from "@/lib/og/ticket";
import { poolCard } from "@/lib/og/cards";
import { loadPoolOverview } from "@/server/pools";

export const alt = "Taint Zero insurer pools: balances and cover promised, read from the contracts";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
// Pool balances are read from the contracts when a link is shared, not at build time.
export const dynamic = "force-dynamic";

export default async function Image() {
  return renderOg(poolCard(await liveOrNull(loadPoolOverview)));
}
