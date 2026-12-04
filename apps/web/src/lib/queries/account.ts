"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AccountStateResponse } from "@taintzero/types";

export interface UpdateAccountInput {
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

export function useAccountState() {
  return useQuery<AccountStateResponse>({
    queryKey: ["account", "state"],
    queryFn: async () => {
      const res = await fetch("/api/account");
      if (!res.ok) throw new Error("Failed to fetch account state");
      return (await res.json()) as AccountStateResponse;
    },
  });
}

export function useUpdateAccount() {
  const queryClient = useQueryClient();

  return useMutation<
    { success: boolean; txHash: string; account: AccountStateResponse },
    Error,
    UpdateAccountInput
  >({
    mutationFn: async (input) => {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error("Failed to update account");
      return (await res.json()) as {
        success: boolean;
        txHash: string;
        account: AccountStateResponse;
      };
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["account", "state"], data.account);
    },
  });
}
