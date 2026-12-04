import * as React from "react";
import { cn } from "../utils";

export type TagVariant =
  | "default"
  | "neutral"
  | "success"
  | "warning"
  | "danger"
  | "brand"
  | "outline";

export type TagSize = "sm" | "md";

export interface TagProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: TagVariant;
  size?: TagSize;
  dot?: boolean;
}

export const Tag = React.forwardRef<HTMLSpanElement, TagProps>(
  (
    {
      className,
      variant = "default",
      size = "sm",
      dot = false,
      children,
      ...props
    },
    ref,
  ) => {
    return (
      <span
        ref={ref}
        className={cn(
          "inline-flex items-center font-mono font-medium tracking-tight rounded border transition-colors select-none",
          size === "sm" && "px-2 py-0.5 text-2xs",
          size === "md" && "px-2.5 py-1 text-xs",
          variant === "default" &&
            "border-tint/[0.08] bg-tint/[0.04] text-foreground-muted",
          variant === "neutral" &&
            "border-line-strong bg-surface-elevated/60 text-muted",
          variant === "success" &&
            "border-success/30 bg-success/10 text-success-light",
          variant === "warning" &&
            "border-warning/30 bg-warning/10 text-warning-light",
          variant === "danger" &&
            "border-danger/30 bg-danger/10 text-danger-light",
          variant === "brand" &&
            "border-brand/30 bg-brand/10 text-brand-muted",
          variant === "outline" &&
            "border-tint/[0.12] bg-transparent text-foreground-muted",
          className,
        )}
        {...props}
      >
        {dot && (
          <span
            className={cn(
              "mr-1.5 h-1.5 w-1.5 rounded-full shrink-0",
              variant === "success" && "bg-success-light animate-pulse",
              variant === "warning" && "bg-warning-light",
              variant === "danger" && "bg-danger-light animate-pulse",
              variant === "brand" && "bg-brand-muted",
              variant === "neutral" && "bg-subtle",
              variant === "default" && "bg-subtle",
              variant === "outline" && "bg-subtle",
            )}
          />
        )}
        {children}
      </span>
    );
  },
);
Tag.displayName = "Tag";
