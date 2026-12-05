import type { Metadata } from "next";
import { PoolView } from "@/components/pool/PoolView";

export const metadata: Metadata = {
  title: "Insurer pools",
  description:
    "The three insurer pool contracts on Hedera: balances, cover promised, caps, fees and claims.",
};

export default function PoolPage() {
  return <PoolView />;
}
