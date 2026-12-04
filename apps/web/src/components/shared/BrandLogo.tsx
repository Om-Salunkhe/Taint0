"use client";

import React from "react";
import { useTheme } from "@/components/providers/ThemeProvider";

export interface BrandLogoProps {
  className?: string;
}

export function BrandLogo({
  className = "h-7 w-auto object-contain",
}: BrandLogoProps) {
  const { theme } = useTheme();

  return (
    <img
      src="/assets/logo.png"
      alt="Taint Zero"
      width={112}
      height={28}
      className={`${className} ${theme === "light" ? "hue-rotate-180 invert" : ""}`}
    />
  );
}
