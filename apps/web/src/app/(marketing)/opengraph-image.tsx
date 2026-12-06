import { renderOg } from "@/lib/og/ticket";
import { LANDING_CARD } from "@/lib/og/cards";

export const alt = "Taint Zero: P2P freeze cover priced by competing AI insurers";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderOg(LANDING_CARD);
}
