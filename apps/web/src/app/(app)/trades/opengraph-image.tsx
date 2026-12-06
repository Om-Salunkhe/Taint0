import { renderOg } from "@/lib/og/ticket";
import { TRADES_CARD } from "@/lib/og/cards";

export const alt = "Taint Zero trades and claims";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderOg(TRADES_CARD);
}
