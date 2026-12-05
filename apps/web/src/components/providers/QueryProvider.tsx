"use client";

import React, { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { isFinalError } from "@/lib/queries/http";

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 1000 * 20,
            refetchOnWindowFocus: false,
            // Polled views pause in hidden tabs (TanStack's default; stated so nobody turns it on by accident).
            refetchIntervalInBackground: false,
            // Retry a flaky network twice, never an answer that won't change (404, 400, 401).
            retry: (count, err) => !isFinalError(err) && count < 2,
          },
          mutations: {
            // A trade step or listing must not be sent twice by accident.
            retry: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
