"use client";

import React, { useEffect, useState } from "react";

export interface CountdownProps {
  targetTimestamp: number | Date;
  onExpire?: () => void;
  className?: string;
  warnUnderSeconds?: number;
}

export function Countdown({
  targetTimestamp,
  onExpire,
  className = "",
  warnUnderSeconds = 60,
}: CountdownProps) {
  const targetMs =
    typeof targetTimestamp === "number"
      ? targetTimestamp
      : targetTimestamp.getTime();

  const [timeLeftMs, setTimeLeftMs] = useState<number>(() =>
    Math.max(0, targetMs - Date.now()),
  );

  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = Math.max(0, targetMs - Date.now());
      setTimeLeftMs(remaining);
      if (remaining === 0) {
        clearInterval(timer);
        onExpire?.();
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [targetMs, onExpire]);

  const totalSecs = Math.floor(timeLeftMs / 1000);
  const isExpiring = totalSecs <= warnUnderSeconds && totalSecs > 0;
  const isExpired = totalSecs === 0;

  const days = Math.floor(totalSecs / 86400);
  const hours = Math.floor((totalSecs % 86400) / 3600);
  const minutes = Math.floor((totalSecs % 3600) / 60);
  const seconds = totalSecs % 60;

  const formatted =
    days > 0
      ? `${days}d ${hours}h`
      : hours > 0
        ? `${hours}h ${minutes}m`
        : `${minutes}:${seconds.toString().padStart(2, "0")}`;

  return (
    <span
      className={`font-mono text-xs font-semibold ${
        isExpired
          ? "text-danger-light"
          : isExpiring
            ? "text-warning-light animate-pulse"
            : "text-foreground-muted"
      } ${className}`}
    >
      {isExpired ? "Expired" : formatted}
    </span>
  );
}
