"use client";

import React from "react";
import { ThemeProvider } from "./ThemeProvider";
import { QueryProvider } from "./QueryProvider";
import { ToastProvider } from "./ToastProvider";
import { WalletProvider } from "./WalletProvider";
import { TxTrackerProvider } from "@/components/shared/TxTracker";

export function RootProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <QueryProvider>
        <WalletProvider>
          <TxTrackerProvider>
            <ToastProvider>{children}</ToastProvider>
          </TxTrackerProvider>
        </WalletProvider>
      </QueryProvider>
    </ThemeProvider>
  );
}
