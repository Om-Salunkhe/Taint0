"use client";

import React from "react";
import { Drawer } from "@taintzero/ui";
import type { ClaimRecord, PolicyRecord, TradeRecord } from "@taintzero/types";
import { CopyField } from "@/components/shared/CopyField";
import { ExplorerLink } from "@/components/shared/ExplorerLink";

export interface ReceiptDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  trade: TradeRecord;
  policy: PolicyRecord | null;
  claim: ClaimRecord | null;
}

export function ReceiptDrawer({
  isOpen,
  onClose,
  trade,
  policy,
  claim,
}: ReceiptDrawerProps) {
  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="On-Chain Receipt"
      description={`Verification records for ${trade.id}`}
      width="md"
    >
      <dl className="divide-tint/[0.06] border-tint/[0.08] bg-surface-inset divide-y rounded-xl border px-4 text-xs">
        <div className="flex items-center justify-between gap-2 py-3">
          <dt className="text-muted">Trade ID</dt>
          <dd className="text-foreground font-mono font-semibold">
            {trade.id}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2 py-3">
          <dt className="text-muted">Payment Reference</dt>
          <dd>
            <CopyField value={trade.upiReference} />
          </dd>
        </div>

        {policy && (
          <>
            <div className="flex items-center justify-between gap-2 py-3">
              <dt className="text-muted">Policy NFT</dt>
              <dd>
                <CopyField value={policy.policyNftId} />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 py-3">
              <dt className="text-muted">Escrow Proof</dt>
              <dd>
                <ExplorerLink
                  type="tx"
                  value={policy.txHash}
                  label="HashScan Receipt"
                />
              </dd>
            </div>
          </>
        )}

        {claim && (
          <>
            <div className="flex items-center justify-between gap-2 py-3">
              <dt className="text-muted">Hold Reference</dt>
              <dd>
                <CopyField value={claim.holdId} />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 py-3">
              <dt className="text-muted">Claim Payout Proof</dt>
              <dd>
                <ExplorerLink
                  type="tx"
                  value={claim.txHash}
                  label="HashScan Receipt"
                />
              </dd>
            </div>
          </>
        )}
      </dl>
    </Drawer>
  );
}
