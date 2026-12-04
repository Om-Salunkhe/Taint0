"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useScroll, useMotionValueEvent } from "framer-motion";

export function useHeaderScroll(lockVisible: boolean) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);

  const { scrollY } = useScroll();

  useEffect(() => {
    setHidden(false);
    setScrolled(scrollY.get() > 20);
  }, [pathname, scrollY]);

  useMotionValueEvent(scrollY, "change", (latest) => {
    const previous = scrollY.getPrevious() ?? 0;
    const diff = latest - previous;

    setScrolled(latest > 20);

    if (lockVisible || latest <= 60) {
      setHidden(false);
      return;
    }

    if (diff > 8 && latest > 90) {
      setHidden(true);
    } else if (diff < -6) {
      setHidden(false);
    }
  });

  return { scrolled, hidden };
}
