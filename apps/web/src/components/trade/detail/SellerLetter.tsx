"use client";

import { useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { useConnection, useSignMessage } from "wagmi";
import { useAgentAccounts } from "@/lib/queries/account";
import { postJson } from "@/lib/queries/http";
import { letterMessage } from "@/lib/letter";
import { shortAddress } from "@/lib/wallet/format";

/**
 * The seller's dispute letter. It names the seller's own UPI reference, so the agents give it only to the seller's
 * wallet: the connected wallet signs a short message and the letter is shown here, never stored in the browser.
 */
export function SellerLetter({ tradeId }: { tradeId: string }) {
  const { address, isConnected } = useConnection();
  const { mutateAsync: signMessage } = useSignMessage();
  const accounts = useAgentAccounts();
  const seller = accounts.data?.seller.evmAddress;
  const [letter, setLetter] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const isSeller = !!address && !!seller && address.toLowerCase() === seller.toLowerCase();

  async function read() {
    setBusy(true);
    setError(undefined);
    try {
      const signedAt = new Date().toISOString();
      const signature = await signMessage({ message: letterMessage(tradeId, signedAt) });
      const r = await postJson<{ letter: string }>(`/api/trades/${encodeURIComponent(tradeId)}/letter`, { signedAt, signature }, "Couldn't open the letter");
      setLetter(r.letter);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-tint/[0.08] space-y-2 rounded-xl border p-3 text-xs">
      <p className="text-foreground flex items-center gap-2 font-semibold">
        <FileText className="h-3.5 w-3.5" /> Letter to the bank
      </p>
      {letter ? (
        <pre className="text-foreground-secondary font-sans whitespace-pre-wrap">{letter}</pre>
      ) : !isConnected ? (
        <p className="text-muted">Connect the seller&apos;s wallet to read it. It includes the payment&apos;s UPI reference.</p>
      ) : !isSeller ? (
        <p className="text-muted">
          Only the seller&apos;s wallet{seller ? ` (${shortAddress(seller)})` : ""} can read this letter. The connected wallet is{" "}
          {shortAddress(address!)}.
        </p>
      ) : (
        <button
          type="button"
          onClick={() => void read()}
          disabled={busy}
          className="bg-tint/[0.06] hover:bg-tint/[0.1] text-foreground inline-flex items-center gap-2 rounded-lg px-3 py-2 font-medium disabled:opacity-60"
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Sign to read the letter
        </button>
      )}
      {error && <p className="text-danger">{error}</p>}
    </div>
  );
}
