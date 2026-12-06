"use client";

import React, { useId, useState } from "react";
import { AnimatePresence, motion, MotionConfig, type Variants } from "framer-motion";
import { Plus } from "lucide-react";
import { LANDING_FACTS } from "@/lib/marketing/landing";
import { EASINGS } from "@/lib/motion";

interface Faq {
  q: string;
  a: string;
}

const FAQS: Faq[] = [
  {
    q: "What is Taint Zero?",
    a: "Insurance for one P2P crypto sale. If your bank freezes money because of a buyer's payment, you get paid back.",
  },
  {
    q: "What is a bank freeze?",
    a: "Sometimes a bank holds money in your account because the buyer's money came from fraud. You did nothing wrong, but you can't use it.",
  },
  {
    q: "How much does it cost?",
    a: `A small fee per trade, never more than ${LANDING_FACTS.maxFeePct}% of the trade. Three insurers compete, and you get the cheapest price.`,
  },
  {
    q: "Who are the insurers?",
    a: "Three AI agents: Sentinel, Vanguard and Alpha. Each has its own money pool and its own view of risk.",
  },
  {
    q: "Do you see my bank balance?",
    a: "No. The buyer proves simple facts, like “the balance covers this trade”. Their balance and account number are never shared.",
  },
  {
    q: "How do I get paid if there is a freeze?",
    a: "You prove the hold from your bank. The contract pays you automatically, first from the buyer's deposit, then from the insurers.",
  },
  {
    q: "What if the bank releases the money later?",
    a: "Then you pay back what you were paid. You never get paid twice.",
  },
  {
    q: "Is my crypto safe during the trade?",
    a: "Yes. It sits in a smart contract until both sides prove the UPI payment. Then it goes to the buyer.",
  },
];

const list: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.05, delayChildren: 0.1 } },
};

const row: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASINGS.circOut } },
};

export function FaqSection() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <MotionConfig reducedMotion="user">
      <section id="faq" className="relative z-10 w-full scroll-mt-24 py-24 sm:py-32">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: 0.55, ease: EASINGS.circOut }}
            className="lg:sticky lg:top-28 lg:self-start"
          >
            <span className="text-brand-muted font-mono text-[11px] tracking-[0.2em] uppercase">FAQ</span>
            <h2 className="text-foreground mt-3 text-3xl font-light tracking-tight sm:text-4xl">
              Questions, answered.
            </h2>
            <p className="text-muted mt-3 max-w-sm text-sm leading-relaxed font-light">
              The short version of how cover works.
            </p>
          </motion.div>

          <motion.ul
            variants={list}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: "-60px" }}
            className="flex flex-col gap-3"
          >
            {FAQS.map((faq, i) => (
              <FaqItem
                key={faq.q}
                faq={faq}
                index={i}
                isOpen={open === i}
                onToggle={() => setOpen((p) => (p === i ? null : i))}
              />
            ))}
          </motion.ul>
        </div>
      </section>
    </MotionConfig>
  );
}

function FaqItem({
  faq,
  index,
  isOpen,
  onToggle,
}: {
  faq: Faq;
  index: number;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const id = useId();

  return (
    <motion.li
      variants={row}
      layout="position"
      className={`bg-surface overflow-hidden rounded-2xl border transition-colors duration-300 ${
        isOpen ? "border-brand/30" : "border-tint/[0.08] hover:border-tint/[0.16]"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-controls={`${id}-panel`}
        id={`${id}-button`}
        className="group focus-visible:ring-brand/50 flex w-full items-center gap-4 rounded-2xl px-5 py-4 text-left outline-none focus-visible:ring-2 sm:px-6 sm:py-5"
      >
        <span
          className={`font-mono text-[11px] tabular-nums transition-colors duration-300 ${
            isOpen ? "text-brand" : "text-muted"
          }`}
        >
          {String(index + 1).padStart(2, "0")}
        </span>
        <span
          className={`flex-1 text-sm font-medium tracking-tight transition-colors duration-200 sm:text-base ${
            isOpen ? "text-foreground" : "text-foreground-secondary group-hover:text-foreground"
          }`}
        >
          {faq.q}
        </span>
        <motion.span
          animate={{ rotate: isOpen ? 45 : 0 }}
          transition={{ duration: 0.25, ease: EASINGS.circOut }}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors duration-300 ${
            isOpen
              ? "border-brand/40 bg-brand-wash text-brand"
              : "border-tint/[0.1] text-muted group-hover:text-foreground"
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="panel"
            id={`${id}-panel`}
            role="region"
            aria-labelledby={`${id}-button`}
            initial={{ height: 0, opacity: 0 }}
            animate={{
              height: "auto",
              opacity: 1,
              transition: {
                height: { duration: 0.32, ease: EASINGS.circOut },
                opacity: { duration: 0.25, delay: 0.06 },
              },
            }}
            exit={{
              height: 0,
              opacity: 0,
              transition: {
                height: { duration: 0.26, ease: EASINGS.circOut },
                opacity: { duration: 0.15 },
              },
            }}
            className="overflow-hidden"
          >
            <motion.p
              initial={{ y: -6, filter: "blur(4px)" }}
              animate={{ y: 0, filter: "blur(0px)" }}
              exit={{ y: -6, filter: "blur(4px)" }}
              transition={{ duration: 0.3, ease: EASINGS.circOut }}
              className="text-muted pr-6 pb-5 pl-[3.25rem] text-sm leading-relaxed font-light sm:pr-16 sm:pl-[3.6rem]"
            >
              {faq.a}
            </motion.p>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}
