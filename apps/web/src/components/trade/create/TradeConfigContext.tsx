"use client";

import { createContext, useContext } from "react";
import type { TradeBuilderConfig } from "@taintzero/types";

const TradeConfigContext = createContext<TradeBuilderConfig | null>(null);

/** Supplies the API's trade config to the order form. CreateTradeView renders it once the config has loaded. */
export const TradeConfigProvider = TradeConfigContext.Provider;

export function useTradeConfig(): TradeBuilderConfig {
  const config = useContext(TradeConfigContext);
  if (!config) {
    throw new Error("useTradeConfig must be used inside TradeConfigProvider");
  }
  return config;
}
