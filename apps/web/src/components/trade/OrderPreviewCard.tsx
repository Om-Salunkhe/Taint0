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
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  ChevronRight,
  Coins,
  Landmark,
  Lock,
  ShieldCheck,
  Timer,
  Wallet,
} from "lucide-react";
import { underwriterTier } from "@/lib/pricing/cover";
import { BrandLogo } from "@/components/shared/BrandLogo";
import { formatCrypto, type JumpTarget } from "./create/formParts";
import { useOrderQuote } from "./create/useOrderQuote";
import { useTradeConfig } from "./create/TradeConfigContext";

export interface OrderPreviewCardProps {
  onJumpTo?: (target: JumpTarget) => void;
}

const EASE = [0.22, 1, 0.36, 1] as const;
const SPRING = { type: "spring", stiffness: 400, damping: 32 } as const;

const cardVariants: Variants = {
  hidden: { opacity: 0, y: 16, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.6,
      ease: EASE,
      delayChildren: 0.12,
      staggerChildren: 0.06,
    },
  },
};

const itemVariants: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.55, ease: EASE } },
};

const perforationVariants: Variants = {
  hidden: { opacity: 0, scaleX: 0 },
  visible: {
    opacity: 1,
    scaleX: 1,
    transition: { duration: 0.8, ease: EASE },
  },
};

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  from?: number;
  className?: string;
}

function AnimatedNumber({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  from,
  className,
}: AnimatedNumberProps) {
  const reduce = useReducedMotion();

  const formatter = useMemo(
    () =>
      new Intl.NumberFormat("en-IN", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }),
    [decimals],
  );

  const mv = useMotionValue(reduce ? value : from ?? value);

  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, { duration: 0.65, ease: EASE });
    return () => controls.stop();
  }, [mv, value, reduce]);

  const text = useTransform(
    mv,
    (v) => `${prefix}${formatter.format(v)}${suffix}`,
  );

  return <motion.span className={className}>{text}</motion.span>;
}

function Swap({
  id,
  className = "",
  children,
}: {
  id: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={id}
        initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
        transition={{ duration: 0.22, ease: EASE }}
        className={`inline-flex items-center ${className}`}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

function DottedBar({ className = "h-4 w-24" }: { className?: string }) {
  return (
    <span
      className={`inline-block rounded-sm opacity-60 ${className}`}
      style={{
        backgroundImage:
          "radial-gradient(color-mix(in srgb, var(--color-foreground) 24%, transparent) 1px, transparent 1px)",
        backgroundSize: "5px 5px",
      }}
    />
  );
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
      transition={{ delay: 0.55, duration: 0.5, ease: EASE }}
      style={{ transformOrigin: origin[pos] }}
      className={`border-brand pointer-events-none absolute h-3.5 w-3.5 transition-[width,height] duration-300 group-hover:h-5 group-hover:w-5 ${map[pos]}`}
    />
  );
}

function DetailRow({
  icon,
  label,
  onClick,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <motion.button
      variants={itemVariants}
      type="button"
      onClick={onClick}
      className="group hover:bg-tint/[0.04] -mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-xl px-2 py-2 text-left transition-colors sm:py-2.5"
    >
      <span className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        <span className="border-tint/[0.08] bg-tint/[0.04] text-brand-muted flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-transform duration-300 group-hover:scale-110 sm:h-8 sm:w-8">
          {icon}
        </span>
        <span className="text-muted truncate text-xs sm:text-sm">{label}</span>
      </span>
      <span className="text-foreground flex shrink-0 items-center gap-1 text-xs font-medium sm:gap-1.5 sm:text-sm">
        {children}
        <ChevronRight className="text-subtle group-hover:text-muted h-3.5 w-3.5 transition-all group-hover:translate-x-0.5" />
      </span>
    </motion.button>
  );
}

export function OrderPreviewCard({ onJumpTo }: OrderPreviewCardProps) {
  const order = useOrderQuote();
  const config = useTradeConfig();

  const { side, rate, token: tokenSymbol } = order;
  const sell = order.side === "sell" ? order : null;
  const upiId = sell?.upiId ?? "";

  const network = config.network;
  const payoutSlaLabel = config.protocolMeta.payoutSlaLabel;
  const coverWindowOption = sell
    ? config.coverWindows.find((w) => w.value === sell.coverWindow)
    : undefined;

  // Seller thinks in crypto, buyer in fiat: each sees their own currency first.
  const crypto = {
    decimals: 2,
    suffix: ` ${tokenSymbol}`,
    value: order.cryptoAmount,
  };
  const fiat = {
    decimals: 0,
    suffix: "",
    value: order.side === "sell" ? order.quote.receiveInr : order.fiatAmount,
  };
  const primary =
    order.side === "sell"
      ? { ...crypto, prefix: "" }
      : { ...fiat, prefix: "₹" };
  const secondary =
    order.side === "sell"
      ? { ...fiat, prefix: "≈ ₹" }
      : { ...crypto, prefix: "≈ " };

  const hasAmount = primary.value > 0;
  const SideIcon = side === "sell" ? ArrowUpRight : ArrowDownLeft;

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
          className="from-brand via-brand-deep to-brand-darker text-on-brand relative overflow-hidden bg-gradient-to-br px-5 pt-5 pb-12 sm:px-6 sm:pt-6 sm:pb-14"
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

          <div className="relative flex items-start justify-between gap-2 sm:gap-3">
            <div className="space-y-1.5 sm:space-y-2">
              <span className="bg-on-brand/15 inline-flex items-center rounded-full py-1 pr-3 pl-1.5 text-xs font-semibold backdrop-blur-sm">
                <Swap id={side} className="gap-1.5">
                  <span className="bg-on-brand/20 flex h-4 w-4 items-center justify-center rounded-full sm:h-5 sm:w-5">
                    <SideIcon className="h-3 w-3" />
                  </span>
                  <span>{side === "sell" ? "Sell order" : "Buy order"}</span>
                </Swap>
              </span>
              <div className="text-on-brand/85 flex items-center gap-1.5 text-xs">
                <span className="bg-on-brand/20 flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold">
                  {network.symbol}
                </span>
                <span>{network.name}</span>
              </div>
            </div>

            <Swap
              id={coverWindowOption ? `w-${coverWindowOption.badge}` : side}
            >
              <span className="bg-on-brand/15 text-on-brand rounded-full px-2.5 py-0.5 text-xs font-medium backdrop-blur-sm sm:px-3 sm:py-1">
                {coverWindowOption
                  ? `Window · ${coverWindowOption.badge}`
                  : "Seller sets cover"}
              </span>
            </Swap>
          </div>
        </motion.div>

        <motion.div
          variants={itemVariants}
          className="relative z-10 -mt-8 px-4 sm:-mt-9 sm:px-5"
        >
          <motion.button
            type="button"
            onClick={() => onJumpTo?.("amount")}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.985 }}
            transition={SPRING}
            className="group border-tint/[0.1] bg-surface hover:border-brand/40 relative block w-full rounded-2xl border p-4 text-left transition-colors sm:p-5"
          >
            <Corner pos="tl" />
            <Corner pos="tr" />
            <Corner pos="bl" />
            <Corner pos="br" />

            <div className="flex items-center justify-between gap-2">
              <span className="text-brand-muted text-[10px] font-semibold tracking-[0.12em] uppercase sm:text-[11px] sm:tracking-[0.14em]">
                <Swap id={side}>
                  {side === "sell"
                    ? "Seller wants to protect"
                    : "Buyer wants to settle"}
                </Swap>
              </span>

              <Swap id={hasAmount ? `t-${tokenSymbol}` : "empty"}>
                {hasAmount ? (
                  <span className="bg-success/10 text-success-light inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium">
                    <span className="bg-success-light flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-bold text-black/70">
                      ₮
                    </span>
                    {tokenSymbol}
                  </span>
                ) : (
                  <DottedBar className="h-4 w-14 sm:w-16" />
                )}
              </Swap>
            </div>

            <div className="mt-2.5 sm:mt-3">
              <Swap id={hasAmount ? "filled" : "empty"}>
                {hasAmount ? (
                  <span className="text-foreground text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">
                    <AnimatedNumber
                      key={side}
                      value={primary.value}
                      decimals={primary.decimals}
                      prefix={primary.prefix}
                      suffix={primary.suffix}
                      from={0}
                    />
                  </span>
                ) : (
                  <DottedBar className="h-8 w-36 sm:h-9 sm:w-44" />
                )}
              </Swap>
            </div>

            <div className="text-muted mt-2.5 font-mono text-xs tabular-nums sm:mt-3">
              <Swap
                id={hasAmount ? "filled" : "empty"}
                className="w-full justify-between"
              >
                {hasAmount ? (
                  <>
                    <span>
                      <AnimatedNumber
                        key={side}
                        value={secondary.value}
                        decimals={secondary.decimals}
                        prefix={secondary.prefix}
                        suffix={secondary.suffix}
                        from={0}
                      />
                    </span>
                    <span className="text-foreground-muted">
                      <AnimatedNumber value={rate} decimals={2} prefix="@ ₹" />
                    </span>
                  </>
                ) : (
                  <>
                    <DottedBar className="h-3.5 w-20 sm:w-24" />
                    <DottedBar className="h-3.5 w-14 sm:w-16" />
                  </>
                )}
              </Swap>
            </div>
          </motion.button>
        </motion.div>

        <div className="px-5 pt-3 sm:px-6 sm:pt-4">
          <DetailRow
            icon={<Calendar className="h-4 w-4" />}
            label="Cover period"
            onClick={() => onJumpTo?.(sell ? "window" : "amount")}
          >
            <Swap
              id={sell ? `w-${sell.coverWindow}` : "buy"}
              className="gap-1.5"
            >
              {sell && coverWindowOption ? (
                <>
                  <span>{coverWindowOption.label}</span>
                  <span className="bg-tint/[0.08] text-foreground-muted rounded px-1.5 py-0.5 font-mono text-[11px] font-normal">
                    {sell.quote.premiumPct}%
                  </span>
                </>
              ) : (
                <span className="text-foreground-secondary text-xs">
                  Set by seller
                </span>
              )}
            </Swap>
          </DetailRow>

          {sell && (
            <>
              <DetailRow
                icon={<Landmark className="h-4 w-4" />}
                label="Underwriter"
                onClick={() => onJumpTo?.("underwriter")}
              >
                <Swap id={`u-${sell.underwriter}`}>
                  {underwriterTier(config.pricing, sell.underwriter)?.name ??
                    sell.underwriter}
                </Swap>
              </DetailRow>
              <DetailRow
                icon={<Coins className="h-4 w-4" />}
                label={
                  sell.premiumSource === "deduct"
                    ? "Premium · deducted"
                    : "Premium · from wallet"
                }
                onClick={() => onJumpTo?.("underwriter")}
              >
                <span className="font-mono text-xs tabular-nums">
                  {formatCrypto(sell.quote.premiumCrypto)} {tokenSymbol}
                </span>
              </DetailRow>
            </>
          )}
        </div>

        <motion.div
          variants={perforationVariants}
          className="relative my-3 sm:my-4"
        >
          <span className="border-tint/[0.1] bg-canvas absolute -top-3 -left-3 h-6 w-6 rounded-full border" />
          <span className="border-tint/[0.1] bg-canvas absolute -top-3 -right-3 h-6 w-6 rounded-full border" />
          <div className="border-tint/[0.12] mx-5 border-t border-dashed sm:mx-6" />
        </motion.div>

        <div className="px-5 pb-2 sm:px-6">
          <motion.div
            variants={itemVariants}
            className="text-brand-muted flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.12em] uppercase sm:text-[11px] sm:tracking-[0.14em]"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Protected by</span>
          </motion.div>

          <div className="mt-1.5 sm:mt-2">
            <DetailRow
              icon={<Wallet className="h-4 w-4" />}
              label={side === "buy" ? "Pay INR to" : "UPI payout to"}
              onClick={() => onJumpTo?.(sell ? "upi" : "amount")}
            >
              <Swap id={upiId ? `upi-${upiId}` : side}>
                {side === "buy" ? (
                  <span className="text-foreground-secondary text-xs">
                    Seller&apos;s UPI QR, after match
                  </span>
                ) : upiId ? (
                  <span className="max-w-[130px] truncate font-mono text-xs sm:max-w-[160px]">
                    {upiId}
                  </span>
                ) : (
                  <DottedBar className="h-4 w-24 sm:w-28" />
                )}
              </Swap>
            </DetailRow>

            <DetailRow
              icon={<ShieldCheck className="h-4 w-4" />}
              label="Buyer verification"
              onClick={() => onJumpTo?.("amount")}
            >
              <span className="text-foreground-secondary text-xs">
                Private bank check
              </span>
            </DetailRow>

            <DetailRow
              icon={<Timer className="h-4 w-4" />}
              label="Lien payout SLA"
              onClick={() => onJumpTo?.("amount")}
            >
              <Swap id={hasAmount ? `sla-${payoutSlaLabel}` : "empty"}>
                {hasAmount ? (
                  <span className="text-success-light flex items-center gap-1.5">
                    <span className="relative flex h-1.5 w-1.5">
                      <span className="bg-success-light absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" />
                      <span className="bg-success-light relative inline-flex h-1.5 w-1.5 rounded-full" />
                    </span>
                    <span>{payoutSlaLabel}</span>
                  </span>
                ) : (
                  <DottedBar className="h-4 w-16 sm:w-20" />
                )}
              </Swap>
            </DetailRow>
          </div>
        </div>

        <motion.div
          variants={itemVariants}
          className="border-tint/[0.06] bg-tint/[0.02] text-subtle mt-2 flex items-center justify-center gap-2 border-t px-5 py-3 text-xs sm:mt-3 sm:px-6 sm:py-4"
        >
          <span>Powered by Taint Zero</span>
          <BrandLogo className="h-3.5 w-auto object-contain opacity-60 sm:h-4" />
        </motion.div>
      </motion.aside>
    </MotionConfig>
  );
}
