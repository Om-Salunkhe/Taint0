import { NextResponse } from "next/server";
import type { TradeBuilderConfig } from "@taintzero/types";
import { TRADE_BUILDER_CONFIG } from "@/lib/mock/data";

export const dynamic = "force-dynamic";

/** Order form config: network, tokens, pricing, limits, defaults and copy. */
export async function GET() {
  return NextResponse.json<TradeBuilderConfig>(TRADE_BUILDER_CONFIG);
}
