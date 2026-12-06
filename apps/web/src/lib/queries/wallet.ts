"use client";

import { useQuery } from "@tanstack/react-query";
import type { WalletTokenStatus } from "@taintzero/types";
import { getJson, poll } from "./http";

/**
 * Whether the connected wallet can receive the trade's USDC on Hedera. Re-checked every 15 s while it can't, so the
 * form updates once the buyer associates the token in their wallet.
 */
export function useWalletToken(address: string | undefined) {
  return useQuery<WalletTokenStatus>({
    queryKey: ["wallet-token", address?.toLowerCase()],
    queryFn: () => getJson(`/api/wallets/${address}`, "Couldn't check your wallet"),
    enabled: Boolean(address),
    refetchInterval: poll((q) => (q.state.data?.canReceive ? 300_000 : 15_000)),
  });
}
