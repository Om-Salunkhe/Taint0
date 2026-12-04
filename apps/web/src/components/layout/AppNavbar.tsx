"use client";

import React, { useState } from "react";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Plus, Shield, ArrowRight } from "lucide-react";
import { Link } from "@taintzero/ui";
import { BrandLogo } from "@/components/shared/BrandLogo";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { AccountDrawer } from "@/components/shared/AccountDrawer";
import { headerVariants } from "@/lib/motion";
import { useAccountState } from "@/lib/queries/account";
import { useHeaderScroll } from "./useHeaderScroll";
import {
  isMarketingRoute,
  MARKETING_NAV_LINKS,
  APP_NAV_LINKS,
  type HeaderNavLink,
} from "./headerConfig";

const FOCUS_RING =
  "focus-visible:ring-brand/50 focus-visible:ring-2 focus-visible:outline-none";

const SMOOTH_EASE = [0.16, 1, 0.3, 1] as const;

function isNavLinkActive(
  pathname: string,
  href: string,
  links: HeaderNavLink[],
): boolean {
  if (pathname === href) return true;
  if (!pathname.startsWith(`${href}/`)) return false;
  return !links.some(
    (other) =>
      other.href !== href &&
      other.href.length > href.length &&
      (pathname === other.href || pathname.startsWith(`${other.href}/`)),
  );
}

export function AppNavbar() {
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();
  const [accountDrawerOpen, setAccountDrawerOpen] = useState(false);

  const { scrolled, hidden } = useHeaderScroll(false);

  const { data: accountData } = useAccountState();

  const isMarketing = isMarketingRoute(pathname);
  const navLinks = isMarketing ? MARKETING_NAV_LINKS : APP_NAV_LINKS;

  const activeAccount = accountData?.activeAccount;
  const roleLabel = activeAccount?.role === "buyer" ? "Buyer" : "Seller";

  return (
    <>
      <motion.header
        variants={headerVariants}
        initial="visible"
        animate={hidden ? "hidden" : "visible"}
        className={`sticky top-0 z-40 w-full border-b transition-[background-color,border-color,box-shadow] duration-500 ${
          scrolled
            ? "border-tint/[0.08] bg-canvas/90 shadow-sm backdrop-blur-xl"
            : isMarketing
              ? "border-tint/[0.05] bg-canvas/40 backdrop-blur-sm"
              : "border-tint/[0.06] bg-canvas/75 backdrop-blur-sm"
        }`}
      >
        <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-6">
            <Link
              href="/"
              animated={false}
              aria-label="Home"
              className={`flex shrink-0 items-center gap-2 rounded-lg ${FOCUS_RING}`}
            >
              <BrandLogo className="h-6 w-auto object-contain sm:h-7" />
              <span className="text-foreground text-xs font-semibold tracking-tight whitespace-nowrap sm:text-sm">
                Taint Zero
              </span>
            </Link>

            {!isMarketing && (
              <motion.nav
                layoutId="app-primary-nav"
                layout
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.5, ease: SMOOTH_EASE }
                }
                aria-label="Primary"
                className="hidden items-center md:flex"
              >
                <div className="border-tint/[0.06] bg-tint/[0.03] flex items-center gap-0.5 rounded-xl border p-1">
                  {navLinks.map((link) => {
                    const isActive = isNavLinkActive(
                      pathname,
                      link.href,
                      navLinks,
                    );
                    return (
                      <Link
                        key={link.href}
                        href={link.href}
                        animated={false}
                        aria-current={isActive ? "page" : undefined}
                        className={`relative rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${FOCUS_RING} ${
                          isActive
                            ? "text-foreground"
                            : "text-muted hover:text-foreground"
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="app-nav-pill"
                            transition={
                              reduceMotion
                                ? { duration: 0 }
                                : {
                                    type: "spring",
                                    stiffness: 280,
                                    damping: 28,
                                  }
                            }
                            className="bg-tint/[0.08] ring-tint/[0.06] absolute inset-0 rounded-lg shadow-sm ring-1"
                          />
                        )}
                        <span className="relative z-10">{link.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </motion.nav>
            )}
          </div>

          {isMarketing && (
            <motion.nav
              layoutId="app-primary-nav"
              layout
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.5, ease: SMOOTH_EASE }
              }
              aria-label="Primary"
              className="pointer-events-none absolute left-1/2 hidden -translate-x-1/2 items-center md:flex"
            >
              <div className="pointer-events-auto flex items-center gap-0.5 text-sm font-normal lg:gap-1">
                {navLinks.map((link) => {
                  const isActive = isNavLinkActive(
                    pathname,
                    link.href,
                    navLinks,
                  );
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      animated={false}
                      aria-current={isActive ? "page" : undefined}
                      className={`group relative rounded-lg px-2.5 py-2 whitespace-nowrap transition-colors duration-300 lg:px-3.5 ${FOCUS_RING} ${
                        isActive
                          ? "text-foreground"
                          : "text-muted hover:text-foreground"
                      }`}
                    >
                      <span className="relative z-10">{link.label}</span>
                      {isActive && (
                        <motion.span
                          layoutId="navbar-underline"
                          transition={
                            reduceMotion
                              ? { duration: 0 }
                              : { type: "spring", stiffness: 280, damping: 28 }
                          }
                          className="bg-brand absolute right-2.5 bottom-0.5 left-2.5 h-px rounded-full lg:right-3.5 lg:left-3.5"
                        />
                      )}
                    </Link>
                  );
                })}
              </div>
            </motion.nav>
          )}

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <AnimatePresence>
              {!isMarketing && (
                <motion.div
                  key="app-accessories"
                  initial={{ opacity: 0, scale: 0.9, x: 8 }}
                  animate={{ opacity: 1, scale: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.9, x: 8 }}
                  transition={{
                    duration: 0.42,
                    ease: SMOOTH_EASE,
                  }}
                  className="flex items-center gap-1.5 sm:gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setAccountDrawerOpen(true)}
                    className={`border-tint/[0.08] bg-tint/[0.03] text-foreground-muted hover:border-tint/[0.16] hover:text-foreground flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors sm:px-3 ${FOCUS_RING}`}
                    aria-label={`Active account: ${activeAccount?.label ?? roleLabel}`}
                  >
                    <Shield
                      className={`h-3.5 w-3.5 shrink-0 ${
                        activeAccount?.role === "buyer"
                          ? "text-success-light"
                          : "text-brand-muted"
                      }`}
                    />
                    <span className="text-foreground font-mono text-[11px] font-semibold">
                      {roleLabel}
                    </span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <ThemeToggle />

            <div
              className={`bg-tint/[0.08] mx-0.5 h-5 w-px ${
                isMarketing ? "hidden sm:block" : "hidden md:block"
              }`}
            />

            <Link
              href="/new"
              animated={false}
              className={`bg-brand text-on-brand hover:bg-brand-hover h-9 items-center justify-center rounded-lg px-3 text-xs font-semibold shadow-sm transition-all duration-300 sm:px-4 ${
                isMarketing ? "inline-flex" : "hidden md:inline-flex"
              } ${FOCUS_RING}`}
            >
              <AnimatePresence mode="wait" initial={false}>
                {isMarketing ? (
                  <motion.span
                    key="cta-marketing"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.35, ease: SMOOTH_EASE }}
                    className="flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>New Trade</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="cta-app"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.35, ease: SMOOTH_EASE }}
                    className="flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Trade</span>
                  </motion.span>
                )}
              </AnimatePresence>
            </Link>
          </div>
        </div>
      </motion.header>

      <AccountDrawer
        isOpen={accountDrawerOpen}
        onClose={() => setAccountDrawerOpen(false)}
        accountData={accountData}
      />
    </>
  );
}
