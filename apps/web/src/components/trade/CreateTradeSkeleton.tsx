import React from "react";
import { Skeleton } from "@taintzero/ui";

export function CreateTradeSkeleton() {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Skeleton className="h-9 w-44 rounded-xl sm:h-10 sm:w-56" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-32 flex-1 rounded-xl sm:w-36 sm:flex-initial" />
          <Skeleton className="h-9 w-28 flex-1 rounded-xl sm:w-32 sm:flex-initial" />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="space-y-4 lg:col-span-7">
          <div className="border-tint/[0.08] bg-surface space-y-4 rounded-2xl border p-4 sm:p-6">
            <Skeleton className="h-10 w-full rounded-xl sm:h-12" />
            <Skeleton className="h-16 w-full rounded-xl sm:h-20" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Skeleton className="h-11 rounded-xl sm:h-12" />
              <Skeleton className="h-11 rounded-xl sm:h-12" />
            </div>
            <Skeleton className="h-11 w-full rounded-xl sm:h-12" />
          </div>

          <div className="border-tint/[0.08] bg-surface space-y-3 rounded-2xl border p-4 sm:p-6">
            <Skeleton className="h-4 w-28 rounded" />
            <Skeleton className="h-5 w-full rounded" />
            <Skeleton className="h-5 w-full rounded" />
            <Skeleton className="h-11 w-full rounded-xl sm:h-12" />
          </div>
        </div>

        <div className="hidden lg:col-span-5 lg:block">
          <div className="border-tint/[0.08] bg-canvas overflow-hidden rounded-3xl border shadow-2xl">
            <Skeleton className="h-28 w-full rounded-none" />
            <div className="space-y-4 p-6">
              <Skeleton className="h-32 w-full rounded-2xl" />
              <Skeleton className="h-36 w-full rounded-2xl" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
