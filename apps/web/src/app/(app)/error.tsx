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
        title="Application View Error"
        message={
          error.message ||
          "An unexpected error occurred while rendering this view."
        }
        onRetry={reset}
        className="max-w-md"
      />
    </div>
  );
}
