"use client";

import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { usePathname } from "next/navigation";

export default function AppTemplate({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [isTransitioning, setIsTransitioning] = useState(true);

  useEffect(() => {
    setIsTransitioning(true);
    document.body.style.cursor = "wait";

    const timer = setTimeout(() => {
      setIsTransitioning(false);
      document.body.style.cursor = "default";
    }, 1000);

    return () => {
      clearTimeout(timer);
      document.body.style.cursor = "default";
    };
  }, [pathname]);

  return (
    <>
      <div className="pointer-events-none fixed top-16 right-0 bottom-0 left-0 z-30 overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.div
            key={`wipe-${pathname}`}
            initial={{ y: "-100%" }}
            animate={{ y: ["-100%", "0%", "100%"] }}
            transition={{
              duration: 1.05,
              times: [0, 0.5, 1],
              ease: [0.7, 0, 0.2, 1],
            }}
            className="border-brand/40 bg-canvas shadow-wipe flex h-full w-full flex-col justify-end border-b-2"
          >
            <div className="via-brand-muted h-px w-full bg-gradient-to-r from-transparent to-transparent opacity-80" />
          </motion.div>
        </AnimatePresence>
      </div>

      <div
        className={`flex w-full min-w-0 flex-1 flex-col ${isTransitioning ? "cursor-wait" : ""}`}
      >
        <motion.div
          key={`content-${pathname}`}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: 0.55,
            delay: 0.45,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="flex w-full min-w-0 flex-1 flex-col"
        >
          {children}
        </motion.div>
      </div>
    </>
  );
}
