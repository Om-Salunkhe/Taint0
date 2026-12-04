import { z } from "zod";

export const tradeOrderSchema = z.object({
  side: z.enum(["sell", "buy"]),
  tokenSymbol: z.enum(["USDT", "USDC"]),
  inrAmount: z.coerce
    .number()
    .min(1000, "Minimum trade is ₹1,000")
    .max(500000, "Maximum trade is ₹5,00,000"),
  rate: z.coerce.number().min(80),
  coverWindow: z.enum(["10m", "30d", "90d"]),
  upiId: z
    .string()
    .trim()
    .min(3, "Enter a valid UPI ID")
    .regex(/^[\w.-]+@[\w.-]+$/, "Enter a valid UPI ID (e.g. name@okhdfcbank)"),
});

export type TradeOrderFormValues = z.infer<typeof tradeOrderSchema>;
