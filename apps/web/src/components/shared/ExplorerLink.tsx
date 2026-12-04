import React from "react";
import { ExternalLink } from "lucide-react";

export interface ExplorerLinkProps {
  type: "tx" | "account" | "token" | "topic" | "ens";
  value: string;
  label?: string;
  className?: string;
}

export function ExplorerLink({
  type,
  value,
  label,
  className = "",
}: ExplorerLinkProps) {
  let url = `https://hashscan.io/testnet/${type}/${value}`;
  if (type === "ens") {
    url = `https://app.ens.domains/${value}`;
  }

  const displayText =
    label ??
    (value.length > 14 ? `${value.slice(0, 6)}...${value.slice(-4)}` : value);

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`group inline-flex items-center gap-1 font-mono text-xs text-brand-muted transition-colors hover:text-brand-soft ${className}`}
      title={`View on ${type === "ens" ? "ENS" : "HashScan"}`}
    >
      <span>{displayText}</span>
      <ExternalLink className="h-3 w-3 opacity-60 transition-opacity group-hover:opacity-100" />
    </a>
  );
}
