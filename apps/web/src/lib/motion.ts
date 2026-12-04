import type { Transition, Variants } from "framer-motion";

export const EASINGS = {
  quintOut: [0.16, 1, 0.3, 1] as const,
  circOut: [0.22, 1, 0.36, 1] as const,
  standard: [0.25, 0.1, 0.25, 1.0] as const,
};

export const DURATIONS = {
  instant: 0.15,
  fast: 0.25,
  normal: 0.45,
  header: 0.52,
  page: 0.45,
  smooth: 0.75,
  slow: 0.95,
};

export const TRANSITIONS = {
  page: {
    duration: DURATIONS.page,
    ease: EASINGS.quintOut,
  } satisfies Transition,

  header: {
    duration: DURATIONS.header,
    ease: EASINGS.quintOut,
  } satisfies Transition,

  card: (delay = 0): Transition => ({
    duration: DURATIONS.smooth,
    delay,
    ease: EASINGS.quintOut,
  }),

  fast: {
    duration: DURATIONS.fast,
    ease: EASINGS.quintOut,
  } satisfies Transition,
};

export const headerVariants: Variants = {
  visible: {
    y: 0,
    opacity: 1,
    transition: {
      duration: 0.52,
      ease: [0.16, 1, 0.3, 1],
    },
  },
  hidden: {
    y: "-100%",
    opacity: 0,
    transition: {
      duration: 0.48,
      ease: [0.16, 1, 0.3, 1],
    },
  },
};

export const fadeInUp: Variants = {
  hidden: {
    opacity: 0,
    y: 24,
  },
  visible: (delay: unknown = 0) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: DURATIONS.smooth,
      delay: typeof delay === "number" ? delay : 0,
      ease: EASINGS.quintOut,
    },
  }),
};

export const backdropVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.25 } },
  exit: { opacity: 0, transition: { duration: 0.2 } },
};

export const dialogVariants: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.3, ease: EASINGS.quintOut },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    transition: { duration: 0.2 },
  },
};

export const modalVariants = {
  backdrop: backdropVariants,
  dialog: dialogVariants,
};
