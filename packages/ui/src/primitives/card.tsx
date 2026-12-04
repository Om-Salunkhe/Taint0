import * as React from "react";
import { cn } from "../utils";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "subtle" | "interactive" | "glass";
  glow?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  (
    { className, variant = "default", glow = false, children, ...props },
    ref,
  ) => {
    return (
      <div
        ref={ref}
        className={cn(
          "relative rounded-xl border text-foreground-secondary transition-all duration-200",
          variant === "default" &&
            "border-tint/[0.08] bg-surface/90 backdrop-blur-md",
          variant === "subtle" && "border-tint/[0.04] bg-tint/[0.015]",
          variant === "glass" &&
            "border-tint/[0.08] bg-surface-elevated/70 backdrop-blur-xl shadow-2xl",
          variant === "interactive" &&
            "border-tint/[0.07] bg-surface/80 hover:border-tint/[0.16] hover:bg-surface-elevated cursor-pointer",
          glow && "shadow-glow",
          className,
        )}
        {...props}
      >
        {children}
      </div>
    );
  },
);
Card.displayName = "Card";

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex flex-col space-y-1.5 p-5 pb-3 sm:p-6 sm:pb-4",
        className,
      )}
      {...props}
    />
  );
}

export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        "font-mono text-sm sm:text-base font-medium tracking-tight text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn(
        "text-xs sm:text-sm font-light text-muted leading-relaxed",
        className,
      )}
      {...props}
    />
  );
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("p-5 pt-0 sm:p-6 sm:pt-0", className)} {...props} />
  );
}

export function CardFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex items-center border-t border-tint/[0.06] p-4 sm:px-6 sm:py-4",
        className,
      )}
      {...props}
    />
  );
}
