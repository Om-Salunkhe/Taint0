"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
} from "framer-motion";
import { Bot, BarChart3, Landmark, Plus, type LucideIcon } from "lucide-react";
import { Link } from "@taintzero/ui";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Firm", href: "/agents", icon: Bot },
  { label: "New Trade", href: "/new", icon: Plus },
  { label: "My Trades", href: "/trades", icon: BarChart3 },
  { label: "Pool", href: "/pool", icon: Landmark },
];

export interface MobileBottomNavProps {
  variant?: "app" | "marketing";
}

const FOCUS_RING =
  "focus-visible:ring-brand/50 focus-visible:ring-2 focus-visible:outline-none";

const HIDDEN_PATHS = ["/", "/agents/info"];

const SCROLL_THRESHOLD = 2;
const TOP_OFFSET = 8;

export function MobileBottomNav({ variant = "app" }: MobileBottomNavProps) {
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();
  const { scrollY } = useScroll();

  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);

  useMotionValueEvent(scrollY, "change", (y) => {
    const maxScroll =
      document.documentElement.scrollHeight - window.innerHeight;
    if (y < 0 || y > maxScroll) return;

    if (y <= TOP_OFFSET) {
      setHidden(false);
      lastY.current = y;
      return;
    }

    const delta = y - lastY.current;
    if (Math.abs(delta) < SCROLL_THRESHOLD) return;

    setHidden(delta > 0);
    lastY.current = y;
  });

  useEffect(() => {
    setHidden(false);
    lastY.current = window.scrollY;
  }, [pathname]);

  if (HIDDEN_PATHS.includes(pathname)) return null;

  return (
    <nav
      aria-label="Mobile Navigation"
      onFocusCapture={() => setHidden(false)}
      className={[
        "pointer-events-none fixed inset-x-0 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 md:hidden",
        "transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
        hidden
          ? "translate-y-[calc(100%_+_2rem_+_env(safe-area-inset-bottom))]"
          : "translate-y-0",
      ].join(" ")}
    >
      <div
        className={[
          "pointer-events-auto relative grid w-full max-w-sm grid-cols-4 items-center gap-1",
          "rounded-[26px] p-1.5",
          "border-tint/[0.08] bg-surface/80 border backdrop-blur-2xl backdrop-saturate-150",
          "shadow-[0_12px_32px_-12px_rgb(0_0_0/0.22),0_2px_8px_-2px_rgb(0_0_0/0.06),inset_0_1px_0_rgb(255_255_255/0.45)]",
        ].join(" ")}
      >
        {NAV_ITEMS.map((item) => {
          const isActive = pathname.startsWith(item.href);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              animated={false}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex min-h-[54px] flex-col items-center justify-center rounded-[20px] px-2 py-1.5 transition-colors duration-200 ${FOCUS_RING} ${
                isActive
                  ? "text-foreground"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId={`mobile-nav-pill-${variant}`}
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 380, damping: 32 }
                  }
                  className="bg-tint/[0.07] ring-tint/[0.06] absolute inset-0 rounded-[20px] shadow-[inset_0_1px_0_rgb(255_255_255/0.35)] ring-1"
                />
              )}

              <motion.div
                whileTap={reduceMotion ? undefined : { scale: 0.94 }}
                className="relative z-10 flex flex-col items-center justify-center gap-1"
              >
                <Icon
                  aria-hidden="true"
                  className={`h-[22px] w-[22px] transition-colors duration-200 ${
                    isActive ? "text-brand-muted stroke-[2.1]" : "stroke-[1.75]"
                  }`}
                />
                <span
                  className={`truncate text-[11px] leading-none tracking-tight transition-colors duration-200 ${
                    isActive ? "font-semibold" : "font-medium"
                  }`}
                >
                  {item.label}
                </span>
              </motion.div>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
