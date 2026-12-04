"use client";

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
} from "react";
import { Loader2, CheckCircle2, XCircle, ExternalLink, X } from "lucide-react";

export type TxStep = "sign" | "submitting" | "confirmed" | "failed";

export interface TxInfo {
  id: string;
  title: string;
  step: TxStep;
  txHash?: string;
  error?: string;
}

interface TxTrackerContextType {
  currentTx: TxInfo | null;
  startTx: (id: string, title: string) => void;
  updateStep: (step: TxStep, txHash?: string, error?: string) => void;
  clearTx: () => void;
}

const noop = () => undefined;

const TxTrackerContext = createContext<TxTrackerContextType>({
  currentTx: null,
  startTx: noop,
  updateStep: noop,
  clearTx: noop,
});

export function TxTrackerProvider({ children }: { children: React.ReactNode }) {
  const [currentTx, setCurrentTx] = useState<TxInfo | null>(null);

  const startTx = useCallback((id: string, title: string) => {
    setCurrentTx({ id, title, step: "sign" });
  }, []);

  const updateStep = useCallback(
    (step: TxStep, txHash?: string, error?: string) => {
      setCurrentTx((prev) => (prev ? { ...prev, step, txHash, error } : null));
    },
    [],
  );

  const clearTx = useCallback(() => {
    setCurrentTx(null);
  }, []);

  return (
    <TxTrackerContext.Provider
      value={{ currentTx, startTx, updateStep, clearTx }}
    >
      {children}
      <TxTrackerWidget />
    </TxTrackerContext.Provider>
  );
}

export function useTxTracker() {
  return useContext(TxTrackerContext);
}

function TxTrackerWidget() {
  const { currentTx, clearTx } = useTxTracker();

  const step = currentTx?.step;

  useEffect(() => {
    if (step === "confirmed" || step === "failed") {
      const timer = setTimeout(() => {
        clearTx();
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [step, clearTx]);

  if (!currentTx) return null;

  const { title, txHash, error } = currentTx;

  return (
    <div className="border-tint/[0.1] bg-surface/95 fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 z-50 flex flex-col rounded-xl border p-4 shadow-2xl backdrop-blur-xl sm:right-6 sm:left-auto sm:w-80 md:bottom-6">
      <div className="flex items-start justify-between">
        <span className="text-foreground font-sans text-xs font-semibold">
          {title}
        </span>
        {(step === "confirmed" || step === "failed") && (
          <button
            type="button"
            onClick={clearTx}
            className="text-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2">
        {step === "sign" && (
          <>
            <Loader2 className="text-warning-light h-4 w-4 animate-spin" />
            <span className="text-warning-tint font-sans text-xs">
              Awaiting wallet signature...
            </span>
          </>
        )}
        {step === "submitting" && (
          <>
            <Loader2 className="text-brand-muted h-4 w-4 animate-spin" />
            <span className="text-brand-soft font-sans text-xs">
              Submitting to Hedera...
            </span>
          </>
        )}
        {step === "confirmed" && (
          <>
            <CheckCircle2 className="text-success-light h-4 w-4" />
            <span className="text-success-tint font-sans text-xs font-medium">
              Confirmed on Consensus
            </span>
          </>
        )}
        {step === "failed" && (
          <>
            <XCircle className="text-danger-light h-4 w-4" />
            <span className="text-danger-tint font-sans text-xs font-medium">
              {error ?? "Transaction failed"}
            </span>
          </>
        )}
      </div>

      {txHash && (
        <a
          href={`https://hashscan.io/testnet/tx/${txHash}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-2xs text-brand-muted hover:text-brand-soft mt-2.5 inline-flex items-center gap-1 font-sans"
        >
          <span>View on HashScan</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}
