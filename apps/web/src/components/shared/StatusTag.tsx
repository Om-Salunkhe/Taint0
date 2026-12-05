import React from "react";
import { Tag, type TagVariant } from "@taintzero/ui";

export type DomainTagType =
  | "Awaiting Bank Check"
  | "Quote Ready"
  | "Pending Approval"
  | "Blocked"
  | "Escrow Locked"
  | "Payment Verified"
  | "Settled"
  | "Claim Paid"
  | "Cancelled"
  | "Draft"
  | "Active"
  | "Expiring soon"
  | "Expired"
  | "Claimed"
  | "Void"
  | "Locked"
  | "Released"
  | "Paid"
  | "Rejected"
  | "Clean"
  | "Clean Salaried"
  | "Thin history"
  | "Mule-like"
  | "Rented Mule"
  | "Verified"
  | "Cautious"
  | "Balanced"
  | "Aggressive"
  | "Quote"
  | "Decline"
  | "Policy minted"
  | "Payout"
  | "Approval requested";

export interface StatusTagProps {
  status: string;
  size?: "sm" | "md";
  className?: string;
}

export function StatusTag({ status, size = "sm", className }: StatusTagProps) {
  let variant: TagVariant = "default";
  let dot = false;

  switch (status) {
    case "Settled":
    case "Claim Paid":
    case "Paid":
    case "Active":
    case "Clean":
    case "Clean Salaried":
    case "Verified":
    case "Released":
    case "Quote":
    case "Policy minted":
      variant = "success";
      dot = true;
      break;

    case "Quote Ready":
    case "Payment Verified":
    case "Balanced":
    case "Payout":
      variant = "brand";
      break;

    case "Awaiting Bank Check":
    case "Pending Approval":
    case "Escrow Locked":
    case "Approval requested":
    case "Thin history":
    case "Cautious":
      variant = "warning";
      break;

    case "Blocked":
    case "Decline":
    case "Mule-like":
    case "Rented Mule":
    case "Rejected":
    case "Cancelled":
    case "Void":
    case "Aggressive":
      variant = "danger";
      dot = status === "Blocked" || status === "Decline";
      break;

    default:
      variant = "neutral";
  }

  return (
    <Tag variant={variant} size={size} dot={dot} className={className}>
      {status}
    </Tag>
  );
}

/** A trade status the adapter already toned (see lib/adapters/trades.ts). */
export function ToneTag({
  tone,
  children,
  size = "sm",
}: {
  tone: "neutral" | "brand" | "success" | "warning" | "danger";
  children: React.ReactNode;
  size?: "sm" | "md";
}) {
  return (
    <Tag variant={tone} size={size} dot={tone === "warning" || tone === "danger"}>
      {children}
    </Tag>
  );
}
