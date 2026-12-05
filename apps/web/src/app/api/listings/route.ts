import { NextResponse } from "next/server";
import { z } from "zod";
import type { BuyerListing, CreateListingResponse } from "@taintzero/types";
import { agentsErrorResponse, agentsFetch } from "@/server/agents";

export const dynamic = "force-dynamic";

/** The matching agent's buyer listings, newest first. The agents never serve the buyer's ID. */
export async function GET() {
  try {
    return NextResponse.json({ listings: await agentsFetch<BuyerListing[]>("/listings") });
  } catch (err) {
    return agentsErrorResponse(err);
  }
}

const NewListing = z.object({
  amountInr: z.number().positive().max(10_000_000),
  pricePaisePerUsdc: z.number().int().positive(),
});

/** A buyer lists what they want to buy; one bank proof, then the matching agent lists them by risk group. */
export async function POST(request: Request) {
  const parsed = NewListing.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return NextResponse.json({ error: "Enter the rupee amount and your price per USDC." }, { status: 400 });
  try {
    return NextResponse.json(await agentsFetch<CreateListingResponse>("/listings", { method: "POST", body: parsed.data }));
  } catch (err) {
    return agentsErrorResponse(err);
  }
}
