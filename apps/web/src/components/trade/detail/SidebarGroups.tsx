import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, ExternalLink } from "lucide-react";
import type { InsurerKey, TradeDetail } from "@taintzero/types";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";
import { CopyField } from "@/components/shared/CopyField";
import { EASE, bpsPct, formatUsdc } from "@/components/trade/create/formParts";
import { getModelColor, getModelKey } from "@/lib/agents/models";
import { coverLength, shortHash } from "./tradeView";

const TX_LABEL: Record<string, string> = {
  createPolicy: "Cover bought",
  lock: "USDC locked",
  release: "Released to the buyer",
  cancel: "Cover cancelled",
  refund: "Refunded to the seller",
  expire: "Escrow expired",
  close: "Cover ended",
  claim: "Claim paid",
  repay: "Repaid",
};

const TOPIC_LABEL: Record<string, string> = {
  requests: "Trade request",
  quotes: "Insurer quotes",
  decisions: "Seller decision",
  evidence: "Proof hashes",
};

const PROOF_LABEL: Record<string, string> = {
  pass: "Bank check",
  payment: "Payment",
  hold: "Bank hold",
  recovery: "Recovery pack",
};

const groupVariants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
};

function Group({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <motion.section variants={groupVariants} className="border-tint/[0.08] bg-surface rounded-2xl border p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-foreground text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </motion.section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 text-xs">
      <dt className="text-muted">{label}</dt>
      <dd className="text-foreground text-right font-mono tabular-nums">{children}</dd>
    </div>
  );
}

/** The amount held back from the buyer at release: the largest lock among the chosen insurers' offers. */
function lockBpsOf(t: TradeDetail): number {
  const d = t.decision;
  if (d?.outcome !== "insured") return 0;
  return Math.max(
    0,
    ...t.quotes
      .filter((q) => d.chosen.some((c) => c.account === q.account))
      .flatMap((q) => q.offers.filter((o) => o.coverPct === d.coverPct).map((o) => o.lockBps)),
  );
}

/** Where the USDC is right now, from the Escrow contract when it can be read. */
function whereNow(t: TradeDetail): { label: string; amount?: number } {
  const escrow = t.chain.value?.escrow;
  if (escrow?.status === "released") return { label: "Released to the buyer", amount: escrow.amountUsdc };
  if (escrow?.status === "refunded" || escrow?.status === "expired") return { label: "Returned to the seller", amount: escrow.amountUsdc };
  if (escrow?.status === "locked" || t.escrowLocked) return { label: "Held in escrow", amount: escrow?.amountUsdc ?? t.amountUsdc };
  if (t.policyCreated) return { label: "Cover bought, locking" };
  return { label: "With the seller" };
}

/** The trade's terms, where its money is, and its public records, each said once. */
export function SidebarGroups({ trade }: { trade: TradeDetail }) {
  const d = trade.decision;
  const chain = trade.chain.value;
  const feeUsdc = d?.weightedFeeBps !== undefined ? (trade.amountUsdc * d.weightedFeeBps) / 10_000 : undefined;
  const lockBps = lockBpsOf(trade);
  const where = whereNow(trade);
  const lock = chain?.buyerLock;
  const heldFromBuyer = lock ? lock.lockedUsdc + lock.heldUsdc : 0;
  const shares = chain?.policy?.shares ?? [];
  const records = trade.transactions.length + Object.keys(trade.topicLinks).length + trade.evidence.length + Object.keys(trade.traces).length;

  return (
    <motion.div
      initial="hidden"
      animate="show"
      exit={{ opacity: 0, y: -8, transition: { duration: 0.2 } }}
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.07 } } }}
      className="space-y-4"
    >
      <Group title="Terms">
        <dl className="divide-line-subtle mt-2 divide-y">
          <Row label="Amount">{formatUsdc(trade.amountUsdc)} USDC</Row>
          <Row label="Cover period">{coverLength(trade.coverHours)}</Row>
          {d?.coverPct !== undefined && (
            <Row label="Cover">
              {d.coverPct}% · {formatUsdc((trade.amountUsdc * d.coverPct) / 100)} USDC
            </Row>
          )}
          {feeUsdc !== undefined && (
            <Row label="Fees">
              {formatUsdc(feeUsdc)} USDC · {bpsPct(d!.weightedFeeBps!)}
            </Row>
          )}
          {lockBps > 0 && (
            <Row label="Held from buyer">
              {formatUsdc((trade.amountUsdc * lockBps) / 10_000)} USDC · {bpsPct(lockBps)}
            </Row>
          )}
          {trade.buyerName && <Row label="Buyer">{trade.buyerName}</Row>}
        </dl>
      </Group>

      <Group
        title="Money now"
        aside={trade.chain.error ? <span className="text-warning-light text-[11px]">Contracts unreadable</span> : undefined}
      >
        <div className="mt-3 flex items-baseline justify-between gap-3">
          <span className="text-foreground-secondary text-xs">{where.label}</span>
          {where.amount !== undefined && (
            <span className="text-foreground font-mono text-lg font-semibold tabular-nums">
              <AnimatedNumber value={where.amount} decimals={2} duration={0.8} />
              <span className="text-muted ml-1 text-xs font-medium">USDC</span>
            </span>
          )}
        </div>
        {shares.length > 0 && (
          <ul className="mt-4 space-y-3">
            {shares.map((sh, i) => (
              <ShareBar key={sh.pool} index={i} name={sh.insurerName} insurer={sh.insurer} shareBps={sh.shareBps} coverUsdc={sh.coverUsdc} feeUsdc={sh.feeUsdc} />
            ))}
          </ul>
        )}
        {heldFromBuyer > 0 && (
          <div className="border-line-subtle mt-3 flex items-center justify-between border-t pt-3 text-xs">
            <span className="text-muted">Buyer&apos;s lock</span>
            <span className="text-foreground font-mono tabular-nums">{formatUsdc(heldFromBuyer)} USDC</span>
          </div>
        )}
        {trade.claim && (
          <div className="border-line-subtle mt-3 flex items-center justify-between border-t pt-3 text-xs">
            <span className="text-muted">Claim paid</span>
            <span className="text-success-light font-mono tabular-nums">{formatUsdc(trade.claim.paidUsdc)} USDC</span>
          </div>
        )}
      </Group>

      {records > 0 && <Records trade={trade} count={records} />}
    </motion.div>
  );
}

function ShareBar({
  index,
  name,
  insurer,
  shareBps,
  coverUsdc,
  feeUsdc,
}: {
  index: number;
  name: string;
  insurer: InsurerKey | null;
  shareBps: number;
  coverUsdc: number;
  feeUsdc: number;
}) {
  const reduceMotion = useReducedMotion();
  const color = insurer ? getModelColor(getModelKey(insurer)) : undefined;
  return (
    <li className="space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-foreground font-medium">{name}</span>
        <span className="text-muted font-mono tabular-nums">
          {formatUsdc(coverUsdc)} cover · {formatUsdc(feeUsdc)} fee
        </span>
      </div>
      <div className="bg-tint/[0.06] h-1.5 overflow-hidden rounded-full">
        <motion.div
          initial={reduceMotion ? false : { scaleX: 0 }}
          animate={{ scaleX: shareBps / 10_000 }}
          transition={{ duration: 0.7, ease: EASE, delay: 0.15 + index * 0.08 }}
          style={{ originX: 0, backgroundColor: color }}
          className={`h-full rounded-full ${color ? "" : "bg-brand"}`}
        />
      </div>
    </li>
  );
}

function Records({ trade, count }: { trade: TradeDetail; count: number }) {
  const [open, setOpen] = useState(false);
  return (
    <motion.section variants={groupVariants} className="border-tint/[0.08] bg-surface rounded-2xl border">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 p-4 text-left sm:px-5"
      >
        <span className="text-foreground text-sm font-semibold">
          On-chain records <span className="text-subtle ml-1 font-mono text-xs font-normal">{count}</span>
        </span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.25, ease: EASE }}>
          <ChevronDown className="text-muted h-4 w-4" />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="space-y-4 px-4 pb-4 text-xs sm:px-5 sm:pb-5">
              {trade.transactions.length > 0 && (
                <RecordList title="Transactions">
                  {trade.transactions.map((t) => (
                    <li key={t.hash} className="flex items-center justify-between gap-2">
                      <span className="text-foreground-secondary">{TX_LABEL[t.kind] ?? t.kind}</span>
                      <HashLink href={t.link} text={shortHash(t.hash)} />
                    </li>
                  ))}
                </RecordList>
              )}
              {Object.keys(trade.topicLinks).length > 0 && (
                <RecordList title="Message topics">
                  {Object.entries(trade.topicLinks).map(([k, link]) => (
                    <li key={k} className="flex items-center justify-between gap-2">
                      <span className="text-foreground-secondary">{TOPIC_LABEL[k] ?? k}</span>
                      <HashLink href={link} text="HashScan" />
                    </li>
                  ))}
                </RecordList>
              )}
              {(trade.evidence.length > 0 || Object.keys(trade.traces).length > 0) && (
                <RecordList title="Proof hashes" hint="Only hashes are public, so anyone can check them.">
                  {trade.evidence.map((e) => (
                    <li key={`${e.kind}-${e.attestationHash}`} className="flex items-center justify-between gap-2">
                      <span className="text-foreground-secondary">{PROOF_LABEL[e.kind] ?? e.kind}</span>
                      <CopyField value={e.attestationHash} displayValue={shortHash(e.attestationHash)} />
                    </li>
                  ))}
                  {Object.entries(trade.traces).map(([k, h]) => (
                    <li key={k} className="flex items-center justify-between gap-2">
                      <span className="text-foreground-secondary capitalize">{k} pricing</span>
                      <CopyField value={h!} displayValue={shortHash(h!)} />
                    </li>
                  ))}
                </RecordList>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}

function RecordList({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-subtle text-[11px] font-semibold tracking-wide uppercase" title={hint}>
        {title}
      </p>
      <ul className="space-y-1.5">{children}</ul>
    </div>
  );
}

function HashLink({ href, text }: { href: string; text: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-brand-muted hover:text-brand inline-flex items-center gap-1 font-mono">
      {text} <ExternalLink className="h-3 w-3" />
    </a>
  );
}
