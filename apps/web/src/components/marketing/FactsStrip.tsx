"use client";

import React from "react";
import { motion, MotionConfig, type Variants } from "framer-motion";
import { Clock, Gauge, ShieldCheck, Users } from "lucide-react";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";
import { LANDING_FACTS } from "@/lib/marketing/landing";
import { EASINGS } from "@/lib/motion";

const tiers = LANDING_FACTS.coverTiers;

const FACTS = [
  {
    icon: Users,
    label: "Insurers",
    value: LANDING_FACTS.insurers,
    sub: "compete on every trade",
  },
  {
    icon: Clock,
    label: "Quote window",
    value: LANDING_FACTS.quoteWindowSeconds,
    suffix: " s",
    sub: "from bank proof to price",
  },
  {
    icon: ShieldCheck,
    label: "Cover up to",
    value: Math.max(...tiers),
    suffix: "%",
    sub: `levels ${tiers.join(" · ")}%`,
  },
  {
    icon: Gauge,
    label: "Fee cap",
    value: LANDING_FACTS.maxFeePct,
    suffix: "%",
    sub: "of the trade, never more",
  },
];

const row: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.07 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASINGS.circOut } },
};

export function FactsStrip() {
  return (
    <MotionConfig reducedMotion="user">
      <section className="relative z-10 w-full py-10">
        <motion.div
          variants={row}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: "-40px" }}
          className="border-tint/[0.08] bg-surface grid grid-cols-2 overflow-hidden rounded-2xl border md:grid-cols-4"
        >
          {FACTS.map(({ icon: Icon, label, value, suffix, sub }, i) => (
            <motion.div
              key={label}
              variants={item}
              className={`group border-tint/[0.06] relative flex flex-col p-5 sm:p-6 ${
                i % 2 === 1 ? "border-l" : ""
              } ${i >= 2 ? "border-t md:border-t-0" : ""} ${i === 2 ? "md:border-l" : ""}`}
            >
              <div className="text-muted flex items-center gap-2">
                <Icon className="group-hover:text-brand h-3.5 w-3.5 transition-colors duration-300" />
                <span className="font-mono text-[11px] tracking-wider uppercase">{label}</span>
              </div>
              <div className="text-foreground mt-3 text-3xl font-light tracking-tight tabular-nums sm:text-4xl">
                <AnimatedNumber value={value} suffix={suffix} decimals={0} duration={1.6} />
              </div>
              <div className="text-muted mt-1 text-[11px] font-light">{sub}</div>
            </motion.div>
          ))}
        </motion.div>
      </section>
    </MotionConfig>
  );
}
