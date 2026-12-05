"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  animate,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
  type Variants,
} from "framer-motion";
import { Play, Plus, ArrowRight } from "lucide-react";
import { GridBackdropCanvas, Link } from "@taintzero/ui";

interface Particle {
  id: number;
  lineIndex: number;
  t: number;
  speed: number;
  direction: 1 | -1;
  size: number;
  brightness: number;
  address: string;
  x: number;
  y: number;
  visible: boolean;
}

interface Point {
  x: number;
  y: number;
}

interface CubicCurve {
  p0: Point;
  p1: Point;
  p2: Point;
  p3: Point;
}

interface HeroCanvasProps {
  onOpenVideoModal?: () => void;
}

const LINE_COUNT = 32;
const WAIST = 0.1;
const WAIST_SCROLL_GAIN = 70;
const SPREAD = 410;
const LINE_PROXIMITY = 24;
const DOT_PROXIMITY = 95;
const HIT_STEPS = 28;

const COMPACT_BREAKPOINT = 640;
const COMPACT_SPREAD_RATIO = 0.72;
const COMPACT_CENTER_Y = 0.7;
const COMPACT_VISUAL_ZONE = 210;
const COMPACT_TEXT_DIM = 0.82;

const INTRO_DURATION = 2.8;

const EASE = [0.22, 1, 0.36, 1] as const;

let introPlayed = false;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const phase = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

const getBezierPoint = (c: CubicCurve, t: number): Point => {
  const m = 1 - t;
  const a = m * m * m;
  const b = 3 * m * m * t;
  const d = 3 * m * t * t;
  const e = t * t * t;
  return {
    x: a * c.p0.x + b * c.p1.x + d * c.p2.x + e * c.p3.x,
    y: a * c.p0.y + b * c.p1.y + d * c.p2.y + e * c.p3.y,
  };
};

const isNearCurve = (c: CubicCurve, px: number, py: number, range: number) => {
  for (let s = 0; s <= HIT_STEPS; s++) {
    const pt = getBezierPoint(c, s / HIT_STEPS);
    if (Math.hypot(pt.x - px, pt.y - py) <= range) return true;
  }
  return false;
};

interface FunnelCanvasProps {
  intro: MotionValue<number>;
  scroll: MotionValue<number>;
  hostRef: React.RefObject<HTMLElement | null>;
  reduced: boolean;
}

function FunnelCanvas({ intro, scroll, hostRef, reduced }: FunnelCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas) return;

    const context = canvas.getContext("2d");
    if (!context) return;

    const ctx: CanvasRenderingContext2D = context;

    let rafId = 0;
    let running = false;
    let last = 0;
    let width = 0;
    let height = 0;
    let compact = false;

    let mouseX = -1000;
    let mouseY = -1000;
    let lockedId: number | null = null;

    const canHover = window.matchMedia("(hover: hover)").matches;
    let autoId: number | null = null;
    let autoAt = 0;

    const palette = {
      lineRgb: "180, 205, 255",
      dotRgb: "165, 205, 255",
      brandRgb: "43, 92, 255",
      lineBaseAlpha: 0.04,
      linePeakAlpha: 0.08,
    };

    const readPalette = () => {
      const styles = getComputedStyle(document.documentElement);
      const lineRgb = styles.getPropertyValue("--canvas-line-rgb").trim();
      const dotRgb = styles.getPropertyValue("--canvas-dot-rgb").trim();
      const brandRgb = styles.getPropertyValue("--canvas-brand-rgb").trim();
      const baseAlpha = Number.parseFloat(
        styles.getPropertyValue("--canvas-line-base-alpha").trim(),
      );
      const peakAlpha = Number.parseFloat(
        styles.getPropertyValue("--canvas-line-peak-alpha").trim(),
      );

      if (lineRgb) palette.lineRgb = lineRgb;
      if (dotRgb) palette.dotRgb = dotRgb;
      if (brandRgb) palette.brandRgb = brandRgb;
      if (!Number.isNaN(baseAlpha)) palette.lineBaseAlpha = baseAlpha;
      if (!Number.isNaN(peakAlpha)) palette.linePeakAlpha = peakAlpha;
    };

    const curves: CubicCurve[] = Array.from({ length: LINE_COUNT }, () => ({
      p0: { x: 0, y: 0 },
      p1: { x: 0, y: 0 },
      p2: { x: 0, y: 0 },
      p3: { x: 0, y: 0 },
    }));

    const particles: Particle[] = [];
    for (let i = 0; i < LINE_COUNT; i++) {
      const countForLine = i % 2 === 0 ? 3 : 2;
      for (let k = 0; k < countForLine; k++) {
        const address = `0x${Math.floor(Math.random() * 0xffff)
          .toString(16)
          .padStart(4, "0")}`;

        particles.push({
          id: particles.length,
          lineIndex: i,
          t: Math.random(),
          speed: 0.0018 + (i % 5) * 0.0004,
          direction: k % 2 === 0 ? 1 : -1,
          size: 1.2 + Math.random() * 0.6,
          brightness: 0.5 + Math.random() * 0.45,
          address,
          x: 0,
          y: 0,
          visible: false,
        });
      }
    }

    const handleResize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const parent = canvas.parentElement;
      width = parent?.clientWidth || window.innerWidth;
      height = parent?.clientHeight || window.innerHeight;
      compact = width < COMPACT_BREAKPOINT;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reduced) render(performance.now());
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const rect = canvas.getBoundingClientRect();
      mouseX = e.clientX - rect.left;
      mouseY = e.clientY - rect.top;
    };

    const handlePointerLeave = () => {
      mouseX = -1000;
      mouseY = -1000;
      lockedId = null;
    };

    function render(now: number) {
      const dt = reduced ? 0 : last ? Math.min((now - last) / 16.667, 3) : 1;
      last = now;

      const introV = intro.get();
      const s = reduced ? 0 : scroll.get();

      ctx.clearRect(0, 0, width, height);
      if (!width || !height) return;

      const centerX = width > 1024 ? width * 0.56 : width * 0.5;
      const centerY = height * (compact ? COMPACT_CENTER_Y : 0.5);

      const waist = WAIST + s * WAIST_SCROLL_GAIN;
      const baseSpread = compact ? width * COMPACT_SPREAD_RATIO : SPREAD;
      const spread = baseSpread * (1 + s * 0.12);
      const lineFade = 1 - s * 0.85;
      const speedBoost = 1 + s * 2.5;

      const zoneTop = height - COMPACT_VISUAL_ZONE;

      ctx.lineWidth = compact ? 1.5 : 2;

      for (let i = 0; i < LINE_COUNT; i++) {
        const curve = curves[i];
        if (!curve) continue;

        const u = (i / (LINE_COUNT - 1)) * 2 - 1;
        const absU = Math.abs(u);

        const bend = easeOutCubic(
          phase(introV, 0.1 + absU * 0.16, 0.66 + absU * 0.16),
        );
        const fadeIn = easeOutCubic(
          phase(introV, 0.06 + absU * 0.14, 0.3 + absU * 0.14),
        );

        const edgeX = centerX + u * spread;
        const waistX = centerX + u * lerp(spread, waist, bend);

        curve.p0.x = edgeX;
        curve.p0.y = 0;
        curve.p1.x = waistX;
        curve.p1.y = lerp(height / 3, centerY - height * 0.14, bend);
        curve.p2.x = waistX;
        curve.p2.y = lerp((height * 2) / 3, centerY + height * 0.14, bend);
        curve.p3.x = edgeX;
        curve.p3.y = height;

        const alpha =
          (palette.lineBaseAlpha + (1 - absU) * palette.linePeakAlpha) *
          fadeIn *
          lineFade;
        if (alpha < 0.001) continue;

        ctx.beginPath();
        ctx.moveTo(curve.p0.x, curve.p0.y);
        ctx.bezierCurveTo(
          curve.p1.x,
          curve.p1.y,
          curve.p2.x,
          curve.p2.y,
          curve.p3.x,
          curve.p3.y,
        );
        ctx.strokeStyle = `rgba(${palette.lineRgb}, ${alpha})`;
        ctx.stroke();
      }

      for (let n = 0; n < particles.length; n++) {
        const p = particles[n];
        if (!p) continue;

        const lineT = p.lineIndex / (LINE_COUNT - 1);
        const dotIn = easeOutCubic(
          phase(introV, 0.58 + lineT * 0.14, 0.8 + lineT * 0.14),
        );
        if (dotIn <= 0) {
          p.visible = false;
          continue;
        }

        p.t += p.speed * p.direction * dt * speedBoost * (0.25 + 0.75 * dotIn);
        if (p.t > 1) p.t = 0;
        else if (p.t < 0) p.t = 1;

        const curve = curves[p.lineIndex];
        if (!curve) continue;

        const pt = getBezierPoint(curve, p.t);
        p.x = pt.x;
        p.y = pt.y;
        p.visible = true;

        const edgeFactor = 1 - Math.abs(lineT * 2 - 1);
        const alpha =
          p.brightness * (0.3 + edgeFactor * 0.65) * dotIn * (1 - s * 0.6);

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, p.size * (0.4 + 0.6 * dotIn), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${palette.dotRgb}, ${alpha})`;
        ctx.fill();
      }

      if (compact && zoneTop > 0) {
        const fadeStart = clamp01((zoneTop - 40) / height);
        const fadeEnd = clamp01((zoneTop + 50) / height);
        const mask = ctx.createLinearGradient(0, 0, 0, height);
        mask.addColorStop(0, `rgba(0, 0, 0, ${COMPACT_TEXT_DIM})`);
        mask.addColorStop(fadeStart, `rgba(0, 0, 0, ${COMPACT_TEXT_DIM})`);
        mask.addColorStop(fadeEnd, "rgba(0, 0, 0, 0)");
        mask.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.save();
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = mask;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }

      const interactive = !reduced && introV > 0.92 && s < 0.5;
      const hasMouse =
        interactive &&
        canHover &&
        mouseX >= 0 &&
        mouseY >= 0 &&
        mouseX <= width &&
        mouseY <= height;

      let focus: Particle | null = null;
      let leash = false;

      if (hasMouse) {
        autoId = null;

        if (lockedId !== null) {
          const lp = particles[lockedId];
          if (
            !lp ||
            !lp.visible ||
            Math.hypot(lp.x - mouseX, lp.y - mouseY) > DOT_PROXIMITY
          ) {
            lockedId = null;
          }
        }

        if (lockedId === null) {
          let nearLine = false;
          for (let i = 0; i < curves.length; i++) {
            const c = curves[i];
            if (c && isNearCurve(c, mouseX, mouseY, LINE_PROXIMITY)) {
              nearLine = true;
              break;
            }
          }

          if (nearLine) {
            let bestDist = Infinity;
            for (let n = 0; n < particles.length; n++) {
              const p = particles[n];
              if (!p || !p.visible) continue;
              const d = Math.hypot(p.x - mouseX, p.y - mouseY);
              if (d <= DOT_PROXIMITY && d < bestDist) {
                bestDist = d;
                lockedId = p.id;
              }
            }
          }
        }

        if (lockedId !== null) {
          focus = particles[lockedId] ?? null;
          leash = true;
        }
      } else {
        lockedId = null;

        if (!canHover && !reduced && introV > 0.95) {
          const inZone = (p: Particle) =>
            p.visible && (!compact || p.y > zoneTop + 12);

          const current = autoId !== null ? particles[autoId] : undefined;

          if (
            autoId === null ||
            now - autoAt > 3200 ||
            !current ||
            !inZone(current)
          ) {
            const candidates = particles.filter(inZone);
            const pick =
              candidates[Math.floor(Math.random() * candidates.length)];
            autoId = pick ? pick.id : null;
            autoAt = now;
          }

          const ap = autoId !== null ? particles[autoId] : undefined;
          if (ap && inZone(ap)) focus = ap;
        }
      }

      if (focus) {
        if (leash) {
          ctx.strokeStyle = `rgba(${palette.brandRgb}, 0.7)`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(mouseX, mouseY);
          ctx.lineTo(focus.x, focus.y);
          ctx.stroke();

          ctx.fillStyle = `rgba(${palette.brandRgb}, 0.95)`;
          ctx.beginPath();
          ctx.arc(mouseX, mouseY, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(focus.x, focus.y, 4, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${palette.dotRgb}, 0.9)`;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.font = "10px sans-serif";
        ctx.fillStyle = `rgba(${palette.dotRgb}, 0.85)`;
        ctx.fillText(focus.address, focus.x + 8, focus.y - 6);
      }
    }

    const loop = (now: number) => {
      render(now);
      rafId = requestAnimationFrame(loop);
    };

    const start = () => {
      if (running) return;
      running = true;
      last = 0;
      rafId = requestAnimationFrame(loop);
    };

    const stop = () => {
      running = false;
      cancelAnimationFrame(rafId);
    };

    readPalette();
    handleResize();

    const themeObserver = new MutationObserver(() => {
      readPalette();
      if (reduced) render(performance.now());
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const resizeObserver = new ResizeObserver(handleResize);
    if (canvas.parentElement) resizeObserver.observe(canvas.parentElement);

    let visibilityObserver: IntersectionObserver | null = null;

    if (reduced) {
      render(performance.now());
    } else {
      visibilityObserver = new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting) start();
        else stop();
      });
      if (host) visibilityObserver.observe(host);
      else start();

      host?.addEventListener("pointermove", handlePointerMove);
      host?.addEventListener("pointerleave", handlePointerLeave);
    }

    return () => {
      stop();
      visibilityObserver?.disconnect();
      themeObserver.disconnect();
      resizeObserver.disconnect();
      host?.removeEventListener("pointermove", handlePointerMove);
      host?.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, [intro, scroll, hostRef, reduced]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 z-[1]"
    />
  );
}

const contentVariants: Variants = {
  hidden: {},
  visible: { transition: { delayChildren: 0.5, staggerChildren: 0.14 } },
};

const headlineVariants: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.07 } },
};

const wordVariants: Variants = {
  hidden: { opacity: 0, y: "0.45em", filter: "blur(10px)" },
  visible: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.9, ease: EASE },
  },
};

const fadeUpVariants: Variants = {
  hidden: { opacity: 0, y: 18, filter: "blur(6px)" },
  visible: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.8, ease: EASE },
  },
};

const buttonRowVariants: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.08 } },
};

const HEADLINE_LINES = ["Sell crypto without", "fearing bank freezes"];

const CORNERS = [
  "top-0 left-0 border-t border-l",
  "top-0 right-0 border-t border-r",
  "bottom-0 left-0 border-b border-l",
  "right-0 bottom-0 border-r border-b",
];

export function HeroCanvas({ onOpenVideoModal }: HeroCanvasProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const reduce = useReducedMotion() ?? false;

  const [skipIntro] = useState(() => introPlayed);
  const noMotion = reduce || skipIntro;

  const intro = useMotionValue(noMotion ? 1 : 0);

  useEffect(() => {
    if (reduce || introPlayed) {
      intro.set(1);
      return;
    }
    const controls = animate(intro, 1, {
      duration: INTRO_DURATION,
      ease: "linear",
    });
    controls.then(() => {
      introPlayed = true;
    });
    return () => controls.stop();
  }, [intro, reduce]);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end start"],
  });
  const scroll = useSpring(scrollYProgress, {
    stiffness: 110,
    damping: 28,
    mass: 0.4,
  });

  const gridReveal = useTransform(intro, (v) =>
    easeOutCubic(phase(v, 0, 0.34)),
  );

  const frameScale = useTransform(scroll, [0, 1], [1, 0.96]);
  const frameRadius = useTransform(scroll, [0, 1], [0, 28]);

  const gridScale = useTransform(scroll, [0, 1], [1, 1.15]);
  const gridOpacity = useTransform(scroll, [0, 0.8], [1, 0.15]);

  const textY = useTransform(scroll, [0, 1], [0, 90]);
  const textOpacity = useTransform(scroll, [0, 0.55], [1, 0]);
  const textBlur = useTransform(scroll, [0, 0.55], [0, 8]);
  const textFilter = useMotionTemplate`blur(${textBlur}px)`;

  const initial = noMotion ? false : "hidden";

  return (
    <section
      ref={sectionRef}
      className="relative mt-0 flex w-full items-center justify-center"
    >
      <motion.div
        initial={noMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.8, ease: EASE }}
        style={
          reduce ? undefined : { scale: frameScale, borderRadius: frameRadius }
        }
        className="border-tint/[0.06] relative flex w-full items-center overflow-hidden border sm:h-[620px] md:h-[680px]"
      >
        {CORNERS.map((position) => (
          <motion.div
            key={position}
            initial={noMotion ? false : { opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 1.9, duration: 0.6, ease: EASE }}
            className={`border-tint/50 pointer-events-none absolute z-20 h-2.5 w-2.5 ${position}`}
          />
        ))}

        <motion.div
          style={
            reduce ? undefined : { scale: gridScale, opacity: gridOpacity }
          }
          className="pointer-events-none absolute inset-0 z-0"
        >
          <GridBackdropCanvas
            reveal={noMotion ? undefined : gridReveal}
            originX={0.56}
          />
        </motion.div>

        <FunnelCanvas
          intro={intro}
          scroll={scroll}
          hostRef={sectionRef}
          reduced={reduce}
        />

        <div className="pointer-events-none relative z-10 w-full px-6 pt-14 pb-[210px] sm:px-14 sm:pt-0 sm:pb-0 md:px-20">
          <motion.div
            style={
              reduce
                ? undefined
                : { y: textY, opacity: textOpacity, filter: textFilter }
            }
            className="pointer-events-auto max-w-xl"
          >
            <motion.div
              variants={contentVariants}
              initial={initial}
              animate="visible"
            >
              <motion.h1
                variants={headlineVariants}
                aria-label={HEADLINE_LINES.join(" ")}
                className="text-foreground md:text-display-lg text-[2rem] leading-[1.1] font-light tracking-[-0.03em] sm:text-5xl sm:leading-[1.08]"
              >
                {HEADLINE_LINES.map((line, lineIndex) => (
                  <React.Fragment key={line}>
                    <span className="inline sm:block" aria-hidden="true">
                      {line.split(" ").map((word, i, words) => (
                        <React.Fragment key={`${word}-${i}`}>
                          <motion.span
                            variants={wordVariants}
                            className="inline-block will-change-transform"
                          >
                            {word}
                          </motion.span>
                          {i < words.length - 1 ? " " : null}
                        </React.Fragment>
                      ))}
                    </span>
                    {lineIndex < HEADLINE_LINES.length - 1 ? " " : null}
                  </React.Fragment>
                ))}
              </motion.h1>

              <motion.p
                variants={fadeUpVariants}
                className="text-muted md:text-base-plus mt-5 max-w-md text-sm leading-relaxed font-light sm:mt-8 sm:text-base"
              >
                Per-trade cover against bank holds for P2P trades. Three AI
                insurers price the buyer's proven bank risk and compete for the
                trade; if a hold hits, the pools pay the cover and a recovery
                agent works to get the money released.
              </motion.p>

              <motion.div
                variants={buttonRowVariants}
                className="mt-8 flex flex-col gap-3 sm:mt-10 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3.5"
              >
                <motion.div variants={fadeUpVariants}>
                  <Link
                    href="/new"
                    animated={false}
                    className="bg-brand text-on-brand hover:bg-brand-hover flex h-11 items-center justify-center gap-2 rounded-xl px-6 text-sm font-semibold shadow-lg transition-all duration-300 hover:scale-[1.02]"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create Protected Trade</span>
                  </Link>
                </motion.div>

                <motion.div variants={fadeUpVariants}>
                  <Link
                    href="/agents/info"
                    animated={false}
                    className="border-tint/[0.1] bg-tint/[0.03] text-foreground-secondary hover:bg-tint/[0.07] hover:text-foreground flex h-11 items-center justify-center gap-2 rounded-xl border px-5 text-sm font-medium transition-all duration-300"
                  >
                    <span>How It Works</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </motion.div>

                <motion.button
                  variants={fadeUpVariants}
                  type="button"
                  onClick={onOpenVideoModal}
                  className="border-tint/[0.08] text-muted hover:text-foreground flex h-11 items-center justify-center gap-2 rounded-xl border bg-transparent px-4 text-sm font-normal transition-colors duration-300"
                >
                  <Play className="text-muted h-3.5 w-3.5 fill-current" />
                  <span>Demo Video</span>
                </motion.button>
              </motion.div>
            </motion.div>
          </motion.div>
        </div>
      </motion.div>
    </section>
  );
}
