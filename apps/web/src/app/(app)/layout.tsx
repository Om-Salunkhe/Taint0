import React from "react";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-canvas text-foreground-secondary flex min-h-screen w-full min-w-0 flex-col">
      <main className="mx-auto flex w-full max-w-7xl min-w-0 flex-1 flex-col px-3.5 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 md:pt-8 md:pb-20 lg:px-8">
        {children}
      </main>
      <MobileBottomNav variant="app" />
    </div>
  );
}
