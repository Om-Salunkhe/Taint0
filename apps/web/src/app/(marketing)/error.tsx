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
        title="This page didn't load"
        message="Something broke while loading this page. Try again in a moment."
        onRetry={reset}
        className="max-w-md"
      />
    </div>
  );
}
