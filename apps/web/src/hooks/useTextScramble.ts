"use client";

import { useEffect, useState } from "react";

const GLYPHS = "01_ABCDEFXYZ#*+<>$~=";

export function useTextScramble(
  text: string,
  active: boolean,
  durationMs = 750,
) {
  const [displayedText, setDisplayedText] = useState(text);

  useEffect(() => {
    if (!active) {
      setDisplayedText(text);
      return;
    }

    let frame = 0;
    const intervalMs = 45;
    const totalFrames = Math.floor(durationMs / intervalMs);

    const interval = setInterval(() => {
      frame++;
      const progress = frame / totalFrames;

      const scrambled = text
        .split("")
        .map((char, index) => {
          if (char === " ") return " ";
          if (index / text.length < progress) return text[index];
          return GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
        })
        .join("");

      setDisplayedText(scrambled);

      if (frame >= totalFrames) {
        clearInterval(interval);
        setDisplayedText(text);
      }
    }, intervalMs);

    return () => clearInterval(interval);
  }, [text, active, durationMs]);

  return displayedText;
}
