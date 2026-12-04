"use client";

import React, { useEffect, useMemo } from "react";
import {
  AnimatePresence,
  MotionConfig,
  animate,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type Variants,
} from "framer-motion";
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  Lock,
  ShieldCheck,
  UserCheck,
  Wallet,
} from "lucide-react";
import type { ClaimRecord, PolicyRecord, TradeRecord } from "@taintzero/types";
import { BrandLogo } from "@/components/shared/BrandLogo";
import { CopyField } from "@/components/shared/CopyField";
import { Countdown } from "@/components/shared/Countdown";

export interface TradeStatusTicketCardProps {
  trade: TradeRecord;
  policy: PolicyRecord | null;
  claim: ClaimRecord | null;
  isBuyerRole: boolean;
  onOpenReceipt: () => void;
}

const EASE = [0.22, 1, 0.36, 1] as const;

const cardVariants: Variants = {
  hidden: { opacity: 0, y: 16, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.55,
      ease: EASE,
      delayChildren: 0.1,
      staggerChildren: 0.05,
    },
  },
};

const itemVariants: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
};

const perforationVariants: Variants = {
  hidden: { opacity: 0, scaleX: 0 },
  visible: {
    opacity: 1,
    scaleX: 1,
    transition: { duration: 0.7, ease: EASE },
  },
};

function AnimatedInr({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const formatter = useMemo(
    () => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }),
    [],
  );
  const mv = useMotionValue(reduce ? value : 0);

  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, { duration: 0.6, ease: EASE });
    return () => controls.stop();
  }, [mv, value, reduce]);

  const text = useTransform(mv, (v) => `₹${formatter.format(v)}`);
  return <motion.span>{text}</motion.span>;
}

function Corner({ pos }: { pos: "tl" | "tr" | "bl" | "br" }) {
  const map = {
    tl: "-top-px -left-px rounded-tl-lg border-t-2 border-l-2",
    tr: "-top-px -right-px rounded-tr-lg border-t-2 border-r-2",
    bl: "-bottom-px -left-px rounded-bl-lg border-b-2 border-l-2",
    br: "-bottom-px -right-px rounded-br-lg border-b-2 border-r-2",
  } as const;
  const origin = {
    tl: "top left",
    tr: "top right",
    bl: "bottom left",
    br: "bottom right",
  } as const;

  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.3 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 0.45, duration: 0.45, ease: EASE }}
      style={{ transformOrigin: origin[pos] }}
      className={`border-brand pointer-events-none absolute h-3.5 w-3.5 ${map[pos]}`}
    />
  );
}

function DetailRow({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      variants={itemVariants}
      className="flex items-center justify-between gap-3 py-2.5"
    >
      <span className="flex items-center gap-3">
        <span className="border-tint/[0.08] bg-tint/[0.04] text-brand-muted flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
          {icon}
        </span>
        <span className="text-muted text-xs sm:text-sm">{label}</span>
      </span>
      <span className="text-foreground text-right text-xs font-medium sm:text-sm">
        {children}
      </span>
    </motion.div>
  );
}

export function TradeStatusTicketCard({
  trade,
  policy,
  claim,
  isBuyerRole,
  onOpenReceipt,
}: TradeStatusTicketCardProps) {
  const glowX = useSpring(100, { stiffness: 120, damping: 20 });
  const glowY = useSpring(0, { stiffness: 120, damping: 20 });
  const glow = useMotionTemplate`radial-gradient(120% 90% at ${glowX}% ${glowY}%, rgb(255 255 255 / 0.18) 0%, transparent 55%)`;

  const handleHeaderMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    glowX.set(((e.clientX - rect.left) / rect.width) * 100);
    glowY.set(((e.clientY - rect.top) / rect.height) * 100);
  };

  const handleHeaderLeave = () => {
    glowX.set(100);
    glowY.set(0);
  };

  const windowLabel =
    trade.coverWindow === "10m"
      ? "10 minutes"
      : trade.coverWindow === "30d"
        ? "30 days"
        : "90 days";

  const escrowLabel = claim
    ? "Payout settled"
    : trade.usdtReleased
      ? "Released to buyer"
      : policy?.collateral === "Locked"
        ? "Locked in escrow"
        : trade.status === "Blocked" || trade.status === "Cancelled"
          ? "Declined"
          : "Awaiting lock";

  const escrowDotClass = claim
    ? "bg-success-light"
    : trade.usdtReleased
      ? "bg-success-light"
      : policy?.collateral === "Locked"
        ? "bg-brand animate-pulse"
        : trade.status === "Blocked" || trade.status === "Cancelled"
          ? "bg-danger-light"
          : "bg-warning-light";

  return (
    <MotionConfig reducedMotion="user">
      <motion.aside
        variants={cardVariants}
        initial="hidden"
        animate="visible"
        className="border-tint/[0.1] bg-canvas overflow-hidden rounded-3xl border shadow-xl shadow-black/20"
      >
        <motion.div
          variants={itemVariants}
          onPointerMove={handleHeaderMove}
          onPointerLeave={handleHeaderLeave}
          className="from-brand via-brand-deep to-brand-darker text-on-brand relative overflow-hidden bg-gradient-to-br px-6 pt-6 pb-14"
        >
          <motion.div
            className="pointer-events-none absolute inset-0"
            style={{ backgroundImage: glow }}
          />
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.12]"
            style={{
              backgroundImage:
                "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
              backgroundSize: "28px 28px",
              maskImage: "linear-gradient(to bottom, black, transparent 90%)",
              WebkitMaskImage:
                "linear-gradient(to bottom, black, transparent 90%)",
            }}
          />

          <div className="relative flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <span className="bg-on-brand/15 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold backdrop-blur-sm">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Freeze Shield</span>
              </span>
              <p className="text-on-brand/80 font-mono text-xs">{trade.id}</p>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={trade.status}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
                className="bg-on-brand/15 text-on-brand rounded-full px-3 py-1 text-xs font-medium backdrop-blur-sm"
              >
                {trade.status}
              </motion.span>
            </AnimatePresence>
          </div>
        </motion.div>

        <motion.div
          variants={itemVariants}
          className="relative z-10 -mt-9 px-5"
        >
          <div className="border-tint/[0.1] bg-surface relative rounded-2xl border p-5">
            <Corner pos="tl" />
            <Corner pos="tr" />
            <Corner pos="bl" />
            <Corner pos="br" />

            <div className="flex items-center justify-between gap-2">
              <span className="text-brand-muted text-[11px] font-semibold tracking-[0.14em] uppercase">
                Protected trade value
              </span>
              <span className="bg-success/10 text-success-light inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium">
                <span className="bg-success-light flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-bold text-black/70">
                  ₮
                </span>
                {trade.tokenSymbol}
              </span>
            </div>

            <div className="text-foreground mt-3 text-4xl font-semibold tracking-tight tabular-nums">
              <AnimatedInr value={trade.amountInr} />
            </div>

            <div className="text-muted mt-3 flex items-center justify-between font-mono text-xs tabular-nums">
              <span>
                {trade.amountUsdt} {trade.tokenSymbol}
              </span>
              <span className="text-foreground-muted">
                @ ₹{trade.rate.toFixed(2)}
              </span>
            </div>
          </div>
        </motion.div>

        <div className="px-6 pt-4">
          <DetailRow icon={<Lock className="h-4 w-4" />} label="Escrow">
            <span className="inline-flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${escrowDotClass}`} />
              <span>{escrowLabel}</span>
            </span>
          </DetailRow>

          <DetailRow
            icon={<Calendar className="h-4 w-4" />}
            label="Cover period"
          >
            {policy && policy.status === "Active" ? (
              <Countdown targetTimestamp={policy.expiresAt} />
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span>{windowLabel}</span>
                <span className="bg-tint/[0.08] text-foreground-muted rounded px-1.5 py-0.5 font-mono text-[11px] font-normal">
                  {trade.coverWindow}
                </span>
              </span>
            )}
          </DetailRow>
        </div>

        <motion.div variants={perforationVariants} className="relative my-4">
          <span className="border-tint/[0.1] bg-canvas absolute -top-3 -left-3 h-6 w-6 rounded-full border" />
          <span className="border-tint/[0.1] bg-canvas absolute -top-3 -right-3 h-6 w-6 rounded-full border" />
          <div className="border-tint/[0.12] mx-6 border-t border-dashed" />
        </motion.div>

        <div className="px-6 pb-3">
          <motion.div
            variants={itemVariants}
            className="text-brand-muted mb-1 flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] uppercase"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Trade details
          </motion.div>

          <DetailRow
            icon={<UserCheck className="h-4 w-4" />}
            label={isBuyerRole ? "Seller" : "Buyer"}
          >
            <span>{isBuyerRole ? trade.sellerName : trade.buyer}</span>
          </DetailRow>

          <DetailRow icon={<Wallet className="h-4 w-4" />} label="UPI payout">
            <span className="font-mono text-xs">{trade.upiId}</span>
          </DetailRow>

          {trade.quoteFeeInr !== undefined && (
            <DetailRow
              icon={<ShieldCheck className="h-4 w-4" />}
              label="Cover fee"
            >
              <span className="font-mono tabular-nums">
                ₹{trade.quoteFeeInr.toLocaleString("en-IN")} (
                {trade.quoteFeePct}%)
              </span>
            </DetailRow>
          )}

          {claim && (
            <DetailRow
              icon={<AlertTriangle className="text-warning-light h-4 w-4" />}
              label="Hold reference"
            >
              <CopyField value={claim.holdId} />
            </DetailRow>
          )}
        </div>

        <motion.div
          variants={itemVariants}
          className="border-tint/[0.06] bg-tint/[0.02] flex items-center justify-between border-t px-6 py-4 text-xs"
        >
          <div className="text-subtle flex items-center gap-2">
            <span>Taint Zero</span>
            <BrandLogo className="h-3.5 w-auto object-contain opacity-60" />
          </div>

          {(policy ?? claim) ? (
            <button
              type="button"
              onClick={onOpenReceipt}
              className="text-brand-muted hover:text-brand-soft inline-flex items-center gap-1 font-medium transition-colors"
            >
              <span>View receipt</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          ) : (
            <span className="text-muted font-mono text-[11px]">
              {trade.upiReference}
            </span>
          )}
        </motion.div>
      </motion.aside>
    </MotionConfig>
  );
}
