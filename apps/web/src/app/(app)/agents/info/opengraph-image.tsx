import { renderOg } from "@/lib/og/ticket";
import { AGENT_INFO_CARD } from "@/lib/og/cards";

export const alt = "How the Taint Zero agents work";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderOg(AGENT_INFO_CARD);
}
