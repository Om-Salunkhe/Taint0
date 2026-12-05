import { NextResponse } from "next/server";
import type { FirmOverviewResponse } from "@taintzero/types";
import {
  MOCK_FIRM_DEPARTMENTS,
  MOCK_FIRM_FEED_TEASER,
  MOCK_FIRM_GUARDRAIL_MATRIX,
} from "@/lib/mock/data";

export const dynamic = "force-dynamic";

/** The firm's departments, guardrail matrix and a short decision feed. */
export async function GET() {
  return NextResponse.json<FirmOverviewResponse>({
    departments: MOCK_FIRM_DEPARTMENTS,
    guardrailMatrix: MOCK_FIRM_GUARDRAIL_MATRIX,
    feedTeaser: MOCK_FIRM_FEED_TEASER,
  });
}
