"use client";

import React, { useEffect, useRef } from "react";
import type { MotionValue } from "framer-motion";

export interface GridBackdropCanvasProps {
  className?: string;
  gridSize?: number;
  /**
   * Optional 0 → 1 value. The grid is revealed by a soft radial mask that
   * expands from the origin. Omit it and the grid is fully drawn (standalone use).
   */
  reveal?: MotionValue<number>;
  /** Reveal origin as a fraction of width / height. Defaults to the center. */
  originX?: number;
  originY?: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function GridBackdropCanvas({
  className = "",
  gridSize = 16,
  reveal,
  originX = 0.5,
  originY = 0.5,
}: GridBackdropCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let strokeColor = "rgba(255, 255, 255, 0.035)";

    // The grid is static, so we only paint when something actually changes
    // (resize, theme, reveal progress) instead of every animation frame.
    const draw = () => {
      if (!width || !height) return;

      const progress = reveal ? clamp01(reveal.get()) : 1;
      ctx.clearRect(0, 0, width, height);
      if (progress <= 0) return;

      ctx.lineWidth = 1;
      ctx.strokeStyle = strokeColor;

      // One path, one stroke call. The +0.5 keeps 1px lines crisp.
      ctx.beginPath();
      for (let x = 0; x <= width; x += gridSize) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, height);
      }
      for (let y = 0; y <= height; y += gridSize) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(width, y + 0.5);
      }
      ctx.stroke();

      if (progress >= 1) return;

      // Radial mask: everything outside the expanding soft edge is erased.
      const cx = width * originX;
      const cy = height * originY;
      const maxR = Math.max(
        Math.hypot(cx, cy),
        Math.hypot(width - cx, cy),
        Math.hypot(cx, height - cy),
        Math.hypot(width - cx, height - cy),
      );
      const feather = 0.35;
      const edge = progress * (1 + feather);
      const inner = clamp01(edge - feather);
      const outer = clamp01(edge);

      const mask = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR);
      mask.addColorStop(0, "rgba(0,0,0,1)");
      mask.addColorStop(inner, "rgba(0,0,0,1)");
      mask.addColorStop(outer, "rgba(0,0,0,0)");
      mask.addColorStop(1, "rgba(0,0,0,0)");

      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = mask;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
    };

    const readThemeColor = () => {
      const value = getComputedStyle(document.documentElement)
        .getPropertyValue("--grid-line-color")
        .trim();
      if (value) strokeColor = value;
    };

    const handleResize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const parent = canvas.parentElement;

      width = parent?.clientWidth || window.innerWidth;
      height = parent?.clientHeight || window.innerHeight;

      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };

    readThemeColor();
    handleResize();

    const themeObserver = new MutationObserver(() => {
      readThemeColor();
      draw();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const resizeObserver = new ResizeObserver(handleResize);
    if (canvas.parentElement) resizeObserver.observe(canvas.parentElement);

    const unsubscribe = reveal?.on("change", draw);

    return () => {
      unsubscribe?.();
      themeObserver.disconnect();
      resizeObserver.disconnect();
    };
  }, [gridSize, reveal, originX, originY]);

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none absolute inset-0 z-0 ${className}`}
    />
  );
}
