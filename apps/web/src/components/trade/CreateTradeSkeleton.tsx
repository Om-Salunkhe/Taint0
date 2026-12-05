import React from "react";
import { Skeleton } from "@taintzero/ui";

/** Shape of the new-order page while the trade settings load. */
export function CreateTradeSkeleton() {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-9 w-48 rounded-xl sm:h-10 sm:w-60" />
          <Skeleton className="h-4 w-72 rounded sm:w-96" />
        </div>
        <Skeleton className="h-9 w-36 rounded-xl" />
      </div>

      <Skeleton className="h-10 w-full rounded-xl lg:hidden" />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="space-y-4 lg:col-span-7">
          <div className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-4 sm:space-y-6 sm:p-6">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-16 rounded" />
              <Skeleton className="h-4 w-44 rounded" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-3 w-16 rounded" />
              <Skeleton className="h-11 w-full rounded-xl sm:h-12" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-3 w-20 rounded" />
              <Skeleton className="h-14 w-full rounded-xl sm:h-16" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-3 w-20 rounded" />
              <Skeleton className="h-11 w-full rounded-xl" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-3 w-24 rounded" />
              <Skeleton className="h-10 w-full rounded-xl" />
            </div>
          </div>

          <div className="border-tint/[0.08] bg-surface space-y-3 rounded-2xl border p-4 sm:p-6">
            <Skeleton className="h-4 w-28 rounded" />
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex justify-between">
                <Skeleton className="h-4 w-28 rounded" />
                <Skeleton className="h-4 w-24 rounded" />
              </div>
            ))}
            <Skeleton className="h-11 w-full rounded-xl sm:h-12" />
          </div>
        </div>

        <div className="hidden lg:col-span-5 lg:block">
          <div className="border-tint/[0.08] bg-canvas overflow-hidden rounded-3xl border shadow-xl shadow-black/20">
            <Skeleton className="h-28 w-full rounded-none" />
            <div className="-mt-8 px-5">
              <Skeleton className="h-32 w-full rounded-2xl" />
            </div>
            <div className="space-y-4 p-6">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-8 w-8 rounded-lg" />
                    <Skeleton className="h-4 w-24 rounded" />
                  </div>
                  <Skeleton className="h-4 w-20 rounded" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
