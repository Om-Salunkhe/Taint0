import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ScrollText, Store, UserRound } from "lucide-react";
import dynamic from "next/dynamic";
import type { InsurerKey, TradeDetail } from "@taintzero/types";
import { EASE, bpsPct } from "@/components/trade/create/formParts";
import { getModelColor, getModelKey } from "@/lib/agents/models";
import { TIMELINE_AGENTS, agentsOf, type AgentId, type AgentState, type AgentTone } from "./tradeView";

// The 3D shape loads after the page, in its own chunk.
const MorphingAgentBlock = dynamic(() => import("@taintzero/ui").then((m) => m.MorphingAgentBlock), { ssr: false });

const TONE_TEXT: Record<AgentTone, string> = {
  idle: "text-foreground-secondary",
  working: "text-brand",
  waiting: "text-warning-light",
  success: "text-success-light",
  danger: "text-danger-light",
  muted: "text-subtle",
};

const TONE_DOT: Record<AgentTone, string> = {
  idle: "bg-tint/30",
  working: "bg-brand",
  waiting: "bg-warning",
  success: "bg-success",
  danger: "bg-danger",
  muted: "bg-tint/15",
};

const ICONS: Partial<Record<AgentId, React.ComponentType<{ className?: string }>>> = {
  buyer: UserRound,
  seller: Store,
  recovery: ScrollText,
};

/** The insurer the morph shows first: a chosen one, else one that quoted, else Sentinel. */
function defaultInsurer(t: TradeDetail): InsurerKey {
  return t.decision?.chosen.find((c) => c.insurer)?.insurer ?? t.quotes.find((q) => q.insurer)?.insurer ?? "sentinel";
}

/** Every agent working on this trade and what it is doing, with the insurers' 3D shapes morphing on focus. */
export function AgentsRail({
  trade,
  selected,
  onSelect,
}: {
  trade: TradeDetail;
  /** The agent whose lines the activity log shows; null for all. */
  selected: AgentId | null;
  onSelect: (id: AgentId | null) => void;
}) {
  const reduceMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const [focus, setFocus] = useState<InsurerKey | null>(null);
  useEffect(() => setMounted(true), []);

  const agents = agentsOf(trade);
  const insurer = focus ?? defaultInsurer(trade);
  const focused = agents.find((a) => a.id === insurer)!;
  const modelKey = getModelKey(insurer);
  const chosen = trade.decision?.chosen.find((c) => c.insurer === insurer);

  const click = (a: AgentState) => {
    if (a.insurer) setFocus(a.insurer);
    else if (TIMELINE_AGENTS.includes(a.id)) onSelect(selected === a.id ? null : a.id);
  };

  return (
    <section aria-label="Agents on this trade" className="border-tint/[0.08] bg-surface overflow-hidden rounded-2xl border">
      <div className="grid grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
        <div className="border-tint/[0.06] relative h-48 border-b md:h-auto md:min-h-[220px] md:border-r md:border-b-0">
          {mounted ? (
            <MorphingAgentBlock
              agentKey={modelKey}
              color={getModelColor(modelKey)}
              showTooltip={false}
              reducedMotion={Boolean(reduceMotion)}
              className="h-full w-full"
              style={{ minHeight: "100%", height: "100%" }}
            />
          ) : (
            <div className="h-full w-full" />
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${insurer}-${focused.label}`}
                initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
                transition={{ duration: 0.22, ease: EASE }}
              >
                <p className="text-foreground text-sm font-semibold">{focused.name}</p>
                <p className={`text-xs ${TONE_TEXT[focused.tone]}`}>{focused.label}</p>
                {focused.quote?.reason && (
                  <p className="text-muted mt-1 line-clamp-2 text-[11px]" title={focused.quote.reason}>
                    {focused.quote.reason}
                  </p>
                )}
                {chosen && (
                  <div className="bg-tint/[0.08] mt-2 h-1 overflow-hidden rounded-full">
                    <motion.div
                      initial={reduceMotion ? false : { scaleX: 0 }}
                      animate={{ scaleX: chosen.shareBps / 10_000 }}
                      transition={{ duration: 0.6, ease: EASE, delay: 0.1 }}
                      style={{ originX: 0 }}
                      className="bg-success h-full"
                    />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        <div className="p-3 sm:p-4">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-foreground text-sm font-semibold">Agents on this trade</h2>
            <span className="text-subtle text-[11px]">Tap one to focus</span>
          </div>
          <motion.ul
            layout
            initial="hidden"
            animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05 } } }}
            className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 md:grid md:grid-cols-2 md:overflow-visible xl:grid-cols-3"
          >
            <AnimatePresence initial={false}>
              {agents.map((a) => (
                <AgentChip
                  key={a.id}
                  agent={a}
                  active={a.insurer ? a.insurer === insurer : selected === a.id}
                  share={trade.decision?.chosen.find((c) => c.insurer && c.insurer === a.insurer)?.shareBps}
                  onClick={() => click(a)}
                />
              ))}
            </AnimatePresence>
          </motion.ul>
        </div>
      </div>
    </section>
  );
}

function AgentChip({ agent: a, active, share, onClick }: { agent: AgentState; active: boolean; share?: number; onClick: () => void }) {
  const Icon = ICONS[a.id];
  const color = a.insurer ? getModelColor(getModelKey(a.insurer)) : undefined;
  return (
    <motion.li
      layout
      variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: EASE } } }}
      exit={{ opacity: 0, scale: 0.96 }}
      className="min-w-[180px] snap-start md:min-w-0"
    >
      <motion.button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        whileHover={{ y: -2 }}
        whileTap={{ scale: 0.985 }}
        transition={{ duration: 0.15 }}
        className={`relative flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${
          active ? "border-brand/40 bg-brand/[0.06]" : "border-tint/[0.08] hover:border-tint/[0.16]"
        } ${a.tone === "success" && a.insurer ? "shadow-[0_0_0_1px_rgba(52,199,89,0.15),0_0_18px_-6px_rgba(52,199,89,0.45)]" : ""} ${a.tone === "muted" ? "opacity-60" : ""}`}
      >
        <span
          className="bg-tint/[0.05] relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
          style={color ? { backgroundColor: `${color}22` } : undefined}
        >
          {Icon ? <Icon className="text-foreground-secondary h-4 w-4" /> : <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: color }} />}
          <span className={`ring-surface absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5 rounded-full ring-2 ${TONE_DOT[a.tone]}`}>
            {a.tone === "working" && <span className={`absolute inset-0 animate-ping rounded-full opacity-70 ${TONE_DOT[a.tone]}`} />}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-foreground block truncate text-xs font-semibold">{a.name}</span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={a.label}
              initial={{ opacity: 0, filter: "blur(3px)" }}
              animate={{ opacity: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, filter: "blur(3px)" }}
              transition={{ duration: 0.2 }}
              className={`block truncate text-[11px] ${TONE_TEXT[a.tone]}`}
            >
              {a.label}
            </motion.span>
          </AnimatePresence>
        </span>
        {share !== undefined && (
          <span className="text-success-light shrink-0 font-mono text-[10px] tabular-nums" title="Share of the cover">
            {bpsPct(share)}
          </span>
        )}
      </motion.button>
    </motion.li>
  );
}
