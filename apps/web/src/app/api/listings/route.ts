import { z } from "zod";
import type { BuyerListing, CreateListingResponse } from "@taintzero/types";
import { agentsFetch } from "@/server/agents";
import { Paging, created, idempotent, page, parseBody, parseQuery, route, sortBy, sortParam } from "@/server/api";

export const dynamic = "force-dynamic";

const STATUSES = ["proving", "listed", "rejected", "matched"] as const;

const ListQuery = z.object({
  status: z.enum(STATUSES, { errorMap: () => ({ message: `status is one of: ${STATUSES.join(", ")}` }) }).optional(),
  sort: sortParam(["amountInr", "pricePaisePerUsdc", "expiresAt"], "-expiresAt"),
  ...Paging,
});

const sortKey = {
  amountInr: (l: BuyerListing) => l.amountInr,
  pricePaisePerUsdc: (l: BuyerListing) => l.pricePaisePerUsdc,
  expiresAt: (l: BuyerListing) => l.expiresAt ?? Number.MAX_SAFE_INTEGER,
};

/** The matching agent's buyer listings. The agents never serve the buyer's ID or bank details. */
export const GET = route(async (request) => {
  const q = parseQuery(request, ListQuery);
  let listings = await agentsFetch<BuyerListing[]>("/listings");
  if (q.status) listings = listings.filter((l) => l.status === q.status);
  return page(request, sortBy(listings, sortKey[q.sort.field], q.sort.desc), q.limit, q.offset);
});

const NewListing = z.object({
  amountInr: z.number({ required_error: "amountInr is required" }).positive("amountInr must be above 0").max(10_000_000),
  pricePaisePerUsdc: z.number({ required_error: "pricePaisePerUsdc is required" }).int().positive(),
  /** The buyer's own wallet: the agents bind the bank proof to it and release the USDC to it. */
  buyerWallet: z.string().regex(/^0x[0-9a-fA-F]{40}$/, "buyerWallet must be a 0x address").optional(),
});

/**
 * A buyer lists what they want to buy. The listing starts as `proving` (the buyer's bank check, a long-running job):
 * follow it at the Location URL until it is `listed` or `rejected`. Send an Idempotency-Key to avoid duplicates.
 */
export const POST = route(async (request) => {
  const text = await request.text();
  return idempotent(request, text, async () => {
    const input = parseBody(text, NewListing);
    const listing = await agentsFetch<CreateListingResponse>("/listings", { method: "POST", body: input });
    return created(listing, `/api/listings/${encodeURIComponent(listing.listingId)}`);
  });
});
