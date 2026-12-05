import type { Metadata } from "next";
import { PoolView } from "@/components/pool/PoolView";

export const metadata: Metadata = {
  title: "Underwriter Pool",
  description:
    "Deposit USDC into the shared underwriter balance sheet and earn a share of seller freeze-cover premiums.",
};

export default function PoolPage() {
  return <PoolView />;
}
