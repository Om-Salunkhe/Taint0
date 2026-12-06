import * as React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "../primitives/button";
import { cn } from "../utils";

export interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = "Couldn't load this",
  message = "Try again in a moment.",
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-danger/20 bg-danger/[0.03] px-6 py-10 text-center",
        className,
      )}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-danger/30 bg-danger/10 text-danger-light">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-foreground">
        {title}
      </h3>
      <p className="mt-1.5 max-w-sm text-xs text-muted leading-relaxed">
        {message}
      </p>
      {onRetry && (
        <Button
          variant="outline"
          onClick={onRetry}
          className="mt-4 gap-2 text-xs border-danger/30 hover:bg-danger/10"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Try again</span>
        </Button>
      )}
    </div>
  );
}
