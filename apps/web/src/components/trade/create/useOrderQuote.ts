"use client";

import { useWatch, type DeepPartial } from "react-hook-form";
import type {
  CoverWindowOption,
  PremiumSource,
  TradeTokenSymbol,
  UnderwriterChoice,
} from "@taintzero/types";
import type {
  SellOrderFormValues,
  TradeOrderFormValues,
} from "@/lib/schemas/trade";
import {
  fiatToCrypto,
  quoteSell,
  tokenRate,
  type SellQuote,
} from "@/lib/pricing/cover";
import { useTradeConfig } from "./TradeConfigContext";

type Token = TradeTokenSymbol;

export type OrderQuote =
  | {
      side: "sell";
      token: Token;
      rate: number;
      cryptoAmount: number;
      coverWindow: CoverWindowOption;
      underwriter: UnderwriterChoice;
      premiumSource: PremiumSource;
      upiId: string;
      quote: SellQuote;
    }
  | {
      side: "buy";
      token: Token;
      rate: number;
      fiatAmount: number;
      cryptoAmount: number;
    };

/** Live, fully-defaulted view of the order form plus its derived pricing. */
export function useOrderQuote(): OrderQuote {
  const values = useWatch<TradeOrderFormValues>();
  const { pricing, orderDefaults, tokens } = useTradeConfig();
  const token = values.tokenSymbol ?? tokens[0]?.id ?? "USDT";
  const rate = tokenRate(tokens, token);

  if (values.side === "buy") {
    const fiatAmount = Number(values.fiatAmount) || 0;
    return {
      side: "buy",
      token,
      rate,
      fiatAmount,
      cryptoAmount: fiatToCrypto(rate, fiatAmount),
    };
  }

  // The form always carries a side; anything that isn't a buy is the sell form.
  const sell = values as DeepPartial<SellOrderFormValues>;
  const cryptoAmount = Number(sell.cryptoAmount) || 0;
  const coverWindow = sell.coverWindow ?? orderDefaults.sell.coverWindow;
  const underwriter = sell.underwriter ?? orderDefaults.sell.underwriter;
  const premiumSource = sell.premiumSource ?? orderDefaults.sell.premiumSource;

  return {
    side: "sell",
    token,
    rate,
    cryptoAmount,
    coverWindow,
    underwriter,
    premiumSource,
    upiId: sell.upiId?.trim() ?? "",
    quote: quoteSell(pricing, rate, {
      cryptoAmount,
      coverWindow,
      underwriter,
      premiumSource,
    }),
  };
}
