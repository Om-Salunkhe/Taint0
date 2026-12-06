import { z } from "zod";
import type { TradeConfig } from "@taintzero/types";

/** A UPI ID (VPA), `name@bank`: the same check the agents apply (apps/agents/src/upi.ts). */
export const UPI_ID = /^[\w.-]+@[\w.-]+$/;

/**
 * Seller: sells USDC at their own rupee price, for a cover length, at a cover level or the agent's choice. Bounds come
 * from the agents' settings (GET /config): the cover length from PolicyManager, the amounts from the agents API.
 */
export function buildSellSchema(config: TradeConfig) {
  const { minHours, maxHours } = config.coverDuration;
  const maxCover = maxHours ?? config.tradeLimits.maxCoverHours;
  return z.object({
    amountUsdc: z.coerce
      .number({ invalid_type_error: "Enter an amount" })
      .positive("Enter an amount")
      .max(config.tradeLimits.maxAmountUsdc, `At most ${config.tradeLimits.maxAmountUsdc.toLocaleString("en-IN")} USDC`),
    priceInr: z.coerce.number({ invalid_type_error: "Enter your price" }).positive("Enter your price per USDC"),
    coverHours: z.coerce
      .number({ invalid_type_error: "Enter the cover length" })
      .min(minHours ?? 0, `The contracts need at least ${minHours ?? 0} hour${minHours === 1 ? "" : "s"} of cover`)
      .max(maxCover, `At most ${maxCover} hours (${Math.round(maxCover / 24)} days)`),
    /** "auto": the seller's agent picks the level by its rule. */
    cover: z.union([z.literal("auto"), z.enum(config.coverLevels.map(String) as [string, ...string[]])]),
    /** "auto": cheapest quotes first; an insurer key: that insurer leads the cover. */
    lead: z.union([z.literal("auto"), z.enum(config.insurers.map((i) => i.key) as [string, ...string[]])]),
    buyerName: z.string().trim().max(120).optional(),
    upiId: z.string().trim().min(1, "Enter your UPI ID").max(100, "At most 100 characters").regex(UPI_ID, "A UPI ID looks like name@bank"),
    upiName: z.string().trim().max(60, "At most 60 characters").optional(),
  });
}

/** Buyer: lists how many rupees they want to spend and their price per USDC. */
export function buildListingSchema(config: TradeConfig) {
  return z.object({
    amountInr: z.coerce
      .number({ invalid_type_error: "Enter an amount" })
      .positive("Enter an amount")
      .max(config.tradeLimits.maxAmountInr, `At most ₹${config.tradeLimits.maxAmountInr.toLocaleString("en-IN")}`),
    priceInr: z.coerce.number({ invalid_type_error: "Enter your price" }).positive("Enter your price per USDC"),
  });
}

export type SellFormValues = z.infer<ReturnType<typeof buildSellSchema>>;
export type ListingFormValues = z.infer<ReturnType<typeof buildListingSchema>>;

/** Rupees the buyer pays for a sale, to the paisa. */
export const saleInr = (amountUsdc: number, priceInr: number) => Math.round(amountUsdc * priceInr * 100) / 100;
