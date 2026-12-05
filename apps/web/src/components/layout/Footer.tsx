"use client";

import React, { useRef } from "react";
import { motion, useScroll, useTransform, useSpring } from "framer-motion";
import { Link } from "@taintzero/ui";
import { BrandLogo } from "@/components/shared/BrandLogo";

interface FooterLinkItem {
  label: string;
  href: string;
  external?: boolean;
}

interface FooterColumn {
  title: string;
  links: FooterLinkItem[];
}

const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: "PROTOCOL",
    links: [
      { label: "Agent Arena", href: "/agents" },
      { label: "Agent Architecture", href: "/agents/info" },
      { label: "Trades & Claims", href: "/trades" },
      { label: "Make a trade", href: "/new" },
    ],
  },
  {
    title: "DEVELOPERS",
    links: [
      {
        label: "GitHub Repository",
        href: "https://github.com/Om-Salunkhe/Taint0",
        external: true,
      },
      {
        label: "HashScan Testnet Explorer",
        href: "https://hashscan.io/testnet",
        external: true,
      },
    ],
  },
];

export function Footer() {
  const containerRef = useRef<HTMLElement | null>(null);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start end", "end end"],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 80,
    damping: 24,
    restDelta: 0.001,
  });

  const letterSpacing = useTransform(
    smoothProgress,
    [0, 1],
    ["-0.06em", "0.20em"],
  );
  const scale = useTransform(smoothProgress, [0, 1], [0.88, 1.12]);

  return (
    <>
      <footer
        ref={containerRef}
        className="border-tint/[0.08] bg-canvas text-foreground relative w-full overflow-hidden border-t"
      >
        <div className="relative z-10 mx-auto max-w-7xl px-6 pt-16 sm:px-8 sm:pt-20 lg:px-10 lg:pt-24">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div className="max-w-xl">
              <h2 className="text-foreground lg:text-display-sm text-3xl leading-[1.12] font-light tracking-[-0.03em] sm:text-4xl">
                Sell crypto without <br />
                fearing for your bank account.
              </h2>
              <p className="text-muted mt-4 max-w-md text-sm leading-relaxed font-light">
                Actuarial freeze cover and lien recovery for Indian P2P
                settlement. Governed by multi-actor guardrails across Treasury,
                Actuary, and Recovery.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/agents/info"
                animated={false}
                className="bg-brand text-on-brand hover:bg-brand-hover inline-flex h-10 items-center justify-center rounded-lg px-6 text-sm font-semibold shadow-sm transition-all duration-200"
              >
                Agent Architecture
              </Link>
            </div>
          </div>

          <div className="bg-tint/[0.08] my-12 h-px w-full sm:my-16" />

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            {FOOTER_COLUMNS.map((column) => (
              <div key={column.title} className="flex flex-col space-y-3.5">
                <h3 className="text-muted text-xs font-semibold tracking-wider uppercase">
                  {column.title}
                </h3>
                <ul className="space-y-2.5">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <Link
                        href={link.href}
                        newPage={link.external}
                        className="text-xs-plus text-muted hover:text-foreground font-light"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="bg-tint/[0.08] mt-14 h-px w-full sm:mt-18" />

          <div className="flex items-center gap-3 pt-8 pb-4">
            <BrandLogo className="h-5 w-auto object-contain opacity-80" />
            <span className="text-xs-plus text-muted font-light">
              One governed underwriting firm for Indian P2P settlement
            </span>
          </div>
        </div>

        <div className="relative mt-8 w-full overflow-hidden select-none sm:mt-12 lg:mt-16">
          <div className="pointer-events-none flex w-full justify-center">
            <motion.div
              style={{
                letterSpacing,
                scale,
              }}
              className="w-full text-center font-semibold tracking-tight whitespace-nowrap uppercase will-change-transform"
            >
              <span className="from-foreground/[0.14] via-foreground/[0.04] text-watermark inline-block bg-gradient-to-b to-transparent bg-clip-text leading-[0.78] text-transparent">
                TAINT ZERO
              </span>
            </motion.div>
          </div>
          <div className="from-canvas via-canvas/80 pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t to-transparent" />
        </div>
      </footer>
    </>
  );
}
