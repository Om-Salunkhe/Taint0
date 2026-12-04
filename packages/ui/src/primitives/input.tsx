import * as React from "react";
import { cn } from "../utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
  prefixElement?: React.ReactNode;
  suffixElement?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    { className, error, prefixElement, suffixElement, disabled, ...props },
    ref,
  ) => {
    return (
      <div className="relative flex w-full items-center">
        {prefixElement && (
          <div className="pointer-events-none absolute left-3 flex items-center text-muted">
            {prefixElement}
          </div>
        )}
        <input
          ref={ref}
          disabled={disabled}
          className={cn(
            "flex h-10 w-full rounded-lg border bg-surface-inset px-3.5 py-2 font-mono text-xs sm:text-sm text-foreground-secondary placeholder:text-subtle",
            "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1",
            error
              ? "border-danger/80 focus-visible:ring-danger/60"
              : "border-tint/[0.08] hover:border-tint/[0.14] focus-visible:border-brand focus-visible:ring-brand",
            disabled && "cursor-not-allowed opacity-50 bg-tint/[0.02]",
            prefixElement && "pl-9",
            suffixElement && "pr-9",
            className,
          )}
          {...props}
        />
        {suffixElement && (
          <div className="absolute right-3 flex items-center text-muted">
            {suffixElement}
          </div>
        )}
      </div>
    );
  },
);
Input.displayName = "Input";
