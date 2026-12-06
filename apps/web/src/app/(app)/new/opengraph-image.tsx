import { renderOg } from "@/lib/og/ticket";
import { NEW_TRADE_CARD } from "@/lib/og/cards";

export const alt = "Open a protected trade on Taint Zero";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderOg(NEW_TRADE_CARD);
}
