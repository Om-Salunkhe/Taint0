import * as React from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs: (string | undefined | null | boolean)[]) {
  return twMerge(clsx(inputs));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(
          "inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:pointer-events-none disabled:opacity-50",
          variant === "primary" &&
            "bg-brand text-on-brand hover:bg-brand-hover font-semibold shadow-sm",
          variant === "secondary" &&
            "bg-surface-elevated text-foreground-secondary hover:bg-tint/[0.08] border border-line-strong",
          variant === "outline" &&
            "border border-line-strong bg-transparent text-foreground-secondary hover:bg-tint/[0.05]",
          variant === "ghost" &&
            "bg-transparent text-foreground-muted hover:bg-tint/[0.05] hover:text-foreground",
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
