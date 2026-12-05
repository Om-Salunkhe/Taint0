"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { TradeRole } from "@taintzero/types";

const noopStorage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

interface RoleState {
  role: TradeRole;
  setRole: (role: TradeRole) => void;
}

/**
 * Whose side of a trade the UI shows. The agents hold both the buyer's and the seller's keys (one operator runs the
 * demo), so this only chooses which steps are offered; it is a view setting kept on this device, not an identity.
 * Call `useRoleStore.persist.rehydrate()` once on the client.
 */
export const useRoleStore = create<RoleState>()(
  persist(
    (set) => ({
      role: "seller",
      setRole: (role) => set({ role }),
    }),
    {
      name: "taintzero.role",
      storage: createJSONStorage(() => (typeof window === "undefined" ? noopStorage : window.localStorage)),
      skipHydration: true,
    },
  ),
);
