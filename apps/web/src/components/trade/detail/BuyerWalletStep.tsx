"use client";

import React, { useState } from "react";
import { Loader2, Wallet } from "lucide-react";
import { useWriteContract } from "wagmi";
import type { Abi, Address } from "viem";
import { toast } from "@taintzero/ui";
import deployment from "@taintzero/contracts/deployments/hedera-testnet.json";
import escrowAbi from "@taintzero/contracts/deployments/abi/Escrow.json";
import { sameWallet, useTradeWallet } from "@/lib/wallet/useTradeWallet";
import { shortAddress } from "@/lib/wallet/format";
import { InlineError } from "@/components/shared/QueryErrors";

/**
 * When the trade uses the buyer's own wallet, the agents can't sign for it: the buyer marks the payment as started
 * from that wallet (Escrow.markPaymentStarted, once, before the deadline: 15 more minutes for the seller's check).
 */
export function BuyerMarkPaymentStarted({ tradeId, buyerWallet }: { tradeId: string; buyerWallet: string }) {
  const wallet = useTradeWallet();
  const write = useWriteContract();
  const [error, setError] = useState<string | null>(null);
  const isBuyer = sameWallet(wallet.address, buyerWallet);

  const mark = async () => {
    setError(null);
    try {
      const hash = await write.mutateAsync({
        address: deployment.contracts.Escrow as Address,
        abi: escrowAbi as Abi,
        functionName: "markPaymentStarted",
        args: [tradeId],
        chainId: deployment.chainId,
      });
      toast.success(`Payment marked as started: 15 more minutes (${hash.slice(0, 10)}…)`);
    } catch (err) {
      // Wallet errors are long; the first line says what happened (rejected, already marked, past the deadline).
      setError(((err as { shortMessage?: string }).shortMessage ?? (err as Error).message).split("\n")[0] ?? null);
    }
  };

  return (
    <div className="space-y-2 text-xs">
      <p className="text-muted">
        Seller slow to check? Mark the payment as started from your wallet for 15 more minutes (once, before the deadline).
      </p>
      <button
        type="button"
        onClick={() => void (isBuyer ? mark() : wallet.openWallet())}
        disabled={write.isPending}
        className="bg-tint/[0.06] hover:bg-tint/[0.1] text-foreground inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium disabled:opacity-60"
      >
        {write.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wallet className="h-3.5 w-3.5" />}
        {isBuyer ? "Mark payment started" : `Connect the buyer's wallet ${shortAddress(buyerWallet)}`}
      </button>
      {error && <InlineError message={error} />}
    </div>
  );
}
