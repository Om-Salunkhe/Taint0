"use client";

import React from "react";
import { Toaster } from "@taintzero/ui";
import { useTheme } from "./ThemeProvider";

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();

  return (
    <>
      {children}
      <Toaster theme={theme} />
    </>
  );
}
