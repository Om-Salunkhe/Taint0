"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { HelpCircle, FileText, Shield } from "lucide-react";
import { toast } from "@taintzero/ui";
import { HelpDrawer } from "@/components/shared/HelpDrawer";
import { OrderFormCard } from "@/components/trade/OrderFormCard";
import { OrderPreviewCard } from "@/components/trade/OrderPreviewCard";
import { CreateTradeSkeleton } from "@/components/trade/CreateTradeSkeleton";
import { useTxTracker } from "@/components/shared/TxTracker";
import { useCreateTrade } from "@/lib/queries/trades";
import { useAccountState, useUpdateAccount } from "@/lib/queries/account";
import { TRADE_BUILDER_CONFIG } from "@/lib/mock/data";
import {
  tradeOrderSchema,
  type TradeOrderFormValues,
} from "@/lib/schemas/trade";
import type { TradeSide } from "@taintzero/types";

function CreateTradeContent() {
  const router = useRouter();
  const { startTx, updateStep } = useTxTracker();

  const config = TRADE_BUILDER_CONFIG;
  const { data: accountData } = useAccountState();
  const updateAccount = useUpdateAccount();
  const createTrade = useCreateTrade();

  const lastAccountIdRef = useRef<string | null>(null);

  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<"form" | "preview">("form");
  const [targetHighlight, setTargetHighlight] = useState<string | null>(null);
  const highlightTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const activeAccount = accountData?.activeAccount;

  const methods = useForm<TradeOrderFormValues>({
    resolver: zodResolver(tradeOrderSchema),
    defaultValues: {
      side: config.demoPreset.side,
      tokenSymbol: config.demoPreset.tokenSymbol,
      inrAmount: Number(config.demoPreset.inrAmount),
      rate: config.demoPreset.rate,
      coverWindow: config.demoPreset.coverWindow,
      upiId: "rajesh@okhdfcbank",
    },
    mode: "onChange",
  });

  const currentSide = methods.watch("side");

  useEffect(() => {
    if (!activeAccount) return;
    if (lastAccountIdRef.current === activeAccount.id) return;
    lastAccountIdRef.current = activeAccount.id;

    methods.setValue("side", activeAccount.role === "buyer" ? "buy" : "sell", {
      shouldValidate: true,
    });
  }, [activeAccount, methods]);

  const handleSideChange = (nextSide: TradeSide) => {
    methods.setValue("side", nextSide, { shouldValidate: true });

    const targetRole = nextSide === "buy" ? "buyer" : "seller";
    const targetAccount = accountData?.demoAccounts.find(
      (a) => a.role === targetRole
    );

    if (targetAccount && targetAccount.id !== activeAccount?.id) {
      const previousAccountId = activeAccount?.id ?? null;
      lastAccountIdRef.current = targetAccount.id;
      void updateAccount
        .mutateAsync({
          action: "switch_account",
          accountId: targetAccount.id,
        })
        .then(() => {
          toast.success(`Switched to ${targetAccount.label}`);
        })
        .catch(() => {
          lastAccountIdRef.current = previousAccountId;
          toast.error("Failed to switch profile");
        });
    }
  };

  const handleLoadDemoPreset = () => {
    methods.reset({
      side: currentSide,
      tokenSymbol: "USDT",
      inrAmount: currentSide === "buy" ? 45000 : 9000,
      rate: config.rateConfig.defaultRate,
      coverWindow: "90d",
      upiId: "rajesh@okhdfcbank",
    });
  };

  const handleJumpTo = (target: "amount" | "window" | "upi") => {
    setMobileTab("form");
    if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    setTargetHighlight(target);
    highlightTimeoutRef.current = setTimeout(() => {
      setTargetHighlight(null);
    }, 1200);

    setTimeout(() => {
      const el = document.getElementById(`field-${target}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  };

  const onSubmit = methods.handleSubmit(async (values) => {
    startTx(
      "tx-create-trade",
      values.side === "buy" ? "Create Buy Order" : "Create Protected Trade"
    );
    updateStep("submitting");

    const sellerAccount = accountData?.demoAccounts.find(
      (a) => a.role === "seller"
    );
    const buyerAccount = accountData?.demoAccounts.find(
      (a) => a.role === "buyer"
    );

    try {
      const result = await createTrade.mutateAsync({
        side: values.side,
        sellerId: sellerAccount?.id ?? "0.0.482910",
        sellerName: sellerAccount?.legalName ?? "Rajesh Kumar",
        buyerId:
          values.side === "buy" ? buyerAccount?.id ?? "0.0.491022" : undefined,
        amountInr: values.inrAmount,
        rate: values.rate,
        coverWindow: values.coverWindow,
        tokenSymbol: values.tokenSymbol,
        upiId: values.upiId,
      });

      updateStep(
        "confirmed",
        protocolMetaFallback(result.protocolMeta.hcsReceiptTx)
      );
      router.push(`/trades/${result.trade.id}`);
    } catch {
      updateStep("failed", undefined, "Could not create order");
    }
  });

  return (
    <FormProvider {...methods}>
      <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
              Create an order
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadDemoPreset}
              className="border-brand/30 bg-brand/10 text-brand-soft hover:bg-brand/20 flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors sm:flex-initial sm:px-3.5"
            >
              <span>
                {currentSide === "buy"
                  ? "Load ₹45,000 Demo"
                  : "Load ₹9,000 Demo"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsHelpOpen(true)}
              className="border-tint/[0.08] bg-tint/[0.02] text-foreground-muted hover:bg-tint/[0.05] hover:text-foreground flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors sm:flex-initial sm:px-3.5"
            >
              <HelpCircle className="text-brand-muted h-3.5 w-3.5" />
              <span>How P2P works</span>
            </button>
          </div>
        </div>

        <div className="border-tint/[0.08] bg-tint/[0.02] grid grid-cols-2 rounded-xl border p-1 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileTab("form")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              mobileTab === "form"
                ? "bg-surface-elevated text-foreground shadow-sm"
                : "text-muted hover:text-foreground"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Order Details</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("preview")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              mobileTab === "preview"
                ? "bg-surface-elevated text-foreground shadow-sm"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            <span>Shield Ticket</span>
          </button>
        </div>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
          <div
            className={`space-y-4 lg:col-span-7 ${
              mobileTab === "form" ? "block" : "hidden lg:block"
            }`}
          >
            <OrderFormCard
              onSideChange={handleSideChange}
              onSubmit={onSubmit}
              isSubmitting={createTrade.isPending}
              targetHighlight={targetHighlight}
              onSwitchToPreview={() => setMobileTab("preview")}
            />
          </div>

          <div
            className={`lg:sticky lg:top-24 lg:col-span-5 ${
              mobileTab === "preview" ? "block" : "hidden lg:block"
            }`}
          >
            <OrderPreviewCard onJumpTo={handleJumpTo} />
          </div>
        </div>
      </div>

      <HelpDrawer
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        title="P2P Freeze Cover Guide"
        steps={config.helpSteps}
      />
    </FormProvider>
  );
}

function protocolMetaFallback(txHash: string): string {
  return txHash;
}

export function CreateTradePage() {
  return (
    <Suspense fallback={<CreateTradeSkeleton />}>
      <CreateTradeContent />
    </Suspense>
  );
}
