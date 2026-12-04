"use client";

import * as React from "react";
import NextLink from "next/link";
import { ArrowUpRight } from "lucide-react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs: (string | undefined | null | boolean)[]) {
  return twMerge(clsx(inputs));
}

export interface LinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  newPage?: boolean;
  newpage?: boolean;
  animated?: boolean;
  children: React.ReactNode;
}

export const Link = React.forwardRef<HTMLAnchorElement, LinkProps>(
  (
    {
      href,
      newPage,
      newpage,
      animated = true,
      className,
      children,
      target,
      rel,
      ...props
    },
    ref,
  ) => {
    const isNewPage =
      newPage ??
      newpage ??
      (typeof href === "string" &&
        (href.startsWith("http://") || href.startsWith("https://")));

    if (isNewPage) {
      return (
        <NextLink
          ref={ref}
          href={href}
          target={target ?? "_blank"}
          rel={rel ?? "noopener noreferrer"}
          className={cn(
            "group inline-flex items-center transition-colors duration-200",
            className,
          )}
          {...props}
        >
          <span>{children}</span>
          <ArrowUpRight className="ml-1 h-3.5 w-3.5 shrink-0 opacity-60 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100" />
        </NextLink>
      );
    }

    return (
      <NextLink
        ref={ref}
        href={href}
        target={target}
        rel={rel}
        className={cn(
          "group relative inline-flex items-center transition-colors duration-200",
          animated &&
            "after:absolute after:bottom-0 after:left-0 after:h-[1px] after:w-full after:origin-bottom-right after:scale-x-0 after:bg-current after:transition-transform after:duration-300 after:ease-out hover:after:origin-bottom-left hover:after:scale-x-100",
          className,
        )}
        {...props}
      >
        {children}
      </NextLink>
    );
  },
);

Link.displayName = "Link";
