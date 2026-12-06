import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, ExternalLink, Loader2, Smartphone, Timer } from "lucide-react";
import type { TradeDetail } from "@taintzero/types";
import { Countdown } from "@/components/shared/Countdown";
import { CopyField } from "@/components/shared/CopyField";
import { QR_LOGO_SRC, QrCode } from "@/components/shared/QrCode";
import { EASE, formatInr } from "@/components/trade/create/formParts";
import type { RunAction } from "./TradeRoomView";
import { parseUpi } from "./tradeView";

/** True on phones and tablets, where a upi:// link opens a UPI app. Desktop browsers can't open one. */
function useTouch(): boolean {
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(window.matchMedia("(pointer: coarse)").matches), []);
  return touch;
}

/** The buyer's payment: a full-width QR that opens their UPI app, and what it pays, underneath. */
export function PaymentPanel({
  trade,
  canMarkSent,
  run,
  pending,
}: {
  trade: TradeDetail;
  canMarkSent: boolean;
  run: RunAction;
  pending: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const touch = useTouch();
  const uri = trade.upiUri;
  const upi = uri ? parseUpi(uri) : {};
  const sent = Boolean(trade.buyerSentAt);
  const deadline = trade.chain.value?.escrow?.deadline || trade.decision?.payBy;

  return (
    <motion.section
      aria-label="Pay by UPI"
      initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, y: -8 }}
      transition={{ duration: 0.45, ease: EASE }}
      className="border-brand/30 bg-surface overflow-hidden rounded-3xl border shadow-[0_0_0_4px_var(--color-brand-wash)]"
    >
      <div className="flex items-center justify-between gap-3 px-5 pt-5">
        <h2 className="text-foreground text-sm font-semibold">Pay by UPI</h2>
        {deadline ? (
          <span className="text-foreground-secondary flex items-center gap-1.5 font-mono text-xs tabular-nums">
            <Timer className="h-3.5 w-3.5" />
            <Countdown targetTimestamp={deadline * 1000} warnUnderSeconds={300} />
          </span>
        ) : null}
      </div>

      <div className="p-5">
        {uri ? (
          <motion.a
            href={uri}
            aria-label={`Open ${formatInr(trade.amountInr)} payment in a UPI app`}
            initial={reduceMotion ? false : { opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, ease: EASE, delay: 0.1 }}
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.97 }}
            className="group focus-visible:ring-brand relative block rounded-2xl focus-visible:ring-2 focus-visible:outline-none"
          >
            <QrCode value={uri} label="UPI payment QR code" logoSrc={QR_LOGO_SRC} className={`transition-opacity ${sent ? "opacity-30" : ""}`} />
            <AnimatePresence>
              {sent ? (
                <motion.span
                  key="sent"
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ type: "spring", stiffness: 380, damping: 24 }}
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2"
                >
                  <CheckCircle2 className="text-success h-14 w-14 drop-shadow" />
                  <span className="rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-white">Payment sent</span>
                </motion.span>
              ) : (
                <span
                  key="hint"
                  className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto flex w-fit items-center gap-1.5 rounded-full bg-black/75 px-3 py-1.5 text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100"
                >
                  <ExternalLink className="h-3 w-3" /> Open in UPI app
                </span>
              )}
            </AnimatePresence>
          </motion.a>
        ) : (
          <p className="text-muted rounded-2xl border border-dashed border-tint/[0.12] p-6 text-center text-xs">
            No UPI ID on this trade, so there&apos;s no QR code. Pay the seller as agreed.
          </p>
        )}

        {uri && (
          <p className="text-muted mt-3 flex items-center justify-center gap-1.5 text-[11px]">
            <Smartphone className="h-3.5 w-3.5" />
            {touch ? "Tap the code to open your UPI app" : "Scan with your phone's UPI app"}
          </p>
        )}
      </div>

      <motion.dl
        initial="hidden"
        animate="show"
        variants={{ hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.2 } } }}
        className="border-tint/[0.06] bg-surface-inset/40 divide-line-subtle divide-y border-t px-5"
      >
        <Detail label="Amount">
          <span className="text-foreground font-mono text-lg font-semibold tabular-nums">{formatInr(trade.amountInr)}</span>
        </Detail>
        {upi.name && <Detail label="Pay to">{upi.name}</Detail>}
        {upi.vpa && (
          <Detail label="UPI ID">
            <CopyField value={upi.vpa} label="UPI ID" className="!border-0 !bg-transparent !px-0" />
          </Detail>
        )}
        {upi.note && (
          <Detail label="Note">
            <span className="font-mono">{upi.note}</span>
          </Detail>
        )}
      </motion.dl>

      <div className="space-y-3 p-5">
        {canMarkSent && !sent ? (
          <motion.button
            type="button"
            disabled={pending}
            whileTap={{ scale: 0.985 }}
            onClick={() => void run("The seller was told the payment is sent", { action: "buyer_sent" })}
            className="bg-brand text-on-brand hover:bg-brand-hover flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            I&apos;ve sent the money
          </motion.button>
        ) : sent ? (
          <p className="text-foreground-secondary flex items-center gap-2 text-xs">
            <Loader2 className="text-brand h-3.5 w-3.5 animate-spin" />
            Sent {new Date(trade.buyerSentAt!).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Waiting for the
            seller&apos;s bank check.
          </p>
        ) : null}
        {uri && touch && (
          <a
            href={uri}
            className="border-tint/[0.1] text-foreground-secondary hover:bg-tint/[0.05] flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors"
          >
            Open in UPI app <ExternalLink className="h-3 w-3" />
          </a>
        )}
        <p className="text-subtle text-center text-[11px]">Pay from the bank account you verified: the sender name must match.</p>
      </div>
    </motion.section>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <motion.div
      variants={{ hidden: { opacity: 0, y: 6 }, show: { opacity: 1, y: 0, transition: { duration: 0.3, ease: EASE } } }}
      className="flex items-center justify-between gap-3 py-2.5 text-xs"
    >
      <dt className="text-muted">{label}</dt>
      <dd className="text-foreground min-w-0 truncate text-right">{children}</dd>
    </motion.div>
  );
}
