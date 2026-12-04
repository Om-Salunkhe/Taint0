"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

export interface CopyFieldProps {
  value: string;
  displayValue?: string;
  label?: string;
  className?: string;
}

export function CopyField({
  value,
  displayValue,
  label,
  className = "",
}: CopyFieldProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // fallback
    }
  };

  const textToDisplay = displayValue ?? value;

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`group border-tint/[0.08] bg-tint/[0.02] text-foreground-muted hover:border-tint/[0.2] hover:bg-tint/[0.05] focus-visible:ring-brand inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-xs transition-colors focus-visible:ring-1 focus-visible:outline-none ${className}`}
      title="Click to copy"
      aria-label={
        label ? `Copy ${label}: ${textToDisplay}` : `Copy ${textToDisplay}`
      }
    >
      {label && <span className="text-muted font-light">{label}:</span>}
      <span className="max-w-[140px] truncate sm:max-w-none">
        {textToDisplay}
      </span>
      {copied ? (
        <Check className="text-success-light h-3 w-3 shrink-0" />
      ) : (
        <Copy className="text-muted h-3 w-3 shrink-0 opacity-60 transition-opacity group-hover:opacity-100" />
      )}
    </button>
  );
}
