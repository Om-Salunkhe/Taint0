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
import type { InsurerView, TradeConfig } from "@taintzero/types";
import { bpsPct, formatInr } from "@/components/trade/create/formParts";
import { getModelKey, getModelColor } from "@/lib/agents/models";
import { useAgentsDashboard } from "@/lib/queries/agents";
import { useTradeConfig } from "@/lib/queries/config";
import { InlineError } from "@/components/shared/QueryErrors";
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


// ---------------------------------------------------------------- the six agents

interface AgentProfile {
  id: string;
  name: string;
  /** What it is, in a tag. */
  role: string;
  tag: "brand" | "success" | "warning";
  model: UnderwriterAgentKey;
  bio: string;
  stats: { label: string; value: string; hint: string; bar?: number }[];
  does: string[];
  cannot: string[];
}

const FRAUD_CHECK: Record<InsurerView["settings"]["fraudCheck"], string> = {
  sell: "Runs its own fraud check and sells it to the other insurers over x402.",
  buy: "Buys a fraud check over x402 when the buyer shows no salary.",
  none: "Uses no outside data: only the buyer's proven bank facts.",
};

function insurerProfile(i: InsurerView): AgentProfile {
  const s = i.settings;
  return {
    id: i.key,
    name: i.name,
    role: `${i.style} insurer`,
    tag: "brand",
    model: getModelKey(i.key),
    bio: `${i.name} prices every trade request from the buyer's proven bank facts. A formula sets the price; its model may move it inside a band; code checks the offer before it is signed and posted to the quotes topic.`,
    stats: [
      { label: "Risk groups it covers", value: s.groups.join(" · "), hint: "Groups come from the buyer's bank proof." },
      { label: "Model's price band", value: `±${s.bandPct}%`, hint: "How far the model may move the formula price." },
      {
        label: "Stops quoting at",
        value: `${s.stopLinePct}%`,
        hint: i.pool ? `of its pool promised; now ${i.pool.utilizationPct}%` : "of its pool promised",
        bar: i.pool?.utilizationPct,
      },
    ],
    does: [
      "Quotes a fee, a share and a buyer lock for each cover level",
      "Signs its offer (EIP-712) so the seller's agent can use it on-chain",
      FRAUD_CHECK[s.fraudCheck],
      "Asks a person first for trades above its approval size",
    ],
    cannot: [
      `Price below its margin (${bpsPct(s.marginBps)}) or outside its band`,
      "Quote once its pool is past the stop line",
      "Move pool money: payouts happen only through PolicyManager.claim",
    ],
  };
}

function otherProfiles(config?: TradeConfig): AgentProfile[] {
  const seller = config?.seller;
  const rec = config?.recovery;
  return [
    {
      id: "buyer",
      name: "Buyer's agent",
      role: "proves the buyer",
      tag: "success",
      model: "actuary",
      bio: "It opens the trade request after the buyer proves their bank account on Reclaim. Only rounded numbers and hashes reach the topics; the evidence service keeps the raw values.",
      stats: [
        {
          label: "Quote window",
          value: config ? `${config.quoteWindowSeconds} s` : "—",
          hint: "How long insurers have to quote a request.",
        },
      ],
      does: ["Starts the bank proof and posts the trade request", "Proves the UPI payment from the buyer's netbanking"],
      cannot: ["Share the buyer's balance, account number or UPI ID", "Release the USDC: Escrow does that when both proofs match"],
    },
    {
      id: "seller",
      name: "Seller's agent",
      role: "buys cover",
      tag: "success",
      model: "treasury",
      bio: "It reads the signed quotes, takes the cheapest valid offers inside the seller's rules, creates the policy and locks the USDC in Escrow. It proves the payment arrived and reports a bank hold as a claim.",
      stats: seller
        ? [
            { label: "Most it pays in fees", value: bpsPct(seller.maxFeeBps), hint: "of the trade, across all insurers." },
            { label: "Preferred cover", value: `${seller.preferredCoverPct}%`, hint: `Falls back to ${seller.fallbackCoverPct}% when that costs too much.` },
            { label: "Asks you above", value: formatInr(seller.approvalAboveInr), hint: "Bigger trades wait for your approval." },
          ]
        : [],
      does: ["Chooses cover and creates the policy on PolicyManager", "Locks the USDC in Escrow", "Proves the receipt and claims a proven hold"],
      cannot: ["Insure while it owes a past claim", "Pay more in fees than the seller's cap"],
    },
    {
      id: "recovery",
      name: "Recovery agent",
      role: "after a claim",
      tag: "warning",
      model: "recovery",
      bio: "After a claim it drafts the letter to the bank from the evidence pack, re-checks the hold on a schedule and collects the repayment when the money is released.",
      stats: rec
        ? [
            { label: "Bank reply window", value: `${rec.replyWindowDays} days`, hint: "The letter asks the bank to answer within this." },
            { label: "Re-checks the hold on", value: rec.reminderDays.map((d) => `day ${d}`).join(", "), hint: "Each is a new hold proof." },
          ]
        : [],
      does: ["Drafts the letter to the bank", "Re-checks the hold and collects the repayment", "Proposes a write-off a team member approved"],
      cannot: ["Write off a debt alone: the contract owner confirms it"],
    },
  ];
}

function AgentSection({ index, total, agent, onActive }: { index: number; total: number; agent: AgentProfile; onActive: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const crossingCenter = useInView(ref, { margin: "-50% 0px -50% 0px" });
  const color = getModelColor(agent.model);

  useEffect(() => {
    if (crossingCenter) onActive();
  }, [crossingCenter, onActive]);

  return (
    <article ref={ref} className={`flex min-h-[80vh] min-w-0 flex-col justify-center gap-8 ${index < total - 1 ? "pb-28" : ""}`}>
      <div className="space-y-5">
        <Reveal className="flex flex-wrap items-center gap-3">
          <h3 className="text-foreground text-2xl font-semibold tracking-tight sm:text-4xl">{agent.name}</h3>
          <Tag variant={agent.tag} size="md" dot>
            {agent.role}
          </Tag>
        </Reveal>
        <RevealWords text={agent.bio} className="text-foreground-secondary max-w-2xl text-lg leading-relaxed font-light" />
      </div>
      {agent.stats.length > 0 && (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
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
  ["Cover", "The seller's agent takes the cheapest valid offers, creates the policy on PolicyManager and locks the USDC in Escrow."],
  ["Payment", "The buyer pays by UPI. Both sides prove it; Escrow releases the USDC when the proofs match."],
  ["Claim", "If the seller's bank holds money over this payment, a hold proof makes the pools pay the cover. The payout is a debt, repaid if the bank releases the money."],
] as const;

export function AgentInfoView() {
  // The page explains the design; live settings fill in when the agents are reachable.
  const dashboardQuery = useAgentsDashboard();
  const configQuery = useTradeConfig();
  const dashboard = dashboardQuery.data;
  const config = configQuery.data;
  const failed = [
    !dashboard && dashboardQuery.isError ? `the insurers (${dashboardQuery.error.message})` : null,
    !config && configQuery.isError ? `the trade settings (${configQuery.error.message})` : null,
  ].filter(Boolean);
  const agents = [...(dashboard?.insurers ?? []).map(insurerProfile), ...otherProfiles(config)];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }} className="min-w-0 space-y-16 pb-10">
      <header className="border-tint/[0.06] flex flex-col justify-between gap-3 border-b pb-5 sm:flex-row sm:items-end">
        <div className="space-y-1.5">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">How the agents work</h1>
          <p className="text-muted max-w-xl text-sm font-light">
            Six agents run every trade: three competing insurers, the buyer&apos;s and the seller&apos;s agents, and a recovery
            agent. The contracts hold the money and enforce the limits.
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

      {failed.length > 0 ? (
        <InlineError
          message={`Live settings are missing below: couldn't load ${failed.join(" and ")}.`}
          onRetry={() => {
            if (!dashboard) void dashboardQuery.refetch();
            if (!config) void configQuery.refetch();
          }}
          busy={dashboardQuery.isFetching || configQuery.isFetching}
        />
      ) : (
        (dashboardQuery.isLoading || configQuery.isLoading) && (
          <p className="text-muted flex items-center gap-2 text-sm">
            <span className="bg-brand-muted h-1.5 w-1.5 animate-pulse rounded-full" />
            Loading the agents&apos; live settings…
          </p>
        )
      )}
      <AgentScroller agents={agents} />
    </motion.div>
  );
}
