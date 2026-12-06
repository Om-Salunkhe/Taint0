"use client";

import { useAppKit, useAppKitAccount } from "@reown/appkit/react";

/**
 * The connected wallet, from the app's AppKit setup (`WalletProvider`), with a way to open its connect window.
 * The order forms require it: the buyer's wallet receives the USDC, and the seller's must be the seller's address.
 */
export function useTradeWallet() {
  const { open } = useAppKit();
  const { address, isConnected } = useAppKitAccount();
  return {
    address: isConnected ? address : undefined,
    isConnected: isConnected && Boolean(address),
    /** Opens the connect window, or the account view when connected (to switch accounts). */
    openWallet: () => void open(isConnected ? { view: "Account" } : undefined),
  };
}

/** Same wallet, ignoring case (EVM addresses are case-insensitive). */
export const sameWallet = (a: string | undefined, b: string | undefined) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
