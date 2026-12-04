"use client";

import React, { useEffect } from "react";
import { ErrorState } from "@taintzero/ui";

export default function MarketingError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex w-full flex-1 items-center justify-center py-24">
      <ErrorState
        title="Page Unavailable"
        message={error.message || "Failed to load protocol landing page."}
        onRetry={reset}
        className="max-w-md"
      />
    </div>
  );
}
