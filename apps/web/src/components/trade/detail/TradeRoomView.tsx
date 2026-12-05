"use client";

import React, { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ErrorState, Skeleton } from "@taintzero/ui";
import { useTxTracker } from "@/components/shared/TxTracker";
import {
  useTradeAction,
  useTradeDetail,
  type TradeActionInput,
} from "@/lib/queries/trades";
import { useAccountState } from "@/lib/queries/account";
import { BankCheckStep } from "./BankCheckStep";
import { ClaimAndDisputeStep } from "./ClaimAndDisputeStep";
import { EscrowSettlementStep } from "./EscrowSettlementStep";
import { MatchedBuyersStep } from "./MatchedBuyersStep";
import { QuoteOutcomeStep } from "./QuoteOutcomeStep";
import { ReceiptDrawer } from "./ReceiptDrawer";
import { ShieldActiveStep } from "./ShieldActiveStep";
import {
  TradeLifecycleHeader,
  type HeaderQuickAction,
} from "./TradeLifecycleHeader";
import { TradeStatusTicketCard } from "./TradeStatusTicketCard";
import { TradeTimelineCard } from "./TradeTimelineCard";

export interface TradeRoomViewProps {
  tradeId: string;
}

export function TradeRoomView({ tradeId }: TradeRoomViewProps) {
  const reduceMotion = useReducedMotion();
  const { data, isLoading, isError, refetch } = useTradeDetail(tradeId);
  const { data: accountData } = useAccountState();
  const tradeAction = useTradeAction();
  const { startTx, updateStep } = useTxTracker();

  const [showHoldForm, setShowHoldForm] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl space-y-6">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <Skeleton className="h-52 w-full rounded-2xl" />
            <Skeleton className="h-64 w-full rounded-2xl" />
          </div>
          <div className="lg:col-span-5">
            <Skeleton className="h-[460px] w-full rounded-3xl" />
          </div>
        </div>
      </div>
    );
  }

  if (isError || !data?.trade) {
    return (
      <ErrorState
        title="Trade not found"
        message="Unable to load trade details."
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const { trade, policy, claim, matches, protocolMeta } = data;
  const activeRole = accountData?.activeAccount.role ?? "seller";
  const isBuyerRole = activeRole === "buyer";
  // Claims and the bank dispute letter belong to the seller only.
  const isClaimStage =
    trade.status === "Claim Paid" ||
    (trade.status === "Settled" && showHoldForm);
  const showShieldStep = isBuyerRole
    ? trade.status === "Settled" || trade.status === "Claim Paid"
    : trade.status === "Settled" && !showHoldForm;

  const runAction = async (
    title: string,
    action: TradeActionInput["action"],
    extra?: { passportCode?: string; holdId?: string },
  ) => {
    startTx(`tx-${action}`, title);
    updateStep("submitting");
    try {
      const updated = await tradeAction.mutateAsync({
        tradeId: trade.id,
        action,
        passportCode: extra?.passportCode,
        holdId: extra?.holdId,
      });
      updateStep(
        "confirmed",
        updated.claim?.txHash ??
          updated.policy?.txHash ??
          protocolMeta.hcsReceiptTx,
      );
      if (action === "file_claim") {
        setShowHoldForm(false);
      }
    } catch (err) {
      updateStep(
        "failed",
        undefined,
        err instanceof Error ? err.message : "Action failed",
      );
    }
  };

  const quickActions: HeaderQuickAction[] = [];
  if (trade.status === "Awaiting Bank Check") {
    quickActions.push(
      {
        label: "Test Clean",
        tone: "brand",
        disabled: tradeAction.isPending,
        onClick: () => {
          void runAction("Verify Clean Bank Proof", "submit_passport", {
            passportCode: "ZKTLS-HDFC-9941",
          });
        },
      },
      {
        label: "Test Thin",
        disabled: tradeAction.isPending,
        onClick: () => {
          void runAction("Verify Thin Bank Proof", "submit_passport", {
            passportCode: "ZKTLS-ICICI-4412",
          });
        },
      },
      {
        label: "Test Mule",
        tone: "danger",
        disabled: tradeAction.isPending,
        onClick: () => {
          void runAction("Verify Mule Bank Proof", "submit_passport", {
            passportCode: "ZKTLS-RENTED-MULE",
          });
        },
      },
    );
  } else if (trade.status === "Quote Ready" && isBuyerRole) {
    quickActions.push({
      label: "Simulate Lock",
      tone: "brand",
      disabled: tradeAction.isPending,
      onClick: () => {
        void runAction("Lock Escrow & Activate Cover", "buy_cover");
      },
    });
  } else if (trade.status === "Escrow Locked" && !isBuyerRole) {
    quickActions.push({
      label: "Simulate UPI",
      tone: "brand",
      disabled: tradeAction.isPending,
      onClick: () => {
        void runAction("Verify Inbound UPI", "simulate_upi");
      },
    });
  } else if (trade.status === "Payment Verified" && isBuyerRole) {
    quickActions.push({
      label: "Simulate Release",
      tone: "brand",
      disabled: tradeAction.isPending,
      onClick: () => {
        void runAction(`Release ${trade.tokenSymbol}`, "release_escrow");
      },
    });
  } else if (trade.status === "Settled" && !isBuyerRole) {
    quickActions.push({
      label: "Simulate Hold",
      tone: "danger",
      disabled: tradeAction.isPending,
      onClick: () => {
        void runAction("Verify Bank Hold & Payout", "file_claim", {
          holdId: "HOLD-HDFC-882109",
        });
      },
    });
  }

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="mx-auto w-full max-w-7xl space-y-6 pb-10"
    >
      <TradeLifecycleHeader trade={trade} quickActions={quickActions} />

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          {trade.status === "Awaiting Bank Check" &&
            (isBuyerRole ? (
              <BankCheckStep
                trade={trade}
                isPending={tradeAction.isPending}
                onVerifyBank={(passportCode) => {
                  void runAction("Verify Bank Account", "submit_passport", {
                    passportCode,
                  });
                }}
              />
            ) : (
              <MatchedBuyersStep
                trade={trade}
                matches={matches}
                isPending={tradeAction.isPending}
                onAccept={(match) => {
                  void runAction(
                    `Accept ${match.displayName}`,
                    "submit_passport",
                    { passportCode: match.passportCode },
                  );
                }}
              />
            ))}

          {(trade.status === "Quote Ready" ||
            trade.status === "Pending Approval" ||
            trade.status === "Blocked" ||
            trade.status === "Cancelled") && (
            <QuoteOutcomeStep
              trade={trade}
              isBuyerRole={isBuyerRole}
              isPending={tradeAction.isPending}
              onLockEscrow={() => {
                void runAction("Lock Escrow & Activate Cover", "buy_cover");
              }}
              onCloseTrade={() => {
                void runAction("Close Blocked Trade", "close_trade");
              }}
            />
          )}

          {(trade.status === "Escrow Locked" ||
            trade.status === "Payment Verified") && (
            <EscrowSettlementStep
              trade={trade}
              isBuyerRole={isBuyerRole}
              isPending={tradeAction.isPending}
              onConfirmUpi={() => {
                void runAction("Verify UPI Payment", "simulate_upi");
              }}
              onReleaseEscrow={() => {
                void runAction(
                  `Release ${trade.tokenSymbol}`,
                  "release_escrow",
                );
              }}
            />
          )}

          {showShieldStep && (
            <ShieldActiveStep
              trade={trade}
              isBuyerRole={isBuyerRole}
              onReportHold={() => setShowHoldForm(true)}
            />
          )}

          {isClaimStage && !isBuyerRole && (
            <ClaimAndDisputeStep
              trade={trade}
              claim={claim}
              isPending={tradeAction.isPending}
              onVerifyHold={(holdId) => {
                void runAction("Verify Bank Hold & Payout", "file_claim", {
                  holdId,
                });
              }}
              onCancelReport={
                trade.status === "Settled"
                  ? () => setShowHoldForm(false)
                  : undefined
              }
            />
          )}

          <TradeTimelineCard trade={trade} policy={policy} claim={claim} />
        </div>

        <div className="lg:sticky lg:top-24 lg:col-span-5">
          <TradeStatusTicketCard
            trade={trade}
            policy={policy}
            claim={claim}
            isBuyerRole={isBuyerRole}
            onOpenReceipt={() => setReceiptOpen(true)}
          />
        </div>
      </div>

      <ReceiptDrawer
        isOpen={receiptOpen}
        onClose={() => setReceiptOpen(false)}
        trade={trade}
        policy={policy}
        claim={claim}
      />
    </motion.div>
  );
}
