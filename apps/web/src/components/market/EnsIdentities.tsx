"use client";

import { motion, MotionConfig } from "framer-motion";
import { CheckCircle2, ExternalLink, XCircle } from "lucide-react";
import type { EnsAgentIdentity } from "@taintzero/types";
import { InlineError } from "@/components/shared/QueryErrors";
import { useEnsIdentities } from "@/lib/queries/ens";

const EASE = [0.22, 1, 0.36, 1] as const;
const ENS_APP = "https://sepolia.app.ens.domains";
const HASHSCAN = "https://hashscan.io/testnet";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** `eip155:296:0x…68cDa` → "USDC · Hedera" for the assets we know; the CAIP id otherwise. */
function asset(caip: string): string {
  const [, chain, token] = caip.split(":");
  const net = chain === "296" ? "Hedera testnet" : chain === "11155111" ? "Sepolia" : `chain ${chain}`;
  if (token === "native") return `native · ${net}`;
  if (token?.toLowerCase() === "0x0000000000000000000000000000000000068cda") return `USDC · ${net}`;
  return `${short(token ?? "")} · ${net}`;
}

function Check({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) {
  return (
    <li className="flex items-start gap-2 text-xs" title={detail}>
      {ok ? (
        <CheckCircle2 className="text-success-light mt-px h-3.5 w-3.5 shrink-0" />
      ) : (
        <XCircle className="text-danger-light mt-px h-3.5 w-3.5 shrink-0" />
      )}
      <span className={ok ? "text-foreground-secondary" : "text-danger-light"}>
        {label}
        {!ok && detail ? `: ${detail}` : ""}
      </span>
    </li>
  );
}

function IdentityCard({ a }: { a: EnsAgentIdentity }) {
  const owned = a.ownedAccounts[0];
  const state = a.status?.state ?? "unknown";
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
      className="border-tint/[0.08] bg-surface flex min-w-0 flex-col gap-3 rounded-2xl border p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <a
          href={`${ENS_APP}/${a.name}`}
          target="_blank"
          rel="noreferrer"
          className="text-foreground hover:text-brand inline-flex min-w-0 items-center gap-1.5 font-mono text-sm font-semibold"
        >
          <span className="truncate">{a.name}</span>
          <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
        </a>
        <span
          className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase ${
            state === "open" ? "bg-success/10 text-success-light" : state === "paused" ? "bg-warning/10 text-warning-light" : "bg-tint/[0.06] text-muted"
          }`}
          title={a.status?.updatedAt ? `Written by the agent itself, ${new Date(a.status.updatedAt).toLocaleString()}` : undefined}
        >
          {state}
        </span>
      </div>

      <ul className="space-y-1.5">
        <Check ok={a.resolves} label={a.hederaAddress ? `Resolves to ${short(a.hederaAddress)} on Hedera` : "Resolves"} />
        <Check
          ok={!!owned?.verified}
          label="Owned account with signed consent (ENSIP-28)"
          detail={owned?.reason ?? (owned ? undefined : "none listed")}
        />
        <Check
          ok={!!a.erc8004?.linked}
          label={a.erc8004 ? `ERC-8004 agent #${a.erc8004.agentId} on Hedera (ENSIP-25)` : "ERC-8004 registration (ENSIP-25)"}
          detail={a.erc8004?.reason ?? (a.erc8004 ? undefined : "no registry reference")}
        />
        {a.insurer && <Check ok={!!a.maySignQuotes} label="May sign quotes" detail={a.quoteSignerReason} />}
      </ul>

      <dl className="text-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
        <dt>Paid in</dt>
        <dd className="text-foreground-secondary truncate">{a.paymentPreference.map(asset).join(", ") || "—"}</dd>
        {a.status?.poolUsePct !== undefined && (
          <>
            <dt>Pool use</dt>
            <dd className="text-foreground-secondary tabular-nums">
              {a.status.poolUsePct}% <span className="text-muted">of {a.status.stopLinePct}% stop line</span>
            </dd>
          </>
        )}
        {a.erc8004?.owner && (
          <>
            <dt>Registry</dt>
            <dd className="truncate">
              <a
                href={`${HASHSCAN}/contract/${a.erc8004.registry.split(":")[2]}`}
                target="_blank"
                rel="noreferrer"
                className="text-foreground-secondary hover:text-brand font-mono"
              >
                {short(a.erc8004.registry.split(":")[2] ?? "")}
              </a>
            </dd>
          </>
        )}
      </dl>

      {a.context && (
        <details className="group">
          <summary className="text-muted hover:text-foreground cursor-pointer text-[11px] select-none">What it publishes (agent-context)</summary>
          <pre className="bg-tint/[0.03] text-foreground-secondary mt-2 max-h-56 overflow-auto rounded-lg p-3 text-[11px] leading-relaxed whitespace-pre-wrap">
            {a.context}
          </pre>
        </details>
      )}
    </motion.li>
  );
}

/**
 * The agents' ENS names, read live from Sepolia ENSv2 and verified by the agents. The seller's agent uses the same
 * checks before it accepts a quote, so this is the market's real list of insurers, not a picture of it.
 */
export function EnsIdentities() {
  const q = useEnsIdentities();
  const data = q.data;

  return (
    <MotionConfig reducedMotion="user">
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div className="space-y-1">
            <h2 className="text-foreground text-xl font-semibold tracking-tight sm:text-2xl">Who they are, on ENS</h2>
            <p className="text-muted max-w-2xl text-sm font-light">
              Every agent is a name under{" "}
              {data ? (
                <a href={`${ENS_APP}/${data.root}`} target="_blank" rel="noreferrer" className="text-foreground-secondary hover:text-brand font-mono">
                  {data.root}
                </a>
              ) : (
                "its team's name"
              )}
              . A quote counts only when its signer is a verified identity of an insurer in the list.
            </p>
          </div>
          {data && (
            <span className="text-muted text-[11px] tabular-nums">
              {data.insurers.length} insurers live · checked {new Date(data.agents[0]?.checkedAt ?? Date.now()).toLocaleTimeString()}
            </span>
          )}
        </div>

        {!data && q.isError ? (
          <InlineError message={`Couldn't load the ENS names: ${q.error.message}`} onRetry={() => void q.refetch()} busy={q.isFetching} />
        ) : !data ? (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="border-tint/[0.08] bg-surface h-48 animate-pulse rounded-2xl border" />
            ))}
          </ul>
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.agents.map((a) => (
              <IdentityCard key={a.name} a={a} />
            ))}
          </ul>
        )}
      </section>
    </MotionConfig>
  );
}
