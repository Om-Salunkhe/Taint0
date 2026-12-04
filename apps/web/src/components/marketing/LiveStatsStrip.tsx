"use client";

import React from "react";
import { motion } from "framer-motion";
import { Skeleton } from "@taintzero/ui";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";
import { fadeInUp } from "@/lib/motion";
import { useMarketOverview } from "@/lib/queries/market";

interface StatItem {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  sub: string;
}

export function LiveStatsStrip() {
  const { data, isLoading, isError } = useMarketOverview();
  const stats = data?.stats;

  if (isLoading) {
    return (
      <section className="relative z-10 w-full py-10">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      </section>
    );
  }

  if (isError || !stats) {
    return (
      <section className="relative z-10 w-full py-10">
        <div className="border-tint/[0.06] bg-tint/[0.015] text-muted rounded-xl border p-5 text-center text-xs">
          Real-time market statistics currently unavailable. Retrying
          connection...
        </div>
      </section>
    );
  }

  const items: StatItem[] = [
    {
      label: "Trades Covered",
      value: stats.policiesMinted,
      suffix: "+",
      decimals: 0,
      sub: "Verified P2P trades",
    },
    {
      label: "Claims Paid",
      value: Number((stats.payoutsInr / 100000).toFixed(1)),
      prefix: "₹",
      suffix: "L",
      decimals: 1,
      sub: "Upfront + subrogation",
    },
    {
      label: "Avg Payout",
      value: stats.avgPayoutSeconds,
      suffix: "s",
      decimals: 1,
      sub: "Hold proof to wallet",
    },
    {
      label: "Firm Actors",
      value: stats.activeUnderwriters,
      decimals: 0,
      sub: "Treasury · Actuary · Recovery",
    },
  ];

  return (
    <section className="relative z-10 w-full py-10">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-6">
        {items.map((item, index) => (
          <motion.div
            key={item.label}
            variants={fadeInUp}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: "-40px" }}
            custom={index * 0.1}
            className="border-tint/[0.06] bg-tint/[0.015] flex flex-col rounded-xl border p-5 backdrop-blur-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-muted font-mono text-xs tracking-wider uppercase">
                {item.label}
              </span>
            </div>
            <div className="text-foreground mt-3 text-2xl font-light tracking-tight sm:text-3xl">
              <AnimatedNumber
                value={item.value}
                prefix={item.prefix}
                suffix={item.suffix}
                decimals={item.decimals}
                duration={2}
              />
            </div>
            <div className="text-muted mt-1 text-xs font-light">{item.sub}</div>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
