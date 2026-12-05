"use client";

import React from "react";
import { ExternalLink } from "lucide-react";
import type { TradeDetail } from "@taintzero/types";
import { CopyField } from "@/components/shared/CopyField";
import { ToneTag } from "@/components/shared/StatusTag";
import { bpsPct, formatInr, formatUsdc } from "@/components/trade/create/formParts";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 text-xs">
      <dt className="text-muted">{label}</dt>
      <dd className="text-foreground text-right font-mono tabular-nums">{children}</dd>
    </div>
  );
}

const TX_LABEL: Record<string, string> = {
  createPolicy: "Policy created",
  lock: "USDC locked in escrow",
  cancel: "Policy cancelled",
  expire: "Escrow expired",
  claim: "Claim paid",
  repay: "Repaid",
};

const TOPIC_LABEL: Record<string, string> = {
  requests: "Trade request",
  quotes: "Insurer quotes",
  decisions: "Seller decision",
  evidence: "Proof hashes",
};

/** The trade's terms and every public record of it: contract transactions, HCS topics, proof hashes. */
export function TradeSidebar({ trade }: { trade: TradeDetail }) {
  const d = trade.decision;
  const feeUsdc = d?.weightedFeeBps !== undefined ? (trade.amountUsdc * d.weightedFeeBps) / 10_000 : undefined;
  const lockBps = d?.outcome === "insured"
    ? Math.max(0, ...trade.quotes.filter((q) => d.chosen.some((c) => c.account === q.account)).flatMap((q) => q.offers.filter((o) => o.coverPct === d.coverPct).map((o) => o.lockBps)))
    : 0;

  return (
    <div className="space-y-4">
      <section className="border-tint/[0.08] bg-surface rounded-2xl border p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-foreground text-sm font-semibold">Trade</h2>
          <ToneTag tone={trade.tone}>{trade.status}</ToneTag>
        </div>
        <dl className="divide-line-subtle mt-2 divide-y">
          <Row label="USDC">{formatUsdc(trade.amountUsdc)}</Row>
          <Row label="Rupees">{formatInr(trade.amountInr)}</Row>
          <Row label="Cover length">{trade.coverHours % 24 === 0 ? `${trade.coverHours / 24} days` : `${trade.coverHours} h`}</Row>
          {d?.coverPct !== undefined && (
            <Row label="Cover">
              {d.coverPct}% · {formatUsdc((trade.amountUsdc * d.coverPct) / 100)} USDC
            </Row>
          )}
          {feeUsdc !== undefined && (
            <Row label="Fees">
              {formatUsdc(feeUsdc)} USDC ({bpsPct(d!.weightedFeeBps!)})
            </Row>
          )}
          {lockBps > 0 && (
            <Row label="Kept back from the buyer">
              {formatUsdc((trade.amountUsdc * lockBps) / 10_000)} USDC ({bpsPct(lockBps)})
            </Row>
          )}
          {trade.buyerName && <Row label="Buyer named">{trade.buyerName}</Row>}
        </dl>
      </section>

      <section className="border-tint/[0.08] bg-surface space-y-2 rounded-2xl border p-4 sm:p-5">
        <h2 className="text-foreground text-sm font-semibold">On Hedera</h2>
        {trade.transactions.length === 0 ? (
          <p className="text-muted text-xs">No contract transaction yet.</p>
        ) : (
          <ul className="space-y-1.5 text-xs">
            {trade.transactions.map((t) => (
              <li key={t.hash} className="flex items-center justify-between gap-2">
                <span className="text-foreground-secondary">{TX_LABEL[t.kind] ?? t.kind}</span>
                <a href={t.link} target="_blank" rel="noopener noreferrer" className="text-brand-muted hover:text-brand inline-flex items-center gap-1 font-mono">
                  {t.hash.slice(0, 8)}…{t.hash.slice(-4)} <ExternalLink className="h-3 w-3" />
                </a>
              </li>
            ))}
          </ul>
        )}
        <ul className="border-line-subtle space-y-1.5 border-t pt-2 text-xs">
          {Object.entries(trade.topicLinks).map(([k, link]) => (
            <li key={k} className="flex items-center justify-between gap-2">
              <span className="text-muted">{TOPIC_LABEL[k] ?? k} topic</span>
              <a href={link} target="_blank" rel="noopener noreferrer" className="text-brand-muted hover:text-brand inline-flex items-center gap-1">
                HashScan <ExternalLink className="h-3 w-3" />
              </a>
            </li>
          ))}
        </ul>
      </section>

      {(trade.evidence.length > 0 || Object.keys(trade.traces).length > 0) && (
        <section className="border-tint/[0.08] bg-surface space-y-2 rounded-2xl border p-4 sm:p-5">
          <h2 className="text-foreground text-sm font-semibold">Proofs and traces</h2>
          <p className="text-muted text-[11px]">Only hashes are public. Anyone can check them against the evidence service and the agents.</p>
          <ul className="space-y-1.5 text-xs">
            {trade.evidence.map((e) => (
              <li key={`${e.kind}-${e.attestationHash}`} className="flex items-center justify-between gap-2">
                <span className="text-muted capitalize">{e.kind} proof</span>
                <CopyField value={e.attestationHash} />
              </li>
            ))}
            {Object.entries(trade.traces).map(([k, h]) => (
              <li key={k} className="flex items-center justify-between gap-2">
                <span className="text-muted capitalize">{k} trace</span>
                <CopyField value={h!} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
