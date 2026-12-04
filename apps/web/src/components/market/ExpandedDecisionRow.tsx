"use client";

import React, { useId } from "react";
import type { DecisionEvent } from "@taintzero/types";
import { BadgeCheck, Bot, Check, Minus, X } from "lucide-react";
import { CopyField } from "@/components/shared/CopyField";
import { ExplorerLink } from "@/components/shared/ExplorerLink";

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

function SectionHeading({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  return (
    <h4
      id={id}
      className="text-muted text-xs font-semibold tracking-wider uppercase"
    >
      {children}
    </h4>
  );
}

function SignalRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 p-2.5 sm:p-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-foreground text-right font-medium tabular-nums">
        {children}
      </dd>
    </div>
  );
}

export function ExpandedDecisionRow({ event }: { event: DecisionEvent }) {
  const { riskBreakdown, guardrailChecks, reason, toolTrace } = event;
  const uid = useId();
  const signalsId = `${uid}-signals`;
  const guardrailsId = `${uid}-guardrails`;
  const traceId = `${uid}-trace`;

  const score = Math.max(0, Math.min(100, Number(riskBreakdown.score) || 0));
  const passedCount = guardrailChecks.filter((c) => c.passed).length;
  const allPassed = passedCount === guardrailChecks.length;
  const hasTrace = Array.isArray(toolTrace) && toolTrace.length > 0;

  return (
    <div className="border-line bg-surface-inset space-y-4 rounded-xl border p-3.5 text-sm sm:space-y-5 sm:p-5">
      <section
        aria-label="Actuarial reasoning and cost discipline"
        className="border-brand-wash-border bg-brand-wash rounded-xl border p-3 sm:p-4"
      >
        <div className="text-brand-muted flex flex-col gap-1 text-xs font-semibold sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-1.5">
            <Bot aria-hidden className="h-4 w-4 shrink-0" />
            <span>{event.agentName} · Math &amp; Cost Trace</span>
          </span>
          <span className="font-mono text-3xs sm:text-xs">
            {event.agentEns}
          </span>
        </div>
        <p className="text-foreground-secondary mt-2 text-xs leading-relaxed sm:text-sm">
          {reason}
        </p>
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
        <section aria-labelledby={signalsId} className="space-y-2">
          <SectionHeading id={signalsId}>zkTLS Proof Signals</SectionHeading>

          <div className="border-line bg-surface overflow-hidden rounded-xl border text-xs">
            <dl className="divide-line-subtle divide-y">
              <SignalRow label="Account Age">
                {plural(riskBreakdown.accountAgeYears, "year")}
              </SignalRow>
              <SignalRow label="Seasoning">
                {plural(riskBreakdown.seasoningDays, "day")}
              </SignalRow>
              <SignalRow label="Salary Credits">
                {riskBreakdown.hasSalaryCredits ? (
                  <span className="text-success-light inline-flex items-center gap-1.5">
                    <BadgeCheck aria-hidden className="h-3.5 w-3.5" />
                    Verified
                  </span>
                ) : (
                  <span className="text-muted inline-flex items-center gap-1.5 font-normal">
                    <Minus aria-hidden className="h-3.5 w-3.5" />
                    None
                  </span>
                )}
              </SignalRow>
              <SignalRow label="Outflows (24h)">
                {plural(riskBreakdown.outflowVelocity24h, "tx")}
              </SignalRow>
            </dl>

            <div className="border-line-subtle bg-surface-elevated/60 border-t p-2.5 sm:p-3">
              <div className="flex items-center justify-between">
                <span className="text-foreground-muted font-medium">
                  Composite Score
                </span>
                <span className="text-brand-muted font-semibold tabular-nums">
                  {riskBreakdown.score}
                  <span className="text-subtle font-normal"> / 100</span>
                </span>
              </div>
              <div
                role="meter"
                aria-label="Composite score"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={score}
                className="bg-tint/[0.08] mt-2 h-1.5 overflow-hidden rounded-full"
              >
                <div
                  className="bg-brand h-full rounded-full transition-[width] duration-500"
                  style={{ width: `${score}%` }}
                />
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby={guardrailsId} className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <SectionHeading id={guardrailsId}>
              Guardrail Verification
            </SectionHeading>
            {guardrailChecks.length > 0 && (
              <span
                className={`text-2xs rounded-full border px-2 py-0.5 font-medium tabular-nums ${
                  allPassed
                    ? "border-success/20 bg-success/10 text-success-light"
                    : "border-danger/20 bg-danger/10 text-danger-light"
                }`}
              >
                {passedCount}/{guardrailChecks.length} passed
              </span>
            )}
          </div>

          <ul className="space-y-1.5 sm:space-y-2">
            {guardrailChecks.map((check) => (
              <li
                key={check.name}
                className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-xs sm:px-3.5 sm:py-2.5 ${
                  check.passed
                    ? "border-line bg-surface"
                    : "border-danger/25 bg-danger/[0.06]"
                }`}
              >
                <div className="flex items-center gap-2">
                  {check.passed ? (
                    <Check
                      aria-hidden
                      className="text-success-light h-3.5 w-3.5 shrink-0"
                    />
                  ) : (
                    <X
                      aria-hidden
                      className="text-danger-light h-3.5 w-3.5 shrink-0"
                    />
                  )}
                  <span className="text-foreground-secondary text-xs">
                    {check.name}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 font-mono text-2xs sm:text-xs tabular-nums">
                  <span className="text-muted">{check.limit}</span>
                  <span aria-hidden className="text-subtle">
                    →
                  </span>
                  <span
                    className={
                      check.passed
                        ? "text-success-light font-medium"
                        : "text-danger-light font-medium"
                    }
                  >
                    {check.actual}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          {hasTrace && (
            <div className="space-y-1.5 pt-1">
              <SectionHeading id={traceId}>Tool Trace</SectionHeading>
              <ol
                aria-labelledby={traceId}
                className="border-line bg-scrim/30 text-2xs text-muted max-h-40 space-y-1 overflow-y-auto rounded-xl border p-2.5 font-mono sm:max-h-48 sm:p-3"
              >
                {toolTrace!.map((step, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span
                      aria-hidden
                      className="text-subtle w-3.5 shrink-0 text-right tabular-nums"
                    >
                      {idx + 1}
                    </span>
                    <span className="min-w-0 break-words">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      </div>

      <div className="border-line flex flex-col items-start justify-between gap-2.5 border-t pt-3 text-xs sm:flex-row sm:items-center sm:pt-4">
        <div className="text-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-2xs sm:text-xs">
          <span>Topic:</span>
          <CopyField value={event.hcsTopicId} />
          <span className="text-subtle" aria-hidden>
            ·
          </span>
          <span>Seq #{event.hcsSequenceNumber}</span>
        </div>
        <ExplorerLink
          type="tx"
          value={event.txHash}
          label="HashScan Consensus Proof"
        />
      </div>
    </div>
  );
}
