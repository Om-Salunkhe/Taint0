"use client";

import React, { useRef, useState } from "react";
import {
  motion,
  useScroll,
  useSpring,
  useTransform,
  useVelocity,
} from "framer-motion";
import { useTextScramble } from "@/hooks/useTextScramble";

interface StepData {
  num: string;
  title: string;
  serviceBadge: string;
  serviceName: string;
  diagram: React.ReactNode;
}

function ZkTLSIsoDiagram() {
  return (
    <svg viewBox="0 0 460 300" className="h-full w-full" fill="none">
      <line
        x1="40"
        y1="210"
        x2="230"
        y2="100"
        stroke="var(--color-line)"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <line
        x1="230"
        y1="100"
        x2="420"
        y2="210"
        stroke="var(--color-line)"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <line
        x1="230"
        y1="100"
        x2="230"
        y2="280"
        stroke="var(--color-line)"
        strokeWidth="1"
        strokeDasharray="3 3"
      />

      <polygon
        points="120,130 190,90 260,130 190,170"
        stroke="var(--color-line)"
        strokeWidth="1"
        fill="var(--color-surface-inset)"
      />
      <polygon
        points="120,130 120,180 190,220 190,170"
        stroke="var(--color-line)"
        strokeWidth="1"
        fill="var(--color-surface-inset)"
      />
      <polygon
        points="260,130 260,180 190,220 190,170"
        stroke="var(--color-line)"
        strokeWidth="1"
        fill="var(--color-surface-inset)"
      />

      <polygon
        points="170,100 240,60 310,100 240,140"
        stroke="var(--color-brand)"
        strokeWidth="1.5"
        fill="var(--color-brand-wash)"
      />
      <polygon
        points="170,100 170,160 240,200 240,140"
        stroke="var(--color-brand)"
        strokeWidth="1.5"
        fill="var(--color-brand-wash)"
      />
      <polygon
        points="310,100 310,160 240,200 240,140"
        stroke="var(--color-accent)"
        strokeWidth="1.5"
        fill="var(--color-accent-wash)"
      />

      <polygon
        points="170,100 195,85 195,115 170,130"
        stroke="var(--color-brand-muted)"
        strokeWidth="1.2"
        fill="var(--color-accent)"
      />

      <rect
        x="135"
        y="160"
        width="46"
        height="16"
        fill="var(--color-surface-inset)"
        stroke="var(--color-brand)"
        strokeWidth="0.8"
      />
      <text
        x="158"
        y="171"
        fill="var(--color-brand-soft)"
        fontSize="8"
        fontFamily="var(--font-mono)"
        textAnchor="middle"
      >
        zkTLS.v2
      </text>

      <path
        d="M240 60 L240 140 M170 100 L310 100"
        stroke="var(--color-brand-muted)"
        strokeWidth="0.8"
        strokeDasharray="2 2"
      />
      <circle cx="240" cy="60" r="3" fill="var(--color-brand-muted)" />
      <circle cx="170" cy="100" r="2.5" fill="var(--color-brand)" />
      <circle cx="310" cy="100" r="2.5" fill="var(--color-brand)" />
    </svg>
  );
}

function UnderwriterIsoDiagram() {
  return (
    <svg viewBox="0 0 460 300" className="h-full w-full" fill="none">
      <ellipse
        cx="230"
        cy="150"
        rx="140"
        ry="70"
        stroke="var(--color-line)"
        strokeWidth="1"
        strokeDasharray="3 4"
      />

      <path
        d="M190 70 C190 120 270 180 270 230"
        stroke="var(--color-line)"
        strokeWidth="1"
      />
      <path
        d="M270 70 C270 120 190 180 190 230"
        stroke="var(--color-line)"
        strokeWidth="1"
      />

      <ellipse
        cx="230"
        cy="70"
        rx="42"
        ry="16"
        stroke="var(--color-brand)"
        strokeWidth="1.2"
        fill="var(--color-brand-wash)"
      />
      <ellipse
        cx="230"
        cy="230"
        rx="42"
        ry="16"
        stroke="var(--color-accent)"
        strokeWidth="1.2"
        fill="var(--color-accent-wash)"
      />

      <path
        d="M190 70 C190 120 215 150 215 150 C215 150 190 180 190 230"
        stroke="var(--color-accent)"
        strokeWidth="1.5"
      />
      <path
        d="M270 70 C270 120 245 150 245 150 C245 150 270 180 270 230"
        stroke="var(--color-brand)"
        strokeWidth="1.5"
      />

      <ellipse
        cx="230"
        cy="150"
        rx="20"
        ry="8"
        stroke="var(--color-brand-muted)"
        strokeWidth="1.2"
        strokeDasharray="2 2"
      />

      <text
        x="145"
        y="145"
        fill="var(--color-subtle)"
        fontSize="8"
        fontFamily="var(--font-mono)"
      >
        PD×LGD
      </text>
      <text
        x="295"
        y="145"
        fill="var(--color-subtle)"
        fontSize="8"
        fontFamily="var(--font-mono)"
      >
        r×U²+M
      </text>
      <text
        x="198"
        y="195"
        fill="var(--color-brand-muted)"
        fontSize="9"
        fontFamily="var(--font-mono)"
      >
        0.44% RATE
      </text>

      <circle cx="230" cy="150" r="3.5" fill="var(--color-accent)" />
    </svg>
  );
}

function EscrowIsoDiagram() {
  return (
    <svg viewBox="0 0 460 300" className="h-full w-full" fill="none">
      <line
        x1="50"
        y1="230"
        x2="230"
        y2="120"
        stroke="var(--color-line)"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <line
        x1="230"
        y1="120"
        x2="410"
        y2="230"
        stroke="var(--color-line)"
        strokeWidth="1"
        strokeDasharray="3 3"
      />

      <polygon
        points="170,110 230,80 290,110 230,140"
        stroke="var(--color-line)"
        strokeWidth="1"
        fill="var(--color-surface-inset)"
      />
      <polygon
        points="170,110 170,170 230,200 230,140"
        stroke="var(--color-line)"
        strokeWidth="1"
        fill="var(--color-surface-inset)"
      />
      <polygon
        points="290,110 290,170 230,200 230,140"
        stroke="var(--color-line)"
        strokeWidth="1"
        fill="var(--color-surface-inset)"
      />

      <polygon
        points="130,160 170,140 210,160 170,180"
        stroke="var(--color-brand)"
        strokeWidth="1.2"
        fill="var(--color-brand-wash)"
      />
      <polygon
        points="250,160 290,140 330,160 290,180"
        stroke="var(--color-accent)"
        strokeWidth="1.2"
        fill="var(--color-accent-wash)"
      />

      <path
        d="M170 140 L230 110 M290 140 L230 110"
        stroke="var(--color-brand-muted)"
        strokeWidth="1"
        strokeDasharray="2 2"
      />

      <circle cx="230" cy="110" r="4" fill="var(--color-accent)" />
      <circle cx="170" cy="140" r="3" fill="var(--color-brand)" />
      <circle cx="290" cy="140" r="3" fill="var(--color-brand)" />

      <rect
        x="202"
        y="210"
        width="56"
        height="16"
        fill="var(--color-surface-inset)"
        stroke="var(--color-accent)"
        strokeWidth="0.8"
      />
      <text
        x="230"
        y="221"
        fill="var(--color-accent)"
        fontSize="8"
        fontFamily="var(--font-mono)"
        textAnchor="middle"
      >
        GUARDED_TX
      </text>
    </svg>
  );
}

function PayoutIsoDiagram() {
  return (
    <svg viewBox="0 0 460 300" className="h-full w-full" fill="none">
      <circle
        cx="230"
        cy="150"
        r="85"
        stroke="var(--color-line)"
        strokeWidth="1"
        strokeDasharray="4 4"
      />
      <circle
        cx="230"
        cy="150"
        r="48"
        stroke="var(--color-brand-wash-border)"
        strokeWidth="1"
      />

      <polygon
        points="230,85 285,118 285,182 230,215 175,182 175,118"
        stroke="var(--color-accent)"
        strokeWidth="1.4"
        fill="var(--color-brand-wash)"
      />

      <line
        x1="175"
        y1="150"
        x2="285"
        y2="150"
        stroke="var(--color-brand-muted)"
        strokeWidth="0.8"
        strokeDasharray="2 3"
      />
      <line
        x1="230"
        y1="85"
        x2="230"
        y2="215"
        stroke="var(--color-brand-muted)"
        strokeWidth="0.8"
        strokeDasharray="2 3"
      />

      <polygon
        points="230,125 250,137 250,163 230,175 210,163 210,137"
        stroke="var(--color-brand)"
        strokeWidth="1.2"
        fill="var(--color-brand)"
      />
      <circle cx="230" cy="150" r="4" fill="var(--color-foreground)" />

      <rect
        x="175"
        y="235"
        width="110"
        height="18"
        fill="var(--color-surface-inset)"
        stroke="var(--color-brand-muted)"
        strokeWidth="0.8"
      />
      <text
        x="230"
        y="247"
        fill="var(--color-brand-muted)"
        fontSize="8"
        fontFamily="var(--font-mono)"
        textAnchor="middle"
      >
        4.2s PAYOUT + REPAY
      </text>
    </svg>
  );
}

const STEPS: StepData[] = [
  {
    num: "01",
    title: "zkTLS Attested Bank State",
    serviceBadge: "ZK",
    serviceName:
      "Verify seasoned funds, salary cadence, and burst risk via Reclaim without sharing statements or balances.",
    diagram: <ZkTLSIsoDiagram />,
  },
  {
    num: "02",
    title: "Competing Signed Quotes",
    serviceBadge: "AI",
    serviceName:
      "Sentinel, Vanguard and Alpha each price the trade from a formula, let a model move it inside a band, and post a signed quote; an insurer stops quoting past its pool's stop line.",
    diagram: <UnderwriterIsoDiagram />,
  },
  {
    num: "03",
    title: "Policy & Escrow",
    serviceBadge: "SC",
    serviceName:
      "The seller's agent takes the cheapest valid offers, creates the policy and locks the USDC in Escrow; big trades wait for a person's approval first.",
    diagram: <EscrowIsoDiagram />,
  },
  {
    num: "04",
    title: "Claim & Recovery",
    serviceBadge: "LP",
    serviceName:
      "On a proven bank hold, the pools pay the cover on-chain; the recovery agent writes to the bank and the seller repays if the money is released.",
    diagram: <PayoutIsoDiagram />,
  },
];

function SuiStepCard({ step, isRight }: { step: StepData; isRight: boolean }) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  React.useEffect(() => {
    const handleScroll = () => {
      if (!cardRef.current || isOpen) return;

      const rect = cardRef.current.getBoundingClientRect();
      const cardCenter = rect.top + rect.height / 2;
      const viewportCenter = window.innerHeight / 2;
      const isCentered = Math.abs(cardCenter - viewportCenter) < 180;

      if (isCentered) {
        setIsOpen(true);
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    return () => window.removeEventListener("scroll", handleScroll);
  }, [isOpen]);

  const scrambledTitle = useTextScramble(step.title, isOpen, 450);

  return (
    <div
      ref={cardRef}
      className={`relative w-full md:w-[45%] ${
        isRight ? "md:ml-auto" : "md:mr-auto"
      }`}
    >
      <div className="border-line bg-canvas text-foreground relative border p-0 shadow-xl">
        <div className="border-line-subtle relative flex items-center border-b px-6 py-4">
          <div className="flex items-center gap-4">
            <div className="border-line-strong bg-surface-inset text-foreground-muted flex h-7 w-8 items-center justify-center border font-mono text-xs font-semibold">
              {step.num}
            </div>
            <span className="text-foreground-secondary font-mono text-xs tracking-tight uppercase sm:text-sm">
              {scrambledTitle}
            </span>
          </div>

          <div className="bg-surface-elevated pointer-events-none absolute top-full left-[39px] h-6 w-px" />
        </div>

        <div
          className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          }`}
        >
          <div className="overflow-hidden">
            <div className="border-line-subtle bg-surface-inset h-[260px] w-full border-b sm:h-[300px]">
              {step.diagram}
            </div>
          </div>
        </div>

        <div className="relative flex items-center gap-3 px-6 py-4">
          <div className="border-line-strong bg-surface-inset text-2xs text-foreground flex h-7 w-7 shrink-0 items-center justify-center border font-mono font-bold">
            {step.serviceBadge}
          </div>
          <span className="text-muted font-mono text-xs leading-relaxed tracking-tight">
            {step.serviceName}
          </span>
        </div>
      </div>
    </div>
  );
}

export function HowItWorksSection() {
  const sectionRef = useRef<HTMLElement | null>(null);

  const { scrollYProgress, scrollY } = useScroll({
    target: sectionRef,
    offset: ["start center", "end center"],
  });

  const scrollVelocity = useVelocity(scrollY);
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 110,
    damping: 26,
    restDelta: 0.001,
  });

  const thumbY = useTransform(smoothProgress, [0, 1], ["0%", "100%"]);
  const stretchScale = useTransform(
    scrollVelocity,
    [-2000, 0, 2000],
    [1.8, 1, 1.8],
  );

  return (
    <section
      ref={sectionRef}
      className="border-tint/[0.06] bg-canvas text-foreground relative z-10 w-full py-24"
    >
      <div className="mx-auto mb-28 max-w-2xl px-4 text-center">
        <span className="text-brand font-mono text-xs font-semibold tracking-wider uppercase">
          How It Works
        </span>
        <h2 className="text-foreground mt-3 font-mono text-2xl font-light tracking-tight uppercase sm:text-3xl">
          Guarded Underwriting &amp; Capital Recovery Engine
        </h2>
      </div>

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <div className="pointer-events-none absolute top-4 bottom-4 left-4 z-0 hidden w-px -translate-x-1/2 md:left-1/2 md:block">
          <div className="absolute inset-0 flex flex-col justify-between py-2">
            {Array.from({ length: 48 }).map((_, i) => (
              <div key={i} className="bg-surface-elevated h-1 w-0.5" />
            ))}
          </div>

          <motion.div
            style={{
              top: thumbY,
              scaleY: stretchScale,
            }}
            className="border-tint bg-foreground shadow-thumb absolute -left-[3px] z-10 h-3.5 w-3.5 border will-change-transform"
          />
        </div>

        <div className="flex flex-col space-y-36 md:space-y-56">
          {STEPS.map((step, idx) => {
            const isRight = idx % 2 === 1;
            return <SuiStepCard key={step.num} step={step} isRight={isRight} />;
          })}
        </div>
      </div>
    </section>
  );
}
