import { NextResponse } from "next/server";
import type { AgentAccountsResponse } from "@taintzero/types";
import { agentsErrorResponse, agentsFetch } from "@/server/agents";
import { buyerOwedUsdc, sellerDebtUsdc, settle, usdcBalance } from "@/server/contracts";

export const dynamic = "force-dynamic";

interface RawAccount {
  accountId: string;
  evmAddress: string;
  link: string;
}

/**
 * The buyer and seller agents' accounts. Who they are comes from the agents; USDC balances from the mirror node; the
 * seller's debt (PolicyManager.debtOf) and the buyer's lock credit (BuyerLock.buyerOwed) from the contracts.
 */
export async function GET() {
  try {
    const raw = await agentsFetch<{ buyer: RawAccount; seller: RawAccount & { upiConfigured: boolean } }>("/accounts");
    const [buyerBalance, sellerBalance, debt, owed] = await Promise.all([
      settle(usdcBalance(raw.buyer.accountId)),
      settle(usdcBalance(raw.seller.accountId)),
      settle(sellerDebtUsdc(raw.seller.evmAddress)),
      settle(buyerOwedUsdc(raw.buyer.evmAddress)),
    ]);
    const body: AgentAccountsResponse = {
      buyer: { ...raw.buyer, usdcBalance: buyerBalance, lockOwedUsdc: owed },
      seller: { ...raw.seller, usdcBalance: sellerBalance, debtUsdc: debt },
    };
    return NextResponse.json(body);
  } catch (err) {
    return agentsErrorResponse(err);
  }
}
