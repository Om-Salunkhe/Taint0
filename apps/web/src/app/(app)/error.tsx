"use client";

import React, { useEffect } from "react";
import { ErrorState } from "@taintzero/ui";

export default function AppError({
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
    <div className="flex w-full flex-1 items-center justify-center py-16">
      <ErrorState
        title="This page didn't load"
        message="Something on this page broke while loading. Try again, or go back and reopen it."
        onRetry={reset}
        className="max-w-md"
      />
    </div>
  );
}
