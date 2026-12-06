"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CloudOff, RotateCcw, WifiOff } from "lucide-react";

function RetryButton({ onRetry, busy }: { onRetry: () => void; busy?: boolean }) {
  return (
    <button
      type="button"
      onClick={onRetry}
      disabled={busy}
      className="hover:bg-tint/[0.06] inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium underline-offset-2 transition-colors hover:underline disabled:opacity-50"
    >
      <RotateCcw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
      <span>{busy ? "Checking…" : "Try again"}</span>
    </button>
  );
}

/**
 * A refresh failed but older data is still on screen. Says so, says how old the data is, and offers a retry, instead
 * of replacing the page with an error.
 */
export function RefreshError({
  error,
  updatedAt,
  onRetry,
  busy,
  what = "data",
}: {
  error: Error | null;
  /** When the data on screen was fetched (TanStack Query's `dataUpdatedAt`). */
  updatedAt?: number;
  onRetry: () => void;
  busy?: boolean;
  what?: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {error && (
        <motion.div
          role="status"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25 }}
          className="overflow-hidden"
        >
          <div className="border-warning/30 bg-warning/10 text-warning-light flex items-start justify-between gap-3 rounded-xl border px-3 py-2.5 text-xs leading-relaxed">
            <span className="flex items-start gap-2">
              <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Couldn&apos;t refresh the {what}. {error.message}
                {updatedAt ? ` Showing what was loaded at ${new Date(updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : ""}
              </span>
            </span>
            <RetryButton onRetry={onRetry} busy={busy} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** A failed panel or value, in place: the message and a retry. */
export function InlineError({
  message,
  onRetry,
  busy,
  className = "",
}: {
  message: string;
  onRetry?: () => void;
  busy?: boolean;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`border-danger/25 bg-danger/[0.05] text-danger-light flex items-start justify-between gap-3 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${className}`}
    >
      <span className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>{message}</span>
      </span>
      {onRetry && <RetryButton onRetry={onRetry} busy={busy} />}
    </div>
  );
}

/**
 * A service the page depends on is down. Sits at the top of the page: the page stays on screen as it was, and only
 * what needs that service (submitting, acting) is disabled until it's back.
 */
export function OfflineBanner({
  title,
  message,
  onRetry,
  busy,
}: {
  title: string;
  message: React.ReactNode;
  onRetry?: () => void;
  busy?: boolean;
}) {
  return (
    <AnimatePresence initial={false}>
      <motion.div
        role="status"
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: "auto" }}
        exit={{ opacity: 0, height: 0 }}
        transition={{ duration: 0.25 }}
        className="overflow-hidden"
      >
        <div className="border-warning/30 bg-warning/10 flex items-start justify-between gap-3 rounded-xl border px-3 py-2.5 sm:px-4 sm:py-3">
          <span className="flex items-start gap-2.5">
            <CloudOff className="text-warning-light mt-0.5 h-4 w-4 shrink-0" />
            <span className="space-y-0.5">
              <span className="text-foreground block text-xs font-semibold sm:text-sm">{title}</span>
              <span className="text-foreground-secondary block text-xs leading-relaxed">{message}</span>
            </span>
          </span>
          {onRetry && (
            <span className="text-warning-light">
              <RetryButton onRetry={onRetry} busy={busy} />
            </span>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
