"use client";

import React from "react";
import { motion, MotionConfig } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Link } from "@taintzero/ui";
import { EASINGS } from "@/lib/motion";

export function CtaSection() {
  return (
    <MotionConfig reducedMotion="user">
      <section className="relative z-10 w-full pb-28 sm:pb-36">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.6, ease: EASINGS.circOut }}
          className="border-tint/[0.08] bg-surface relative overflow-hidden rounded-3xl border px-6 py-14 text-center sm:px-12 sm:py-20"
        >
          <div
            aria-hidden
            className="bg-brand pointer-events-none absolute -top-40 left-1/2 h-80 w-[36rem] -translate-x-1/2 rounded-full opacity-[0.12] blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:radial-gradient(var(--color-line)_1px,transparent_1px)] [background-size:18px_18px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]"
          />

          <div className="relative">
            <h2 className="text-foreground mx-auto max-w-2xl text-3xl font-light tracking-tight sm:text-5xl">
              Sell with cover in under a minute.
            </h2>
            <p className="text-muted mx-auto mt-4 max-w-md text-sm leading-relaxed font-light">
              Every quote and decision is public on Hedera.
            </p>

            <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.985 }}>
                <Link
                  href="/new"
                  animated={false}
                  className="group bg-brand text-canvas hover:bg-brand-hover flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium transition-colors duration-200"
                >
                  Open protected trade
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              </motion.div>
              <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.985 }}>
                <Link
                  href="/agents"
                  animated={false}
                  className="group border-tint/[0.12] text-foreground hover:border-tint/[0.24] flex items-center gap-2 rounded-full border px-6 py-3 text-sm transition-colors duration-200"
                >
                  Watch the insurers
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              </motion.div>
            </div>
          </div>
        </motion.div>
      </section>
    </MotionConfig>
  );
}
