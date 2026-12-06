"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from "framer-motion";
import { ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { Link, MorphingAgentBlock, Tag, type UnderwriterAgentKey } from "@taintzero/ui";
import { getModelKey, getModelColor } from "@/lib/agents/models";
import { EnsIdentities } from "@/components/market/EnsIdentities";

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
    <Reveal className="border-line min-w-0 border-t pt-3">
      <p className="text-muted text-xs">{label}</p>

      <p className="text-foreground mt-1.5 font-mono text-lg font-semibold tracking-tight lg:text-xl">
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

      <p className="text-muted mt-2 text-xs font-light">{hint}</p>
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
    <div className="space-y-3">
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
    <div role="list" className="space-y-2">
      {items.map((item) => (
        <Reveal key={item}>
          <div
            role="listitem"
            className="text-foreground-secondary flex items-start gap-2.5 text-sm leading-snug"
          >
            <Icon
              className={`mt-[1px] h-4 w-4 shrink-0 ${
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


// ---------------------------------------------------------------- the three insurers

interface AgentProfile {
  id: string;
  name: string;
  /** What it is, in a tag. */
  role: string;
  tag: "brand";
  model: UnderwriterAgentKey;
  bio: string;
  stats: { label: string; value: string; hint: string; bar?: number }[];
  does: string[];
  cannot: string[];
}

const BIO = (name: string) =>
  `${name} prices every trade request from the buyer's proven bank facts. A formula sets the price; its model may move it inside a band; code checks the offer before it is signed and posted to the quotes topic.`;

const COMMON_DOES = [
  "Quotes a fee, a share and a buyer lock for each cover level",
  "Signs its offer (EIP-712) so the seller's agent can use it on-chain",
];

const POOL_ONLY = "Move pool money: payouts happen only through PolicyManager.claim";

/** The three insurers. Static copy describing how each one is set up. */
const AGENTS: AgentProfile[] = [
  {
    id: "sentinel",
    name: "Sentinel",
    role: "careful insurer",
    tag: "brand",
    model: getModelKey("sentinel"),
    bio: BIO("Sentinel"),
    stats: [
      { label: "Risk groups it covers", value: "A", hint: "Salaried buyers only." },
      { label: "Model's price band", value: "±10%", hint: "How far the model may move the formula price." },
      { label: "Stops quoting at", value: "60%", hint: "of its pool promised", bar: 60 },
    ],
    does: [
      ...COMMON_DOES,
      "Uses no outside data: only the buyer's proven bank facts",
      "Pauses for an hour after any payout",
      "Asks a person first for trades above ₹2,000",
    ],
    cannot: ["Price below its margin (0.1%) or outside its band", "Quote once its pool is past the stop line", POOL_ONLY],
  },
  {
    id: "vanguard",
    name: "Vanguard",
    role: "balanced insurer",
    tag: "brand",
    model: getModelKey("vanguard"),
    bio: BIO("Vanguard"),
    stats: [
      { label: "Risk groups it covers", value: "A · B · C", hint: "Salaried, settled and thin accounts." },
      { label: "Model's price band", value: "±20%", hint: "How far the model may move the formula price." },
      { label: "Stops quoting at", value: "75%", hint: "of its pool promised", bar: 75 },
    ],
    does: [
      ...COMMON_DOES,
      "Runs its own fraud check and sells it to the other insurers over x402",
      "Asks a person first for trades above ₹2,000",
    ],
    cannot: ["Price below its margin (0.2%) or outside its band", "Quote once its pool is past the stop line", POOL_ONLY],
  },
  {
    id: "alpha",
    name: "Alpha",
    role: "bold insurer",
    tag: "brand",
    model: getModelKey("alpha"),
    bio: BIO("Alpha"),
    stats: [
      { label: "Risk groups it covers", value: "A · B · C · D", hint: "Every group, including the riskiest." },
      { label: "Model's price band", value: "±30%", hint: "How far the model may move the formula price." },
      { label: "Stops quoting at", value: "85%", hint: "of its pool promised", bar: 85 },
    ],
    does: [
      ...COMMON_DOES,
      "Buys a fraud check over x402 when the buyer shows no salary",
      "Asks a person first for trades above ₹2,000",
    ],
    cannot: ["Price below its margin (0.05%) or outside its band", "Quote once its pool is past the stop line", POOL_ONLY],
  },
];

function AgentSection({ index, total, agent, onActive }: { index: number; total: number; agent: AgentProfile; onActive: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const crossingCenter = useInView(ref, { margin: "-50% 0px -50% 0px" });
  const color = getModelColor(agent.model);

  useEffect(() => {
    if (crossingCenter) onActive();
  }, [crossingCenter, onActive]);

  return (
    <article ref={ref} className={`flex min-h-[70vh] min-w-0 flex-col justify-center gap-6 ${index < total - 1 ? "pb-20" : ""}`}>
      <div className="space-y-3">
        <Reveal className="flex flex-wrap items-center gap-3">
          <h3 className="text-foreground text-xl font-semibold tracking-tight sm:text-2xl">{agent.name}</h3>
          <Tag variant={agent.tag} size="sm" dot>
            {agent.role}
          </Tag>
        </Reveal>
        <RevealWords text={agent.bio} className="text-foreground-secondary max-w-2xl text-sm leading-relaxed font-light sm:text-base" />
      </div>
      {agent.stats.length > 0 && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          {agent.stats.map((s) => (
            <Stat key={s.label} label={s.label} value={s.value} hint={s.hint} bar={s.bar} accent={color} />
          ))}
        </div>
      )}
      <Group title="Does" count={agent.does.length}>
        <CheckList items={agent.does} tone="success" />
      </Group>
      <Group title="Can't" count={agent.cannot.length}>
        <CheckList items={agent.cannot} tone="danger" />
      </Group>
    </article>
  );
}

function AgentScroller({ agents }: { agents: AgentProfile[] }) {
  const reduceMotion = useReducedMotion();
  const [isMounted, setIsMounted] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  useEffect(() => setIsMounted(true), []);
  const current = agents[Math.min(activeIndex, agents.length - 1)]!;
  const setters = agents.map((_, i) => i);
  const onActive = useCallback((i: number) => () => setActiveIndex(i), []);

  return (
    <section aria-label="The agents" className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-10">
      <div className="top-20 z-10 self-start md:sticky">
        <div className="relative h-[320px] sm:h-[380px] lg:h-[420px]">
          <div className="absolute inset-0 p-3 sm:p-5">
            {isMounted ? (
              <MorphingAgentBlock
                agentKey={current.model}
                color={getModelColor(current.model)}
                enableOrbit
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
              <motion.p
                key={current.id}
                initial={{ opacity: 0, y: reduceMotion ? 0 : 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: reduceMotion ? 0 : -6 }}
                transition={{ duration: 0.2 }}
                className="text-foreground text-sm font-semibold sm:text-base"
              >
                {current.name}
              </motion.p>
            </AnimatePresence>
          </div>
        </div>
      </div>
      <div className="min-w-0">
        {setters.map((i) => (
          <AgentSection key={agents[i]!.id} index={i} total={agents.length} agent={agents[i]!} onActive={onActive(i)} />
        ))}
      </div>
    </section>
  );
}

const FLOW = [
  ["Bank check", "The buyer proves their bank account on Reclaim. The evidence service signs an attestation; only hashes and rounded numbers are posted."],
  ["Quotes", "Sentinel, Vanguard and Alpha each post a signed offer per cover level, or refuse, on the quotes topic."],
  ["Cover", "The cheapest valid offers are taken, the policy is created on PolicyManager and the USDC is locked in Escrow."],
  ["Payment", "The buyer pays by UPI. Both sides prove it; Escrow releases the USDC when the proofs match."],
  ["Claim", "If the seller's bank holds money over this payment, a hold proof makes the pools pay the cover. The payout is a debt, repaid if the bank releases the money."],
] as const;

export function AgentInfoView() {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }} className="min-w-0 space-y-16 pb-10">
      <header className="border-tint/[0.06] flex flex-col justify-between gap-3 border-b pb-5 sm:flex-row sm:items-end">
        <div className="space-y-1.5">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">How the agents work</h1>
          <p className="text-muted max-w-xl text-sm font-light">
            Three insurers compete for every trade: Sentinel, Vanguard and Alpha. The contracts hold the money and enforce the
            limits.
          </p>
        </div>
        <Link
          href="/agents"
          animated={false}
          className="border-tint/[0.1] bg-tint/[0.03] text-foreground-secondary hover:bg-tint/[0.07] hover:text-foreground group inline-flex h-9 items-center gap-2 self-start rounded-xl border px-4 text-xs font-medium transition-colors sm:self-auto"
        >
          <span>Open the insurer console</span>
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </header>

      <section className="space-y-6">
        <h2 className="text-foreground text-xl font-semibold tracking-tight sm:text-2xl">A trade, step by step</h2>
        <ol className="grid grid-cols-1 gap-4 md:grid-cols-5">
          {FLOW.map(([title, text], i) => (
            <li key={title} className="border-tint/[0.08] bg-surface space-y-2 rounded-2xl border p-4">
              <span className="text-brand-muted font-mono text-xs">0{i + 1}</span>
              <h3 className="text-foreground text-sm font-semibold">{title}</h3>
              <p className="text-muted text-xs leading-relaxed">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <EnsIdentities />

      <AgentScroller agents={AGENTS} />
    </motion.div>
  );
}
