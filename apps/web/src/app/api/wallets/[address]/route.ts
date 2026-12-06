import type { WalletTokenStatus } from "@taintzero/types";
import { ok, parseId, route } from "@/server/api";
import { walletToken } from "@/server/contracts";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ address: string }> };

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/**
 * Whether a wallet can receive the trade's USDC on Hedera (mirror node): it must be a Hedera account, associated with
 * the token or with free automatic associations. The buyer's form checks it before listing, since Escrow releases the
 * USDC to that wallet.
 */
export const GET = route<Params>(async (request, { params }) => {
  const address = parseId((await params).address, EVM_ADDRESS, "wallet");
  const body: WalletTokenStatus = { address, ...(await walletToken(address)) };
  return ok(request, body, "no-store");
});
