"use client";

import React from "react";
import { motion } from "framer-motion";
import { ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { Link } from "@taintzero/ui";
import { fadeInUp, TRANSITIONS } from "@/lib/motion";
import { useFirmOverview } from "@/lib/queries/firm";

export function LiveFeedTeaser() {
  const { data: firm } = useFirmOverview();
  const feed = firm?.feedTeaser ?? [];

  return (
    <section className="border-tint/[0.06] relative z-10 w-full py-20">
      <motion.div
        variants={fadeInUp}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, margin: "-40px" }}
        custom={0}
        className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-end"
      >
        <div>
          <h2 className="text-foreground mt-3 text-3xl font-light tracking-tight sm:text-4xl">
            Watch governed underwriting in public
          </h2>
        </div>
        <div className="flex items-center gap-6">
          <Link
            href="/agents/info"
            animated={false}
            className="group text-muted hover:text-foreground flex items-center gap-2 text-sm font-normal transition-colors duration-200"
          >
            <span>Agent Architecture</span>
            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
          </Link>
          <Link
            href="/agents"
            animated={false}
            className="group text-brand-muted hover:text-brand-soft flex items-center gap-2 text-sm font-normal transition-colors duration-200"
          >
            <span>Open Agent Arena</span>
            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
          </Link>
        </div>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-40px" }}
        transition={TRANSITIONS.card(0.15)}
        className="border-tint/[0.06] bg-tint/[0.015] mt-8 overflow-hidden rounded-xl border"
      >
        <div className="divide-tint/[0.04] divide-y">
          {feed.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center sm:px-6"
            >
              <div className="flex items-center gap-4">
                {ev.approved ? (
                  <CheckCircle2 className="text-success-light h-5 w-5" />
                ) : (
                  <XCircle className="text-danger-light h-5 w-5" />
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-foreground font-mono text-xs">
                      {ev.tradeId}
                    </span>
                    <span className="text-muted text-xs">&middot;</span>
                    <span className="text-muted text-xs">{ev.agentEns}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-foreground text-sm font-medium">
                      ₹{ev.amountInr.toLocaleString("en-IN")}
                    </span>
                    <span className="bg-tint/[0.04] text-3xs text-foreground-muted rounded px-1.5 py-0.5 font-mono">
                      {ev.profileLabel}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end sm:gap-8">
                <div className="text-left sm:text-right">
                  <span className="text-foreground text-xs font-medium">
                    {ev.decision}
                  </span>
                  {ev.rateLabel !== undefined && (
                    <span className="text-brand-muted ml-2 font-mono text-xs">
                      {ev.rateLabel}
                    </span>
                  )}
                </div>
                <span className="text-muted font-mono text-xs">{ev.time}</span>
              </div>
            </div>
          ))}
        </div>
      </motion.div>
    </section>
  );
}
