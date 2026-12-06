import type { Metadata } from "next";
import { pageMeta } from "@/lib/og/meta";
import { PoolView } from "@/components/pool/PoolView";

export const metadata: Metadata = pageMeta(
  "Insurer pools",
  "The three insurer pool contracts on Hedera: balances, cover promised, caps, fees and claims.",
);

export default function PoolPage() {
  return <PoolView />;
}
