import { NextResponse } from "next/server";
import type { AccountStateResponse } from "@taintzero/types";
import {
  MOCK_ACCOUNT_STATE,
  MOCK_DEMO_ACCOUNTS,
  MOCK_NOTIFICATIONS,
} from "@/lib/mock/data";

export const dynamic = "force-dynamic";

interface PatchAccountBody {
  action:
    | "switch_account"
    | "toggle_role"
    | "associate_token"
    | "save_profile"
    | "mark_notifications_read";
  accountId?: string;
  role?: string;
  symbol?: "USDT" | "USDC";
  legalName?: string;
  coverWindow?: string;
}

function buildAccountPayload(): AccountStateResponse {
  const activeAccount =
    MOCK_DEMO_ACCOUNTS.find(
      (a) => a.id === MOCK_ACCOUNT_STATE.activeAccountId,
    ) ?? MOCK_DEMO_ACCOUNTS[0]!;

  return {
    activeAccount,
    demoAccounts: MOCK_DEMO_ACCOUNTS,
    roles: MOCK_ACCOUNT_STATE.roles,
    tokens: MOCK_ACCOUNT_STATE.tokens,
    legalName: MOCK_ACCOUNT_STATE.legalName,
    coverWindow: MOCK_ACCOUNT_STATE.coverWindow,
    notifications: MOCK_NOTIFICATIONS,
  };
}

export async function GET() {
  return NextResponse.json(buildAccountPayload());
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as PatchAccountBody;

    if (body.action === "switch_account" && body.accountId) {
      const found = MOCK_DEMO_ACCOUNTS.find((a) => a.id === body.accountId);
      if (found) {
        MOCK_ACCOUNT_STATE.activeAccountId = found.id;
        MOCK_ACCOUNT_STATE.legalName = found.legalName;
        MOCK_ACCOUNT_STATE.tokens = MOCK_ACCOUNT_STATE.tokens.map((t) => ({
          ...t,
          balance: t.symbol === "USDT" ? found.usdtBalance : found.usdcBalance,
        }));
      }
    }

    if (body.action === "toggle_role" && body.role) {
      const exists = MOCK_ACCOUNT_STATE.roles.includes(body.role);
      MOCK_ACCOUNT_STATE.roles = exists
        ? MOCK_ACCOUNT_STATE.roles.filter((r) => r !== body.role)
        : [...MOCK_ACCOUNT_STATE.roles, body.role];
    }

    if (body.action === "associate_token" && body.symbol) {
      MOCK_ACCOUNT_STATE.tokens = MOCK_ACCOUNT_STATE.tokens.map((t) =>
        t.symbol === body.symbol ? { ...t, associated: true } : t,
      );
    }

    if (body.action === "save_profile") {
      if (body.legalName !== undefined) {
        MOCK_ACCOUNT_STATE.legalName = body.legalName;
      }
      if (body.coverWindow !== undefined) {
        MOCK_ACCOUNT_STATE.coverWindow = body.coverWindow;
      }
    }

    if (body.action === "mark_notifications_read") {
      MOCK_NOTIFICATIONS.forEach((n) => {
        n.read = true;
      });
    }

    return NextResponse.json({
      success: true,
      txHash: "0x44bc09918231efaa",
      account: buildAccountPayload(),
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to update account" },
      { status: 400 },
    );
  }
}
