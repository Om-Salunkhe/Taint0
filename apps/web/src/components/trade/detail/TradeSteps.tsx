"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Banknote,
  CloudOff,
  CheckCircle2,
  ExternalLink,
  Landmark,
  Loader2,
  Lock,
  ScrollText,
  ShieldCheck,
} from "lucide-react";
import type { TradeAction, TradeConfig, TradeDetail, TradeQuote, TradeRole } from "@taintzero/types";
import { Countdown } from "@/components/shared/Countdown";
import { CopyField } from "@/components/shared/CopyField";
import { QR_LOGO_SRC, QrCode } from "@/components/shared/QrCode";
import { ToneTag } from "@/components/shared/StatusTag";
import { bpsPct, formatInr, formatUsdc, inputBase } from "@/components/trade/create/formParts";
import { SellerLetter } from "./SellerLetter";
import { BuyerMarkPaymentStarted } from "./BuyerWalletStep";
import type { RunAction } from "./TradeRoomView";

export interface StepProps {
  trade: TradeDetail;
  role: TradeRole;
  actions: TradeAction[];
  run: RunAction;
  pending: boolean;
  config?: TradeConfig;
}

// ---------------------------------------------------------------- building blocks

function Card({
  icon: Icon,
  title,
  state,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  state?: "done" | "active" | "failed";
  children: React.ReactNode;
}) {
  const border = state === "active" ? "border-brand/30" : state === "failed" ? "border-danger/30" : "border-tint/[0.08]";
  return (
    <section className={`bg-surface space-y-4 rounded-2xl border p-4 sm:p-6 ${border}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-foreground flex items-center gap-2 text-sm font-semibold sm:text-base">
          <Icon className="text-brand-muted h-4 w-4" />
          {title}
        </h2>
        {state === "done" && <CheckCircle2 className="text-success-light h-4 w-4" aria-label="Done" />}
      </div>
      {children}
    </section>
  );
}

function ActionButton({
  children,
  onClick,
  pending,
  tone = "brand",
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  pending: boolean;
  tone?: "brand" | "danger" | "quiet";
  disabled?: boolean;
}) {
  const cls =
    tone === "brand"
      ? "bg-brand text-on-brand hover:bg-brand-hover"
      : tone === "danger"
        ? "bg-danger/15 text-danger-light hover:bg-danger/25 border border-danger/30"
        : "border-tint/[0.1] text-foreground-secondary hover:bg-tint/[0.05] border";
  return (
    <button
      type="button"
      disabled={pending || disabled}
      onClick={onClick}
      className={`flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-50 sm:text-sm ${cls}`}
    >
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

function ProofStatus({ label, proof }: { label: string; proof?: { url: string; status: string } }) {
  if (!proof) return null;
  const done = proof.status === "success";
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="text-muted">{label}</span>
      <span className="flex items-center gap-2">
        {done ? (
          <ToneTag tone="success">Verified</ToneTag>
        ) : proof.status === "failed" ? (
          <ToneTag tone="danger">Failed</ToneTag>
        ) : (
          <ToneTag tone="warning">In progress</ToneTag>
        )}
        {!done && proof.status !== "failed" && (
          <a href={proof.url} target="_blank" rel="noopener noreferrer" className="text-brand-muted hover:text-brand inline-flex items-center gap-1">
            Continue <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </span>
    </div>
  );
}

function Waiting({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-muted flex items-center gap-2 text-xs">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      <span>{children}</span>
    </p>
  );
}

/** One muted line where a part only the agents know would be, while they're down. */
function Unavailable({ what }: { what: string }) {
  return (
    <p className="text-muted flex items-center gap-2 text-xs">
      <CloudOff className="h-3.5 w-3.5 shrink-0" />
      <span>{what} unavailable while the agents are offline.</span>
    </p>
  );
}

const UTR = /^\d{12}$/;

/** The 12-digit UPI reference (UTR). Optional where the proof can find the payment by amount. */
function UtrInput({ value, onChange, optional }: { value: string; onChange: (v: string) => void; optional?: boolean }) {
  const bad = value !== "" && !UTR.test(value);
  return (
    <div className="space-y-1">
      <input
        type="text"
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 12))}
        placeholder={optional ? "UPI reference (UTR), optional" : "12-digit UPI reference (UTR)"}
        aria-label="UPI reference number"
        className={`${inputBase} h-10 w-full px-3 font-mono text-sm tabular-nums`}
      />
      {bad && <p className="text-danger-light text-xs">A UTR is 12 digits.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 1. bank check

export function BankCheckCard({ trade, role, actions }: StepProps) {
  const failed = trade.buyerPhase === "proof_failed";
  const done = trade.stage !== "bank_check" && !failed;
  return (
    <Card icon={Landmark} title="Buyer's bank check" state={failed ? "failed" : done ? "done" : "active"}>
      <ProofStatus label="Bank check" proof={trade.bankProof} />
      {failed ? (
        <p className="text-danger-light text-xs">The buyer&apos;s bank check didn&apos;t pass, so no insurer was asked. Start a new trade to try again.</p>
      ) : done ? (
        <p className="text-muted text-xs">Passed. Insurers saw only rounded facts, never the balance or account number.</p>
      ) : actions.includes("open_bank_proof") && trade.bankProof ? (
        <div className="space-y-2">
          <p className="text-foreground-secondary text-sm">
            Sign in to your netbanking to verify your account. Your balance and account number stay private.
          </p>
          <a
            href={trade.bankProof.url}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-brand text-on-brand hover:bg-brand-hover inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold"
          >
            Verify my bank <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      ) : (
        <Waiting>Waiting for the buyer to verify their bank.</Waiting>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- 2. quotes and cover

function QuoteRow({ q }: { q: TradeQuote }) {
  const expired = q.expiresAt !== undefined && q.expiresAt * 1000 < Date.now();
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-foreground font-semibold">
          {q.insurerName} <span className="text-muted font-mono font-normal">· {q.ens}</span>
        </span>
        <span className="flex items-center gap-2">
          <span className="text-muted">Group {q.group}</span>
          {q.decision === "quote" ? <ToneTag tone="success">Offered</ToneTag> : <ToneTag tone="danger">Declined</ToneTag>}
        </span>
      </div>
      {q.offers.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full font-mono text-xs tabular-nums">
            <thead className="text-muted text-left">
              <tr>
                <th className="py-1 pr-3 font-medium">Cover</th>
                <th className="py-1 pr-3 font-medium">Fee</th>
                <th className="py-1 pr-3 font-medium">Max share</th>
                <th className="py-1 font-medium">Held from buyer</th>
              </tr>
            </thead>
            <tbody className="text-foreground">
              {q.offers.map((o) => (
                <tr key={o.coverPct}>
                  <td className="py-1 pr-3">{o.coverPct}%</td>
                  <td className="py-1 pr-3">{bpsPct(o.feeBps)}</td>
                  <td className="py-1 pr-3">up to {bpsPct(o.shareBps)}</td>
                  <td className="py-1">{o.lockBps ? bpsPct(o.lockBps) : "none"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-muted text-xs">
        {q.reason}
        {q.signed && (expired ? " · offer expired" : " · signed offer")}
      </p>
    </li>
  );
}

export function QuotesCard({ trade, actions, run, pending, config }: StepProps) {
  if (trade.stage === "bank_check" || (trade.buyerPhase === "proof_failed" && trade.quotes.length === 0)) return null;
  const d = trade.decision;
  const deciding = trade.stage === "quoting";
  const state = d?.outcome === "declined" ? "failed" : d?.outcome === "insured" ? "done" : "active";
  const coverLevels = config?.coverLevels ?? [];

  return (
    <Card icon={ShieldCheck} title="Quotes and cover" state={state}>
      {!trade.agentsOnline ? (
        <Unavailable what="Quotes" />
      ) : trade.quotes.length === 0 ? (
        <Waiting>
          Waiting for insurers to quote{config ? ` (up to ${config.quoteWindowSeconds} seconds)` : ""}.
        </Waiting>
      ) : (
        <ul className="divide-line-subtle divide-y">
          {trade.quotes.map((q) => (
            <QuoteRow key={`${q.account}-${q.sequence}`} q={q} />
          ))}
        </ul>
      )}

      {d && (
        <div
          className={`rounded-xl border p-3 text-xs ${
            d.outcome === "insured" ? "border-success/25 bg-success/[0.06]" : "border-danger/25 bg-danger/[0.06]"
          }`}
        >
          {d.outcome === "insured" ? (
            <>
              <p className="text-foreground font-semibold">
                Covered at {d.coverPct}%{d.weightedFeeBps !== undefined ? ` for a ${bpsPct(d.weightedFeeBps)} fee` : ""}
              </p>
              <p className="text-muted mt-1">
                {d.chosen.map((c) => `${c.insurerName} ${bpsPct(c.shareBps)} at ${bpsPct(c.feeBps)}`).join(" · ")}
              </p>
            </>
          ) : (
            <p className="text-foreground font-semibold">No suitable cover, so your agent declined</p>
          )}
          {d.reason && <p className="text-muted mt-1">{d.reason}</p>}
        </div>
      )}

      {actions.includes("approve_cover") && (
        <div className="space-y-2">
          <p className="text-foreground-secondary text-sm">
            This trade is above your approval limit. Approve to buy the cheapest valid cover and lock the USDC.
          </p>
          <ActionButton pending={pending} onClick={() => void run("Cover approved", { action: "approve_cover" })}>
            Approve cover
          </ActionButton>
        </div>
      )}

      {actions.includes("set_cover") && coverLevels.length > 0 && (
        <div className="space-y-2">
          <p className="text-muted text-xs">
            {deciding ? "Pick a cover level before your agent decides." : "Pick a cover level, then ask your agent to decide again while the quotes are valid."}
          </p>
          <div className="flex flex-wrap gap-2">
            {coverLevels.map((l) => (
              <ActionButton
                key={l}
                tone="quiet"
                pending={pending}
                onClick={() => void run(`Cover level set to ${l}%`, { action: "set_cover", coverPct: l })}
              >
                {l}%
              </ActionButton>
            ))}
            {actions.includes("requote") && (
              <ActionButton pending={pending} onClick={() => void run("Your agent decided again", { action: "requote" })}>
                Decide again
              </ActionButton>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- 3. escrow and UPI payment

export function PaymentCard({ trade, role, actions, run, pending }: StepProps) {
  const [utr, setUtr] = useState("");
  if (trade.decision?.outcome !== "insured") return null;
  const paid = ["paid", "hold_proving", "hold_proven", "claimed", "repaid"].includes(trade.sellerPhase ?? "");
  const closed = ["refunded", "expired", "cancelled"].includes(trade.sellerPhase ?? "");
  const payBy = trade.decision.payBy;
  const utrOk = utr === "" || UTR.test(utr);
  const escrow = trade.chain.value?.escrow;
  // Where the USDC is: the Escrow contract's own status when it can be read.
  const where =
    escrow?.status === "released"
      ? `${formatUsdc(escrow.amountUsdc)} USDC released to the buyer`
      : escrow?.status === "refunded" || escrow?.status === "expired"
        ? `${formatUsdc(escrow.amountUsdc)} USDC returned to the seller`
        : trade.escrowLocked
          ? `${formatUsdc(escrow?.amountUsdc ?? trade.amountUsdc)} USDC held in escrow`
          : trade.policyCreated
            ? "Cover bought. Locking the USDC…"
            : "Buying cover…";

  return (
    <Card icon={Lock} title="Payment" state={paid ? "done" : closed ? "failed" : "active"}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-muted">{where}</span>
        {payBy && !paid && !closed && (
          <span className="text-foreground font-mono">
            Pay within <Countdown targetTimestamp={payBy * 1000} />
          </span>
        )}
      </div>

      {!trade.agentsOnline && !paid && !closed && <Unavailable what="Payment proofs and the UPI QR code" />}
      <ProofStatus label="Buyer's payment" proof={trade.buyerPaymentProof} />
      <ProofStatus label="Seller's bank check" proof={trade.sellerPaymentProof} />

      {trade.buyerSentAt && !paid && !closed && (
        <p className="text-foreground-secondary text-xs">
          The buyer says the payment is sent ({new Date(trade.buyerSentAt).toLocaleTimeString()}).
        </p>
      )}

      {paid && <p className="text-success-light text-xs">Payment confirmed in the seller&apos;s bank. The USDC was released to the buyer.</p>}
      {closed && (
        <p className="text-muted text-xs">
          {trade.sellerPhase === "refunded"
            ? "The payments didn't match, so the USDC and fees went back to the seller."
            : trade.sellerPhase === "expired"
              ? "No payment was confirmed in time, so the USDC and fees went back to the seller."
              : "Cover was cancelled and the fees refunded."}
        </p>
      )}

      {role === "buyer" && actions.includes("buyer_sent") && (
        <div className="space-y-3">
          <h3 className="text-foreground text-lg font-semibold tabular-nums">Pay {formatInr(trade.amountInr)} by UPI</h3>
          {trade.upiUri ? (
            <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
              <QrCode value={trade.upiUri} label="UPI payment QR code" size={180} logoSrc={QR_LOGO_SRC} />
              <div className="space-y-2 text-xs">
                <p className="text-muted">Scan with any UPI app. The amount and the trade ID are filled in.</p>
                <a href={trade.upiUri} className="text-brand-muted hover:text-brand inline-flex items-center gap-1 font-semibold">
                  Open in a UPI app <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          ) : (
            <p className="text-muted text-xs">The seller didn&apos;t add a UPI ID, so there&apos;s no QR code. Pay them as agreed.</p>
          )}
          <p className="text-muted text-xs">
            Pay from the bank account you registered with: the seller&apos;s bank check matches the sender&apos;s name to it.
          </p>
          <ActionButton pending={pending} onClick={() => void run("The seller was told the payment is sent", { action: "buyer_sent" })}>
            I&apos;ve sent the money
          </ActionButton>
        </div>
      )}

      {role === "buyer" && actions.includes("buyer_payment") && trade.buyerPaymentProof?.status !== "success" && (
        <details className="space-y-3 text-xs">
          <summary className="text-muted cursor-pointer">Prove the payment from your own bank instead (uses a verification)</summary>
          <UtrInput value={utr} onChange={setUtr} optional />
          <ActionButton
            pending={pending}
            disabled={!utrOk}
            onClick={() => void run("Payment check started", { action: "buyer_payment", utr: utr || undefined })}
          >
            Prove my payment
          </ActionButton>
        </details>
      )}

      {role === "buyer" && trade.buyerWallet && trade.buyerSentAt && !paid && !closed && (
        <BuyerMarkPaymentStarted tradeId={trade.id} buyerWallet={trade.buyerWallet} />
      )}

      {role === "seller" && actions.includes("seller_payment") && (
        <div className="space-y-2">
          <p className="text-foreground-secondary text-sm">
            Once {formatInr(trade.amountInr)} reaches your account, check it from your netbanking. It counts only if the
            amount matches and the sender&apos;s name matches the buyer&apos;s registered bank account. Then the USDC is released.
          </p>
          <UtrInput value={utr} onChange={setUtr} optional />
          <ActionButton
            pending={pending}
            disabled={!utrOk}
            onClick={() => void run("Bank check started", { action: "seller_payment", utr: utr || undefined })}
          >
            Money received: check my bank
          </ActionButton>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- 4. cover period and claim

export function CoverCard({ trade, role, actions, run, pending }: StepProps) {
  const [utr, setUtr] = useState("");
  const phases = ["paid", "hold_proving", "hold_proven", "claimed", "repaid"];
  if (!phases.includes(trade.sellerPhase ?? "")) return null;
  const endsAt = trade.decision?.endsAt;
  const lock = trade.chain.value?.buyerLock;

  return (
    <Card icon={Banknote} title="Cover and claims" state={trade.claim ? "done" : "active"}>
      {endsAt && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted">{endsAt * 1000 < Date.now() ? "Cover ended" : "Cover ends"}</span>
          <span className="text-foreground font-mono">{new Date(endsAt * 1000).toLocaleString()}</span>
        </div>
      )}
      {lock && lock.lockedUsdc + lock.heldUsdc > 0 && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted">Held from the buyer</span>
          <span className="text-foreground font-mono tabular-nums">{formatUsdc(lock.lockedUsdc + lock.heldUsdc)} USDC</span>
        </div>
      )}
      {!trade.agentsOnline && <Unavailable what={trade.claim ? "Recovery details" : "Reporting a bank hold"} />}
      <ProofStatus label="Bank hold" proof={trade.holdProof} />
      {trade.utrLast4 && <p className="text-muted text-xs">UPI reference ending {trade.utrLast4}</p>}

      {trade.claim && (
        <div className="border-success/25 bg-success/[0.06] space-y-1 rounded-xl border p-3 text-xs">
          <p className="text-foreground font-semibold">Claim paid: {formatUsdc(trade.claim.paidUsdc)} USDC</p>
          {trade.claim.link && (
          <a href={trade.claim.link} target="_blank" rel="noopener noreferrer" className="text-brand-muted hover:text-brand inline-flex items-center gap-1">
            View on HashScan <ExternalLink className="h-3 w-3" />
          </a>
          )}
          <p className="text-muted">If your bank releases the money later, you pay this back.</p>
        </div>
      )}
      {trade.repaid && (
        <p className="text-success-light text-xs">
          Repaid {formatUsdc(trade.repaid.amountUsdc)} USDC on {new Date(trade.repaid.at).toLocaleDateString()}.
        </p>
      )}

      {trade.sellerPhase === "paid" && role === "buyer" && <p className="text-muted text-xs">The USDC is yours. Cover protects the seller until the end date.</p>}

      {role === "seller" && actions.includes("report_hold") && (
        <div className="space-y-2">
          <p className="text-foreground-secondary text-sm">
            Did your bank freeze money because of this payment? Prove the hold with the payment&apos;s UTR and the insurers pay
            up to your cover.
          </p>
          <UtrInput value={utr} onChange={setUtr} />
          <ActionButton
            tone="danger"
            pending={pending}
            disabled={!UTR.test(utr)}
            onClick={() => void run("Hold check started", { action: "report_hold", utr })}
          >
            Report a bank hold
          </ActionButton>
        </div>
      )}
      {trade.sellerPhase === "hold_proving" && <Waiting>Checking the bank hold…</Waiting>}
      {role === "seller" && actions.includes("retry_claim") && (
        <div className="space-y-2">
          <p className="text-warning-light flex items-start gap-2 text-xs">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            The hold is confirmed but the payout hasn&apos;t gone through. The activity log below says why.
          </p>
          <ActionButton pending={pending} onClick={() => void run("Payout requested", { action: "retry_claim" })}>
            Retry payout
          </ActionButton>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- 5. recovery

export function RecoveryCard({ trade, role, actions, run, pending }: StepProps) {
  const [approvedBy, setApprovedBy] = useState("");
  const r = trade.recovery;
  if (!r) return null;
  const deadline = new Date(r.replyDeadline);

  return (
    <Card icon={ScrollText} title="Recovery" state={r.phase === "repaid" ? "done" : "active"}>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <span className="text-muted">Case</span>
        <span className="text-foreground text-right first-letter:uppercase">{r.phase.replace(/_/g, " ")}</span>
        <span className="text-muted">Reply to the bank by</span>
        <span className="text-foreground text-right">{deadline.toLocaleDateString()}</span>
        <span className="text-muted">Re-check the hold on</span>
        <span className="text-foreground text-right">{r.reminders.join(", ") || "None scheduled"}</span>
      </div>
      <div className="text-muted flex items-center gap-2 text-xs">
        <span>Evidence pack</span>
        <CopyField value={r.packHash} />
      </div>
      {r.letterReady && role === "seller" && <SellerLetter tradeId={trade.id} />}
      {r.rechecks.length > 0 && (
        <ul className="space-y-1 text-xs">
          {r.rechecks.map((c) => (
            <li key={c.proofId} className="text-muted flex justify-between">
              <span>Re-check {new Date(c.startedAt).toLocaleDateString()}</span>
              <span>{c.outcome ?? c.status}</span>
            </li>
          ))}
        </ul>
      )}
      {r.writeOff && <p className="text-muted text-xs">{r.writeOff.note}</p>}

      {role === "seller" && (
        <div className="flex flex-wrap gap-2">
          {actions.includes("recheck_hold") && (
            <ActionButton tone="quiet" pending={pending} onClick={() => void run("Hold re-check started", { action: "recheck_hold" })}>
              Re-check the hold
            </ActionButton>
          )}
          {actions.includes("repay") && (
            <ActionButton pending={pending} onClick={() => void run("Repayment sent", { action: "repay" })}>
              Repay {trade.claim ? `${formatUsdc(trade.claim.paidUsdc)} USDC` : ""}
            </ActionButton>
          )}
        </div>
      )}
      {actions.includes("write_off") && role === "seller" && (
        <div className="border-tint/[0.08] space-y-2 rounded-xl border p-3">
          <p className="text-muted text-xs">
            Team only: if the money was returned to a fraud victim, approve a write-off. The contract owner then confirms
            it.
          </p>
          <input
            value={approvedBy}
            onChange={(e) => setApprovedBy(e.target.value)}
            placeholder="Your name"
            className={`${inputBase} h-10 w-full px-3 text-sm`}
          />
          <ActionButton
            tone="danger"
            pending={pending}
            disabled={approvedBy.trim().length === 0}
            onClick={() => void run("Write-off proposed", { action: "write_off", approvedBy: approvedBy.trim() })}
          >
            Approve write-off
          </ActionButton>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- timeline

export function TimelineCard({ trade }: { trade: TradeDetail }) {
  if (!trade.agentsOnline) {
    return (
      <section className="border-tint/[0.08] bg-surface space-y-3 rounded-2xl border p-4 sm:p-6">
        <h2 className="text-foreground text-sm font-semibold">Activity</h2>
        <Unavailable what="Activity" />
      </section>
    );
  }
  if (trade.timeline.length === 0) return null;
  return (
    <section className="border-tint/[0.08] bg-surface space-y-3 rounded-2xl border p-4 sm:p-6">
      <h2 className="text-foreground text-sm font-semibold">Activity</h2>
      <ol className="space-y-2">
        {[...trade.timeline].reverse().map((e, i) => (
          <li key={`${e.at}-${i}`} className="grid grid-cols-[auto_auto_1fr] gap-x-3 text-xs">
            <span className="text-subtle font-mono tabular-nums">{new Date(e.at).toLocaleTimeString()}</span>
            <span className="text-brand-muted w-14 font-medium">{e.who}</span>
            <span className="text-foreground-secondary">{e.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
