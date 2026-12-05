"use client";

import React, { useEffect } from "react";
import { WagmiProvider, type Config } from "wagmi";
import { createAppKit, useAppKitTheme } from "@reown/appkit/react";
import { useTheme } from "./ThemeProvider";
import {
  WALLET_NETWORKS,
  wagmiAdapter,
  walletProjectId,
} from "@/lib/wallet/config";

// AppKit must be created once, at module scope, before any of its hooks run.
createAppKit({
  adapters: [wagmiAdapter],
  networks: WALLET_NETWORKS,
  defaultNetwork: WALLET_NETWORKS[0],
  projectId: walletProjectId,
  metadata: {
    name: "Taint Zero",
    description: "AI-underwritten freeze protection for P2P traders",
    url: typeof window !== "undefined" ? window.location.origin : "",
    icons: [],
  },
  features: { analytics: false, email: false, socials: false },
  themeVariables: { "--apkt-accent": "#34c7b0" /* --color-brand */ },
});

/** Keeps the AppKit modal in the app's light/dark mode. */
function WalletThemeSync() {
  const { theme } = useTheme();
  const { setThemeMode } = useAppKitTheme();
  useEffect(() => setThemeMode(theme), [theme, setThemeMode]);
  return null;
}

/**
 * Wagmi + AppKit. Must sit inside ThemeProvider and QueryProvider: wagmi reuses
 * the app's QueryClient.
 */
export function WalletProvider({ children }: { children: React.ReactNode }) {
  return (
    <WagmiProvider config={wagmiAdapter.wagmiConfig as Config}>
      <WalletThemeSync />
      {children}
    </WagmiProvider>
  );
}
