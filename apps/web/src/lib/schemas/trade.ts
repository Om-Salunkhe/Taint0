import { z } from "zod";
import type { OrderLimits } from "@taintzero/types";

const tokenSymbol = z.enum(["USDT", "USDC"]);

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Seller: enters crypto, picks cover + underwriter + premium source, gets paid by UPI. */
function sellOrderSchema(limits: OrderLimits["sell"]) {
  return z.object({
    side: z.literal("sell"),
    tokenSymbol,
    cryptoAmount: z.coerce
      .number({ invalid_type_error: "Enter an amount" })
      .min(limits.minCrypto, `Minimum sale is ${limits.minCrypto}`)
      .max(
        limits.maxCrypto,
        `Maximum sale is ${limits.maxCrypto.toLocaleString("en-IN")}`,
      ),
    coverWindow: z.enum(["10m", "30d", "90d"]),
    underwriter: z.enum(["auto", "sentinel", "vanguard", "alpha"]),
    premiumSource: z.enum(["deduct", "separate"]),
    upiId: z
      .string()
      .trim()
      .min(3, "Enter a valid UPI ID")
      .regex(
        /^[\w.-]+@[\w.-]+$/,
        "Enter a valid UPI ID (e.g. name@okhdfcbank)",
      ),
  });
}

/** Buyer: enters fiat to spend. Cover terms and UPI belong to the seller they match with. */
function buyOrderSchema(limits: OrderLimits["buy"]) {
  return z.object({
    side: z.literal("buy"),
    tokenSymbol,
    fiatAmount: z.coerce
      .number({ invalid_type_error: "Enter an amount" })
      .min(limits.minInr, `Minimum trade is ${inr(limits.minInr)}`)
      .max(limits.maxInr, `Maximum trade is ${inr(limits.maxInr)}`),
  });
}

/** Order form schema. Limits come from the API's trade config. */
export function buildTradeOrderSchema(limits: OrderLimits) {
  return z.discriminatedUnion("side", [
    sellOrderSchema(limits.sell),
    buyOrderSchema(limits.buy),
  ]);
}

export type SellOrderFormValues = z.infer<ReturnType<typeof sellOrderSchema>>;
export type BuyOrderFormValues = z.infer<ReturnType<typeof buyOrderSchema>>;
export type TradeOrderFormValues = z.infer<
  ReturnType<typeof buildTradeOrderSchema>
>;
