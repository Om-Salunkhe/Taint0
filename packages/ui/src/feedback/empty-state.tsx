import * as React from "react";
import { Inbox } from "lucide-react";
import { cn } from "../utils";

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-tint/[0.08] bg-tint/[0.01] px-6 py-12 text-center",
        className,
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-tint/[0.08] bg-tint/[0.03] text-muted">
        {icon ?? <Inbox className="h-6 w-6" />}
      </div>
      <h3 className="mt-4 font-mono text-sm font-medium tracking-tight text-foreground">
        {title}
      </h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-xs font-light text-muted leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
