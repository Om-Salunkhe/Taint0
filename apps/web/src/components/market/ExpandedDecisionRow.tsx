"use client";

import React, { useId } from "react";
import type { HcsTopic, InsurerQuoteEvent } from "@taintzero/types";
import { Bot } from "lucide-react";
import { CopyField } from "@/components/shared/CopyField";
import { ExplorerLink } from "@/components/shared/ExplorerLink";

const bpsPct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

function SectionHeading({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h4 id={id} className="text-muted text-xs font-semibold tracking-wider uppercase">
      {children}
    </h4>
  );
}

/** One insurer's answer to a trade: its reason, the signed menu of cover levels, and where to check it. */
export function ExpandedDecisionRow({ event, quotesTopic }: { event: InsurerQuoteEvent; quotesTopic?: HcsTopic }) {
  const uid = useId();
  const offersId = `${uid}-offers`;

  return (
    <div className="border-line bg-surface-inset space-y-4 rounded-xl border p-3.5 text-sm sm:space-y-5 sm:p-5">
      <section
        aria-label="The insurer's reason"
        className="border-brand-wash-border bg-brand-wash rounded-xl border p-3 sm:p-4"
      >
        <div className="text-brand-muted flex flex-col gap-1 text-xs font-semibold sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-1.5">
            <Bot aria-hidden className="h-4 w-4 shrink-0" />
            <span>
              {event.insurerName} · {event.decision === "quote" ? "Quoted" : "Refused"} · group {event.group} (
              {event.groupLabel})
            </span>
          </span>
          <span className="font-mono text-3xs sm:text-xs">{event.ens}</span>
        </div>
        <p className="text-foreground-secondary mt-2 text-xs leading-relaxed sm:text-sm">{event.reason}</p>
      </section>

      {event.offers.length > 0 && (
        <section aria-labelledby={offersId} className="space-y-2">
          <SectionHeading id={offersId}>Signed offers</SectionHeading>
          <div className="border-line bg-surface overflow-x-auto rounded-xl border text-xs">
            <table className="w-full">
              <thead className="text-muted text-left">
                <tr className="divide-line-subtle divide-x">
                  <th className="p-2.5 font-medium">Cover</th>
                  <th className="p-2.5 font-medium">Fee (of trade)</th>
                  <th className="p-2.5 font-medium">Largest share</th>
                  <th className="p-2.5 font-medium">Buyer lock</th>
                </tr>
              </thead>
              <tbody className="divide-line-subtle divide-y font-mono tabular-nums">
                {event.offers.map((o) => (
                  <tr key={o.coverPct} className="text-foreground">
                    <td className="p-2.5">{o.coverPct}%</td>
                    <td className="p-2.5">{bpsPct(o.feeBps)}</td>
                    <td className="p-2.5">{bpsPct(o.shareBps)}</td>
                    <td className="p-2.5">{o.lockBps ? bpsPct(o.lockBps) : "none"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-muted text-2xs">
            The buyer lock is the part of the trade kept back from the buyer at release until the claim window ends; a
            claim takes it first.
          </p>
        </section>
      )}

      <div className="border-line flex flex-col items-start justify-between gap-2.5 border-t pt-3 text-xs sm:flex-row sm:items-center sm:pt-4">
        <div className="text-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-2xs sm:text-xs">
          <span>Trace hash:</span>
          <CopyField value={event.traceHash} />
        </div>
        {quotesTopic && <ExplorerLink type="topic" value={quotesTopic.id} label="Quotes topic on HashScan" />}
      </div>
    </div>
  );
}
