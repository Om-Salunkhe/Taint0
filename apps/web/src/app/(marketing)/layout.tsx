import React from "react";
import { Footer } from "@/components/layout/Footer";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="bg-canvas text-foreground-secondary flex min-h-screen w-full min-w-0 flex-col">
      <main className="mx-auto flex w-full max-w-7xl min-w-0 flex-1 flex-col px-4 pt-6 sm:px-6 md:pt-8 lg:px-8">
        {children}
      </main>
      <Footer />
      <MobileBottomNav variant="marketing" />
    </div>
  );
}
