"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import { useCreateTrade, type CreateTradeInput } from "@/lib/queries/trades";
import { useAccountState, useUpdateAccount } from "@/lib/queries/account";
import { useTradeBuilderConfig } from "@/lib/queries/config";
import { fiatToCrypto, quoteSell, underwriterTier } from "@/lib/pricing/cover";
import {
  buildTradeOrderSchema,
  type TradeOrderFormValues,
} from "@/lib/schemas/trade";
import type {
  CoverPricing,
  TradeBuilderConfig,
  TradeSide,
} from "@taintzero/types";
import type { JumpTarget } from "./formParts";
import { TradeConfigProvider } from "./TradeConfigContext";

type Token = "USDT" | "USDC";

/** Form values for a side from a preset. Switching side resets: the two forms share no fields but the token. */
function valuesFor(
  preset:
    | TradeBuilderConfig["orderDefaults"]
    | TradeBuilderConfig["demoPreset"],
  side: TradeSide,
  tokenSymbol: Token,
): TradeOrderFormValues {
  return side === "buy"
    ? { side, tokenSymbol, ...preset.buy }
    : { side, tokenSymbol, ...preset.sell };
}

function CreateTradeContent({ config }: { config: TradeBuilderConfig }) {
  const router = useRouter();
  const { startTx, updateStep } = useTxTracker();

  const defaultToken = config.tokens[0]?.id ?? "USDT";
  const schema = useMemo(
    () => buildTradeOrderSchema(config.limits),
    [config.limits],
  );
  const { data: accountData } = useAccountState();
  const updateAccount = useUpdateAccount();
  const createTrade = useCreateTrade();

  const lastAccountIdRef = useRef<string | null>(null);

  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<"form" | "preview">("form");
  const [targetHighlight, setTargetHighlight] = useState<JumpTarget | null>(
    null,
  );
  const highlightTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const activeAccount = accountData?.activeAccount;

  const methods = useForm<TradeOrderFormValues>({
    resolver: zodResolver(schema),
    defaultValues: valuesFor(
      config.orderDefaults,
      config.orderDefaults.side,
      defaultToken,
    ),
    mode: "onChange",
  });

  const currentSide = methods.watch("side");

  const resetToSide = useCallback(
    (side: TradeSide) => {
      if (methods.getValues("side") === side) return;
      methods.reset(
        valuesFor(config.orderDefaults, side, methods.getValues("tokenSymbol")),
      );
    },
    [methods, config.orderDefaults],
  );

  useEffect(() => {
    if (!activeAccount) return;
    if (lastAccountIdRef.current === activeAccount.id) return;
    lastAccountIdRef.current = activeAccount.id;
    resetToSide(activeAccount.role === "buyer" ? "buy" : "sell");
  }, [activeAccount, resetToSide]);

  const handleSideChange = (nextSide: TradeSide) => {
    resetToSide(nextSide);

    const targetRole = nextSide === "buy" ? "buyer" : "seller";
    const targetAccount = accountData?.demoAccounts.find(
      (a) => a.role === targetRole,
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
    methods.reset(
      valuesFor(
        config.demoPreset,
        currentSide,
        methods.getValues("tokenSymbol"),
      ),
    );
  };

  const handleJumpTo = (target: JumpTarget) => {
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
      values.side === "buy"
        ? "Create Buy Order"
        : "Create Protected Sell Order",
    );
    updateStep("submitting");

    const sellerAccount = accountData?.demoAccounts.find(
      (a) => a.role === "seller",
    );
    const buyerAccount = accountData?.demoAccounts.find(
      (a) => a.role === "buyer",
    );

    if (!sellerAccount || !buyerAccount) {
      updateStep("failed", undefined, "Account details are still loading");
      return;
    }

    try {
      const result = await createTrade.mutateAsync(
        toCreateTradeInput(values, config.pricing, {
          sellerId: sellerAccount.id,
          sellerName: sellerAccount.legalName,
          buyerId: buyerAccount.id,
        }),
      );

      updateStep("confirmed", result.protocolMeta.hcsReceiptTx);
      router.push(`/trades/${result.trade.id}`);
    } catch {
      updateStep("failed", undefined, "Could not create order");
    }
  });

  return (
    <TradeConfigProvider value={config}>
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
                    ? `Load ₹${config.demoPreset.buy.fiatAmount.toLocaleString(
                        "en-IN",
                      )} Demo`
                    : `Load ${
                        config.demoPreset.sell.cryptoAmount
                      } ${methods.getValues("tokenSymbol")} Demo`}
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
    </TradeConfigProvider>
  );
}

/** Form values → API input. The seller's numbers come from the same quote the form showed. */
function toCreateTradeInput(
  values: TradeOrderFormValues,
  pricing: CoverPricing,
  parties: { sellerId: string; sellerName: string; buyerId: string },
): CreateTradeInput {
  const base = {
    sellerId: parties.sellerId,
    sellerName: parties.sellerName,
    tokenSymbol: values.tokenSymbol,
    rate: pricing.agentRateInr,
  };

  if (values.side === "buy") {
    return {
      ...base,
      side: "buy",
      buyerId: parties.buyerId,
      amountInr: values.fiatAmount,
      amountCrypto: fiatToCrypto(pricing, values.fiatAmount),
    };
  }

  const q = quoteSell(pricing, values);
  return {
    ...base,
    side: "sell",
    amountInr: q.receiveInr,
    amountCrypto: q.soldCrypto,
    coverWindow: values.coverWindow,
    upiId: values.upiId,
    cover: {
      underwriter: values.underwriter,
      premiumSource: values.premiumSource,
      premiumPct: q.premiumPct,
      premiumCrypto: q.premiumCrypto,
      buyerLockPct: underwriterTier(pricing, values.underwriter)
        ?.buyerLockPct ?? {
        min: 0,
        max: 0,
      },
    },
  };
}

function CreateTradeLoader() {
  const { data: config, isError, refetch } = useTradeBuilderConfig();

  if (isError) {
    return (
      <div className="text-muted mx-auto max-w-md py-16 text-center text-sm">
        <p>Could not load the order form.</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="text-brand-soft mt-3 text-xs font-medium underline"
        >
          Try again
        </button>
      </div>
    );
  }
  if (!config) return <CreateTradeSkeleton />;
  return <CreateTradeContent config={config} />;
}

export function CreateTradePage() {
  return (
    <Suspense fallback={<CreateTradeSkeleton />}>
      <CreateTradeLoader />
    </Suspense>
  );
}
