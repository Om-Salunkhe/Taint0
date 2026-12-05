"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from "framer-motion";
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  Layers,
  Lock,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Link, MorphingAgentBlock, Tag } from "@taintzero/ui";
import type { FirmDepartmentInfo } from "@taintzero/types";
import { CopyField } from "@/components/shared/CopyField";
import { ExplorerLink } from "@/components/shared/ExplorerLink";
import {
  getUnderwriterAgentColor,
  getUnderwriterAgentKey,
} from "@/lib/agents/models";
import { useFirmOverview } from "@/lib/queries/firm";
import { useAgentsDashboard } from "@/lib/queries/agents";

const EASE = [0.22, 1, 0.36, 1] as const;

function Reveal({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 94%", "start 58%"],
  });

  const opacity = useTransform(scrollYProgress, [0, 1], [0.12, 1]);
  const y = useTransform(scrollYProgress, [0, 1], [reduceMotion ? 0 : 20, 0]);

  return (
    <motion.div ref={ref} style={{ opacity, y }} className={className}>
      {children}
    </motion.div>
  );
}

function Word({
  word,
  index,
  total,
  progress,
}: {
  word: string;
  index: number;
  total: number;
  progress: MotionValue<number>;
}) {
  const start = index / total;
  const end = Math.min(1, start + 2 / total);
  const opacity = useTransform(progress, [start, end], [0.16, 1]);

  return (
    <motion.span style={{ opacity }} className="inline-block">
      {word}
    </motion.span>
  );
}

function RevealWordsInner({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 88%", "start 46%"],
  });

  const words = text.split(/\s+/).filter(Boolean);

  return (
    <p ref={ref} className={className}>
      {words.map((word, i) => (
        <React.Fragment key={`${word}-${i}`}>
          <Word
            word={word}
            index={i}
            total={words.length}
            progress={scrollYProgress}
          />
          {i < words.length - 1 ? " " : null}
        </React.Fragment>
      ))}
    </p>
  );
}

function RevealWords({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();

  if (reduceMotion) return <p className={className}>{text}</p>;

  return <RevealWordsInner text={text} className={className} />;
}

function Stat({
  label,
  value,
  hint,
  bar,
  accent,
}: {
  label: string;
  value: string;
  hint: string;
  bar?: number;
  accent: string;
}) {
  return (
    <Reveal className="border-line min-w-0 border-t pt-4">
      <p className="text-muted text-xs">{label}</p>

      <p className="text-foreground mt-2 font-mono text-3xl font-semibold tracking-tight lg:text-4xl">
        {value}
      </p>

      {typeof bar === "number" && (
        <div className="bg-tint/[0.08] mt-3 h-1 overflow-hidden rounded-full">
          <motion.div
            className="h-full rounded-full"
            style={{ background: accent }}
            initial={{ width: 0 }}
            whileInView={{ width: `${Math.min(100, Math.max(0, bar))}%` }}
            viewport={{ once: true, margin: "0px 0px -40% 0px" }}
            transition={{ duration: 0.9, ease: EASE }}
          />
        </div>
      )}

      <p className="text-muted mt-2.5 text-sm font-light">{hint}</p>
    </Reveal>
  );
}

function Group({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-4">
      <Reveal className="flex items-center gap-3">
        <h4 className="text-foreground text-sm font-medium">{title}</h4>

        {typeof count === "number" && (
          <span className="text-muted font-mono text-xs">{count}</span>
        )}

        <div className="bg-tint/[0.08] h-px flex-1" />
      </Reveal>

      {children}
    </div>
  );
}

function CheckList({
  items,
  tone,
}: {
  items: string[];
  tone: "success" | "danger";
}) {
  const Icon = tone === "success" ? CheckCircle2 : XCircle;

  return (
    <div role="list" className="space-y-3">
      {items.map((item) => (
        <Reveal key={item}>
          <div
            role="listitem"
            className="text-foreground flex items-start gap-3 text-base leading-snug lg:text-lg"
          >
            <Icon
              className={`mt-[3px] h-5 w-5 shrink-0 ${
                tone === "success" ? "text-success-light" : "text-danger-light"
              }`}
            />
            <span className="min-w-0">{item}</span>
          </div>
        </Reveal>
      ))}
    </div>
  );
}

function DepartmentSection({
  index,
  total,
  dept,
  color,
  onActive,
}: {
  index: number;
  total: number;
  dept: FirmDepartmentInfo;
  color: string;
  onActive: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const crossingCenter = useInView(ref, { margin: "-50% 0px -50% 0px" });

  useEffect(() => {
    if (crossingCenter) onActive();
  }, [crossingCenter, onActive]);

  return (
    <article
      ref={ref}
      className={`flex min-h-[90vh] min-w-0 flex-col justify-center gap-8 ${
        index < total - 1 ? "pb-32" : ""
      }`}
    >
      <div className="space-y-5">
        <Reveal className="flex flex-wrap items-center gap-3">
          <h3 className="text-foreground text-2xl font-semibold tracking-tight sm:text-4xl lg:text-5xl">
            {dept.name}
          </h3>

          <Tag variant={dept.tagVariant} size="md" dot>
            {dept.roleTag}
          </Tag>
        </Reveal>

        <RevealWords
          text={dept.strategyBio}
          className="text-foreground max-w-xl text-lg leading-relaxed font-medium tracking-tight lg:text-[22px] lg:leading-[1.5]"
        />

        <Reveal className="flex flex-wrap items-center gap-2">
          <ExplorerLink type="ens" value={dept.ens} label={dept.ens} />
          <CopyField value={dept.address} label="ID" />
        </Reveal>
      </div>

      <div className="grid grid-cols-2 gap-x-8 gap-y-8">
        {dept.stats.map((stat) => (
          <Stat
            key={stat.label}
            accent={color}
            label={stat.label}
            value={stat.value}
            bar={stat.bar}
            hint={stat.hint}
          />
        ))}
      </div>

      {dept.formulaNote && (
        <Reveal className="border-line bg-surface-inset space-y-4 rounded-xl border p-5">
          <div className="flex items-center gap-2.5">
            <Calculator className="h-4 w-4 shrink-0" style={{ color }} />
            <span className="text-muted text-xs font-medium tracking-wider uppercase">
              Actuarial Pricing Formula
            </span>
          </div>
          <p className="text-foreground font-mono text-sm font-semibold sm:text-base">
            {dept.formulaNote.equation}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {dept.formulaNote.examples.map((ex) => (
              <div
                key={ex.label}
                className="border-line bg-surface space-y-1.5 rounded-lg border p-3.5 text-xs"
              >
                <p className="text-foreground font-medium">{ex.label}</p>
                <p className="text-muted font-mono text-[11px]">
                  {ex.breakdown}
                </p>
                <p
                  className={`font-mono font-semibold ${
                    ex.tone === "success"
                      ? "text-success-light"
                      : "text-danger-light"
                  }`}
                >
                  {ex.outcome}
                </p>
              </div>
            ))}
          </div>
        </Reveal>
      )}

      {dept.canDo.length > 0 && (
        <Group title="Authorized On-Chain" count={dept.canDo.length}>
          <CheckList items={dept.canDo} tone="success" />
        </Group>
      )}

      {dept.blockedOrCoSign.length > 0 && (
        <Group
          title="Blocked or Requires Co-Sign"
          count={dept.blockedOrCoSign.length}
        >
          <CheckList items={dept.blockedOrCoSign} tone="danger" />
        </Group>
      )}

      {dept.tools.length > 0 && (
        <Group title="Tools" count={dept.tools.length}>
          <Reveal className="flex flex-wrap gap-2">
            {dept.tools.map((tool) => (
              <span
                key={tool}
                className="border-line bg-surface-inset text-foreground-secondary rounded-lg border px-3 py-1.5 font-mono text-xs"
              >
                {tool}
              </span>
            ))}
          </Reveal>
        </Group>
      )}

      <Reveal className="border-line bg-surface-inset flex items-center gap-4 rounded-xl border p-4">
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
          style={{
            background: `color-mix(in srgb, ${color} 14%, transparent)`,
            color,
          }}
        >
          <Layers className="h-5 w-5" />
        </div>

        <div className="min-w-0">
          <p className="text-muted text-xs">Coordination &amp; x402 Role</p>
          <p className="text-foreground mt-1 text-base leading-snug">
            {dept.x402Role}
          </p>
        </div>
      </Reveal>
    </article>
  );
}

function FirmDepartmentScroller({
  departments,
}: {
  departments: FirmDepartmentInfo[];
}) {
  const reduceMotion = useReducedMotion();
  const [isMounted, setIsMounted] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const items = departments.map((dept, i) => {
    const agentKey = getUnderwriterAgentKey(dept.ens, i);
    const color = getUnderwriterAgentColor(agentKey);
    return { dept, agentKey, color };
  });

  const current = items[Math.min(activeIndex, items.length - 1)]!;

  return (
    <section className="space-y-6" aria-label="Underwriting firm departments">
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-10">
        <div className="top-20 z-10 self-start md:sticky">
          <div className="relative h-[320px] sm:h-[380px] lg:h-[420px]">
            <div className="absolute inset-0 p-3 sm:p-5">
              {isMounted ? (
                <MorphingAgentBlock
                  agentKey={current.agentKey}
                  color={current.color}
                  enableOrbit={true}
                  showTooltip={false}
                  reducedMotion={Boolean(reduceMotion)}
                  className="h-full w-full"
                  style={{ minHeight: "100%", height: "100%" }}
                />
              ) : (
                <div className="h-full w-full" />
              )}
            </div>

            <div className="pointer-events-none absolute inset-x-0 bottom-0 px-4 pt-12 pb-4 sm:px-5 sm:pb-5">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`cap-${current.dept.id}`}
                  initial={{ opacity: 0, y: reduceMotion ? 0 : 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: reduceMotion ? 0 : -6 }}
                  transition={{ duration: 0.2 }}
                  className="flex items-baseline justify-between gap-2"
                >
                  <p className="text-foreground text-sm font-semibold tracking-tight sm:text-base">
                    {current.dept.name}
                  </p>
                  <span className="text-muted font-mono text-xs">
                    {current.dept.ens}
                  </span>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>

        <div className="min-w-0">
          {items.map((item, i) => (
            <DepartmentSection
              key={item.dept.id}
              index={i}
              total={items.length}
              dept={item.dept}
              color={item.color}
              onActive={() => setActiveIndex(i)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

export function AgentInfoView() {
  const { data, isLoading, isError, refetch } = useAgentsDashboard();
  const { data: firm } = useFirmOverview();
  const matrix = firm?.guardrailMatrix;

  if (isLoading) {
    return (
      <div className="text-muted flex min-h-[240px] items-center justify-center text-sm">
        Loading agent architecture...
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="border-line bg-surface flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-xl border p-6 text-center">
        <p className="text-foreground text-sm font-medium">
          Unable to load agent dashboard.
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="bg-tint/[0.06] text-foreground-secondary hover:bg-tint/[0.1] rounded-lg px-4 py-2 text-sm transition-colors"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35 }}
      className="min-w-0 space-y-16 pb-10"
    >
      <header className="border-tint/[0.06] flex flex-col justify-between gap-3 border-b pb-5 sm:flex-row sm:items-end">
        <div className="space-y-1.5">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            Agent Architecture
          </h1>

          <p className="text-muted max-w-xl text-sm font-light">
            One balance sheet, separated powers: how Treasury, Actuary,
            Recovery, and human co-signers govern every trade on-chain.
          </p>
        </div>

        <Link
          href="/agents"
          animated={false}
          className="border-tint/[0.1] bg-tint/[0.03] text-foreground-secondary hover:bg-tint/[0.07] hover:text-foreground group inline-flex h-9 items-center gap-2 self-start rounded-xl border px-4 text-xs font-medium transition-colors sm:self-auto"
        >
          <span>Open Firm Console</span>
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </header>

      <FirmDepartmentScroller departments={firm?.departments ?? []} />

      <section className="border-line space-y-6 border-t pt-12">
        <div className="space-y-1.5">
          <h2 className="text-foreground text-xl font-semibold tracking-tight sm:text-2xl">
            Bloxchain Guardrails &amp; Review-Before-Settle
          </h2>
          <p className="text-muted max-w-2xl text-sm font-light">
            Routine transactions settle autonomously within bounded risk
            thresholds, while high-impact actions pause on-chain for human
            co-signature.
          </p>
        </div>

        {matrix && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="border-success/25 bg-surface space-y-4 rounded-2xl border p-6">
              <div className="space-y-1">
                <Tag variant="success" size="sm" dot>
                  Auto-Settled
                </Tag>
                <h3 className="text-foreground pt-1 text-base font-semibold">
                  {matrix.autonomous.title}
                </h3>
                <p className="text-muted text-xs leading-relaxed">
                  {matrix.autonomous.description}
                </p>
              </div>
              <ul className="space-y-2.5 text-xs">
                {matrix.autonomous.rules.map((rule) => (
                  <li key={rule} className="flex items-start gap-2.5">
                    <CheckCircle2 className="text-success-light mt-0.5 h-4 w-4 shrink-0" />
                    <span className="text-foreground-secondary leading-relaxed">
                      {rule}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-warning/25 bg-surface space-y-4 rounded-2xl border p-6">
              <div className="space-y-1">
                <Tag variant="warning" size="sm" dot>
                  Held for Co-Sign
                </Tag>
                <h3 className="text-foreground pt-1 text-base font-semibold">
                  {matrix.reviewBeforeSettle.title}
                </h3>
                <p className="text-muted text-xs leading-relaxed">
                  {matrix.reviewBeforeSettle.description}
                </p>
              </div>
              <ul className="space-y-2.5 text-xs">
                {matrix.reviewBeforeSettle.rules.map((rule) => (
                  <li key={rule} className="flex items-start gap-2.5">
                    <Lock className="text-warning-light mt-0.5 h-4 w-4 shrink-0" />
                    <span className="text-foreground-secondary leading-relaxed">
                      {rule}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      <section className="border-line space-y-6 border-t pt-12">
        <div className="space-y-1.5">
          <h2 className="text-foreground text-xl font-semibold tracking-tight sm:text-2xl">
            Deterministic Verification &amp; Custody
          </h2>
          <p className="text-muted max-w-2xl text-sm font-light">
            Underwriting decisions rely on cryptographic proofs rather than
            trust or raw bank statements.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="border-line bg-surface space-y-3 rounded-2xl border p-6">
            <div className="text-brand-muted flex items-center gap-2 text-xs font-semibold">
              <ShieldCheck className="h-4 w-4" />
              <span>zkTLS Evidence Attester</span>
            </div>
            <h3 className="text-foreground text-base font-semibold">
              Reclaim EIP-712 Bank Attestations
            </h3>
            <p className="text-muted text-xs leading-relaxed">
              Buyers generate client-side TLS proofs verifying account age,
              balance seasoning, salary credits, and 24-hour outflow velocity
              without exposing raw account numbers or transaction history.
            </p>
          </div>

          <div className="border-line bg-surface space-y-3 rounded-2xl border p-6">
            <div className="text-brand-muted flex items-center gap-2 text-xs font-semibold">
              <Lock className="h-4 w-4" />
              <span>Smart Escrow Contract</span>
            </div>
            <h3 className="text-foreground text-base font-semibold">
              Bounded Collateral &amp; 10% Risk Cap
            </h3>
            <p className="text-muted text-xs leading-relaxed">
              Escrow locks Hedera HTS tokens until matching UPI settlement is
              proven, enforces the 10.0% maximum premium cap on-chain, and
              commits all underwriting receipts to Hedera Consensus Service.
            </p>
          </div>
        </div>
      </section>
    </motion.div>
  );
}
