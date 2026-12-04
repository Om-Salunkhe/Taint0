"use client";

import * as React from "react";
import { Toaster as SonnerToaster, toast } from "sonner";

export type ToasterProps = React.ComponentProps<typeof SonnerToaster>;

export function Toaster({ theme = "dark", ...props }: ToasterProps) {
  return (
    <SonnerToaster
      theme={theme}
      duration={3500}
      className="toaster group"
      position="bottom-right"
      mobileOffset={{ bottom: 76, left: 16, right: 16 }}
      toastOptions={{
        duration: 3500,
        classNames: {
          toast:
            "group toast font-sans text-xs border border-tint/[0.08] bg-surface/95 text-foreground-secondary shadow-2xl backdrop-blur-xl rounded-xl p-4 gap-3",
          description: "text-muted font-sans text-xs font-normal mt-1",
          actionButton:
            "bg-brand text-on-brand text-xs font-sans px-3 py-1.5 rounded-lg hover:bg-brand-hover font-medium",
          cancelButton:
            "bg-tint/[0.05] text-foreground-muted text-xs font-sans px-3 py-1.5 rounded-lg hover:bg-tint/[0.1]",
          success: "border-success/30 text-success-light",
          error: "border-danger/30 text-danger-light",
          warning: "border-warning/30 text-warning-light",
          info: "border-brand/30 text-brand-muted",
        },
      }}
      {...props}
    />
  );
}

export { toast };
