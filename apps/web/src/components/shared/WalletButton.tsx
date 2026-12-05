"use client";

import React from "react";
import { Wallet } from "lucide-react";
import { useAppKit, useAppKitAccount } from "@reown/appkit/react";
import { shortAddress } from "@/lib/wallet/format";

const FOCUS_RING =
  "focus-visible:ring-brand/50 focus-visible:ring-2 focus-visible:outline-none";

/** Opens the AppKit modal: connect when disconnected, account view when connected. */
export function WalletButton({ className = "" }: { className?: string }) {
  const { open } = useAppKit();
  const { address, isConnected } = useAppKitAccount();

  return (
    <button
      type="button"
      onClick={() => void open(isConnected ? { view: "Account" } : undefined)}
      aria-label={isConnected ? "Wallet account" : "Connect wallet"}
      className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors sm:px-3 ${FOCUS_RING} ${
        isConnected
          ? "border-tint/[0.08] bg-tint/[0.03] text-foreground hover:border-tint/[0.16]"
          : "border-brand/30 bg-brand/10 text-brand-muted hover:bg-brand/20"
      } ${className}`}
    >
      {isConnected ? (
        <>
          <span className="bg-success-light h-1.5 w-1.5 rounded-full" />
          <span className="font-mono text-[11px]">{shortAddress(address)}</span>
        </>
      ) : (
        <>
          <Wallet className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">Connect</span>
        </>
      )}
    </button>
  );
}
