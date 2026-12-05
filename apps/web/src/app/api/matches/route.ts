import { NextResponse } from "next/server";
import { z } from "zod";
import type { BuyerMatch } from "@taintzero/types";
import { agentsErrorResponse, agentsFetch } from "@/server/agents";

export const dynamic = "force-dynamic";

const Query = z.object({
  amountUsdc: z.coerce.number().positive(),
  coverPct: z.coerce.number().int().positive(),
  coverHours: z.coerce.number().positive(),
});

/** The best listed buyers for a sale, with an indicative fee. The real fee comes from the insurers' signed quotes. */
export async function GET(request: Request) {
  const q = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!q.success) return NextResponse.json({ error: "amountUsdc, coverPct and coverHours are required." }, { status: 400 });
  try {
    const params = new URLSearchParams({
      amountUsdc: String(q.data.amountUsdc),
      coverPct: String(q.data.coverPct),
      coverHours: String(q.data.coverHours),
    });
    return NextResponse.json({ matches: await agentsFetch<BuyerMatch[]>(`/matches?${params}`) });
  } catch (err) {
    return agentsErrorResponse(err);
  }
}
