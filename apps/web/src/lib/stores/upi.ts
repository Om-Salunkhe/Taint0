"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

const noopStorage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

interface UpiState {
  /** The seller's own UPI ID, remembered on this device only. */
  upiId: string;
  setUpiId: (upiId: string) => void;
}

/**
 * The seller's UPI ID, kept in localStorage so the order form can prefill it.
 * It is the user's own ID on their own browser; it never leaves this device
 * except as part of the order they submit.
 *
 * `skipHydration` avoids a server/client mismatch: call
 * `useUpiStore.persist.rehydrate()` once on the client.
 */
export const useUpiStore = create<UpiState>()(
  persist(
    (set) => ({
      upiId: "",
      setUpiId: (upiId) => set({ upiId: upiId.trim() }),
    }),
    {
      name: "taintzero.upi",
      // No localStorage during server prerender; the store only rehydrates in the browser.
      storage: createJSONStorage(() =>
        typeof window === "undefined" ? noopStorage : window.localStorage,
      ),
      skipHydration: true,
    },
  ),
);
