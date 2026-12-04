import type { Metadata } from "next";
import { LandingView } from "@/components/marketing/LandingView";

export const metadata: Metadata = {
  title: {
    absolute: "Taint Zero | P2P Freeze Cover",
  },
  description:
    "Per-trade freeze cover for Indian P2P sellers, priced in seconds by competing AI underwriter agents.",
};

export default function LandingPage() {
  return <LandingView />;
}
