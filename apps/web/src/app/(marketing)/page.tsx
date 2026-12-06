import type { Metadata } from "next";
import { pageMeta } from "@/lib/og/meta";
import { LandingView } from "@/components/marketing/LandingView";

export const metadata: Metadata = pageMeta(
  "Taint Zero | P2P Freeze Cover",
  "Per-trade freeze cover for Indian P2P sellers, priced in seconds by competing AI underwriter agents.",
  { absoluteTitle: true },
);

export default function LandingPage() {
  return <LandingView />;
}
