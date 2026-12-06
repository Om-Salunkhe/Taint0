"use client";

import React, { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import {
  Calendar,
  Coins,
  Gauge,
  Landmark,
  PiggyBank,
  QrCode,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toast } from "@taintzero/ui";
import type { AgentAccountsResponse, AgentsDashboardResponse, InsurerKey, InsurerTerms, TradeConfig } from "@taintzero/types";
import { useCreateTrade } from "@/lib/queries/trades";
import { useMatches, useTradeWithBuyer } from "@/lib/queries/listings";
import { getModelColor, getModelKey } from "@/lib/agents/models";
import { UPI_ID, buildSellSchema, saleInr, type SellFormValues } from "@/lib/schemas/trade";
import {
  EASE,
  Field,
  FieldError,
  Highlight,
  Notice,
  Segmented,
  bpsPct,
  formatInr,
  formatUsdc,
  hoursLabel,
  inputBase,
  type JumpTarget,
} from "./formParts";
import { LiveValue, Swap, type TicketRow } from "./OrderTicket";
import type { Loaded, OrderSpec } from "./orderSpec";
import { InlineError } from "@/components/shared/QueryErrors";
import { sameWallet, useTradeWallet } from "@/lib/wallet/useTradeWallet";
import { shortAddress } from "@/lib/wallet/format";

const CHANGE = { shouldValidate: true, shouldDirty: true } as const;

/** Cover-length choices inside the contract's range: a day, the pricing base, a month, the maximum. */
function coverPresets(config: TradeConfig): number[] {
  const min = config.coverDuration.minHours ?? 1;
  const max = config.coverDuration.maxHours ?? config.tradeLimits.maxCoverHours;
  const hours = [1, config.coverDuration.baseDays, 30, Math.floor(max / 24)].map((d) => d * 24);
  return [...new Set(hours)].filter((h) => h >= min && h <= max).sort((a, b) => a - b);
}

/** The sell side of the order page: a protected sale of USDC at the seller's price. */
export function useSellOrder({
  config,
  accounts: accountsQuery,
  agents: agentsQuery,
  highlight,
  offline,
}: {
  config: TradeConfig;
  accounts: Loaded<AgentAccountsResponse>;
  agents: Loaded<AgentsDashboardResponse>;
  highlight: JumpTarget | null;
  /** The agents are down: balances and insurer capacity can't be read, and the page says so once, at the top. */
  offline: boolean;
}): OrderSpec {
  const router = useRouter();
  const createTrade = useCreateTrade();
  const schema = useMemo(() => buildSellSchema(config), [config]);
  const presets = useMemo(() => coverPresets(config), [config]);

  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors, isValid },
  } = useForm<SellFormValues>({
    resolver: zodResolver(schema),
    mode: "onChange",
    defaultValues: {
      cover: "auto",
      lead: "auto",
      coverHours: presets.includes(config.coverDuration.baseDays * 24)
        ? config.coverDuration.baseDays * 24
        : presets[0],
    },
  });
  const values = useWatch({ control });
  const amountUsdc = Number(values.amountUsdc) || 0;
  const priceInr = Number(values.priceInr) || 0;
  const coverHours = Number(values.coverHours) || 0;
  const auto = !values.cover || values.cover === "auto";
  const coverPct = auto ? config.seller.preferredCoverPct : Number(values.cover);
  const lead = values.lead && values.lead !== "auto" ? (values.lead as InsurerKey) : undefined;
  const leadName = config.insurers.find((i) => i.key === lead)?.name;

  const inr = saleInr(amountUsdc, priceInr);
  // The QR code is drawn from the UPI ID once it is well formed.
  const upiReady = !errors.upiId && UPI_ID.test(values.upiId?.trim() ?? "");
  const maxFee = (amountUsdc * config.seller.maxFeeBps) / 10_000;
  const [lockMinBps, lockMaxBps] = useMemo(() => {
    const locks = Object.values(config.lockBpsByGroup);
    return [Math.min(...locks), Math.max(...locks)];
  }, [config.lockBpsByGroup]);
  const lockMin = (amountUsdc * lockMinBps) / 10_000;
  const lockMax = (amountUsdc * lockMaxBps) / 10_000;
  const coverNeeded = (amountUsdc * coverPct) / 100;

  const accounts = accountsQuery.data;
  const agents = agentsQuery.data;
  // Only an error with nothing to show counts; a failed refresh keeps the last data. Offline, the page banner already
  // says why, so these show as unavailable without their own error boxes.
  const accountsFailed = !accounts && (offline || accountsQuery.error !== null);
  const agentsFailed = !agents && (offline || agentsQuery.error !== null);

  // The seller connects the seller's wallet before a trade: the agents sign for that account, and the dispute letter
  // asks the same wallet to sign. A different wallet opens the account view so the seller can switch.
  const wallet = useTradeWallet();
  const sellerAddress = accounts?.seller.evmAddress;
  const walletGate: OrderSpec["submit"]["gate"] = !wallet.address
    ? { label: "Connect wallet to sell", onClick: wallet.openWallet }
    : sellerAddress && !sameWallet(wallet.address, sellerAddress)
      ? { label: `Switch to the seller's wallet ${shortAddress(sellerAddress)}`, onClick: wallet.openWallet }
      : undefined;

  // The room each insurer has left, as the agents compute it: its stop line of the pool, less what it has promised,
  // capped by the pool contract's per-share limit.
  // Only recomputed when the insurers' data refreshes, not on every keystroke.
  const room = useMemo(
    () =>
      agents?.insurers.reduce((sum, i) => {
        if (!i.pool || i.paused) return sum;
        const caps = config.insurers.find((c) => c.key === i.key)?.pool;
        const left = Math.max(0, (i.pool.balanceUsdc * i.settings.stopLinePct) / 100 - i.pool.promisedUsdc);
        return sum + (caps ? Math.min(left, caps.maxPerTradeUsdc) : left);
      }, 0),
    [agents, config.insurers],
  );

  const balance = accounts?.seller.usdcBalance.value;
  const balanceError = accounts?.seller.usdcBalance.error;
  const debt = accounts?.seller.debtUsdc.value;
  const insurerApproval = config.insurers.filter((i) => inr > i.approvalAboveInr).map((i) => i.name);

  const onSubmit = handleSubmit(async (v) => {
    try {
      const created = await createTrade.mutateAsync({
        amountUsdc: v.amountUsdc,
        amountInr: saleInr(v.amountUsdc, v.priceInr),
        coverHours: v.coverHours,
        coverPct: v.cover === "auto" ? undefined : Number(v.cover),
        leadInsurer: v.lead === "auto" ? undefined : (v.lead as InsurerKey),
        buyerName: v.buyerName || undefined,
        sellerUpiId: v.upiId,
        sellerUpiName: v.upiName || undefined,
      });
      if (created.reduced) {
        toast.success(`Trade opened for ${formatUsdc(created.amountUsdc)} USDC, reduced so the fees fit your balance`);
      } else {
        toast.success("Trade opened. Next, the buyer verifies their bank.");
      }
      router.push(`/trades/${created.tradeId}`);
    } catch (err) {
      // The reason stays under the submit button (submit.error); the toast is the heads-up.
      toast.error((err as Error).message);
    }
  });

  const rows: TicketRow[] = [
    {
      key: "cover",
      icon: <Calendar className="h-4 w-4" />,
      label: "Cover period",
      target: "cover",
      swapKey: `h-${coverHours}`,
      value: coverHours ? hoursLabel(coverHours) : <span className="text-foreground-secondary text-xs">Choose a length</span>,
    },
    {
      key: "level",
      icon: <ShieldCheck className="h-4 w-4" />,
      label: "Cover level",
      target: "level",
      swapKey: `l-${values.cover}`,
      value: (
        <>
          <span>{auto ? "Auto" : `${coverPct}%`}</span>
          <span className="bg-tint/[0.08] text-foreground-muted rounded px-1.5 py-0.5 font-mono text-[11px] font-normal">
            {formatUsdc(coverNeeded)} USDC
          </span>
        </>
      ),
    },
    {
      key: "insurers",
      icon: <Landmark className="h-4 w-4" />,
      label: "Insurers quoting",
      target: "insurer",
      swapKey: `lead-${lead ?? "auto"}`,
      value: (
        <span className="flex items-center gap-1.5">
          <span className="flex -space-x-1">
            {config.insurers.map((i) => (
              <span
                key={i.key}
                title={i.name}
                className="ring-canvas h-2.5 w-2.5 rounded-full ring-2"
                style={{ backgroundColor: getModelColor(getModelKey(i.key)) }}
              />
            ))}
          </span>
          <span>{leadName ? `${leadName} leads` : config.insurers.map((i) => i.name).join(" · ")}</span>
        </span>
      ),
    },
    {
      key: "fee",
      icon: <Coins className="h-4 w-4" />,
      label: "Most you pay in fees",
      target: "amount",
      swapKey: "fee",
      value: (
        <span className="font-mono text-xs tabular-nums">
          {formatUsdc(maxFee)} USDC · {bpsPct(config.seller.maxFeeBps)} cap
        </span>
      ),
    },
  ];

  const protectedRows: TicketRow[] = [
    {
      key: "upi",
      icon: <QrCode className="h-4 w-4" />,
      label: "Buyer pays you",
      target: "upi",
      swapKey: `upi-${upiReady}`,
      value: upiReady ? (
        <span className="font-mono text-xs tabular-nums">{formatInr(inr)} · UPI QR</span>
      ) : (
        <span className="text-foreground-secondary text-xs">Add your UPI ID</span>
      ),
    },
    {
      key: "bank",
      icon: <Users className="h-4 w-4" />,
      label: "Buyer verification",
      target: "buyer",
      value: <span className="text-foreground-secondary text-xs">Private bank check</span>,
    },
    {
      key: "lock",
      icon: <PiggyBank className="h-4 w-4" />,
      label: "Held from the buyer",
      swapKey: "lock",
      value: (
        <span className="font-mono text-xs tabular-nums">
          {formatUsdc(lockMin)}–{formatUsdc(lockMax)} USDC
        </span>
      ),
    },
    {
      key: "room",
      icon: <Gauge className="h-4 w-4" />,
      label: "Insurer capacity",
      swapKey: agentsFailed ? "err" : room === undefined ? "loading" : "room",
      value: agentsFailed ? (
        <span className="text-foreground-secondary text-xs">Unavailable</span>
      ) : room === undefined ? null : room > 0 ? (
        <LiveValue>{formatUsdc(room)} USDC</LiveValue>
      ) : (
        <span className="text-warning-light text-xs">None left</span>
      ),
    },
  ];

  const fields = (
    <div className="space-y-5 sm:space-y-6">
        <Highlight id="amount" active={highlight === "amount"}>
          <Field label="You sell" hint={`${config.token.symbol} · ${config.token.tokenId}`}>
            <div className={`${inputBase} focus-within:border-brand flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3.5`}>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                {...register("amountUsdc")}
                placeholder="0.00"
                aria-label="USDC to sell"
                className="text-foreground placeholder:text-subtle w-full min-w-0 bg-transparent text-xl font-semibold tabular-nums focus:outline-none sm:text-2xl"
              />
              <span className="bg-tint/[0.06] text-foreground shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium sm:px-3 sm:py-2 sm:text-sm">
                {config.token.symbol}
              </span>
            </div>
            <div className="text-muted mt-1.5 flex items-center justify-between text-xs">
              <span className="font-mono tabular-nums">
                {accountsFailed ? (
                  <span>Balance unavailable</span>
                ) : balance === undefined ? (
                  <span className="bg-tint/[0.08] inline-block h-3 w-28 animate-pulse rounded align-middle" />
                ) : balance === null ? (
                  <span className="text-warning-light" title={balanceError}>
                    Balance unavailable
                  </span>
                ) : (
                  `Balance ${formatUsdc(balance)} USDC`
                )}
              </span>
              <span>Max {config.tradeLimits.maxAmountUsdc.toLocaleString("en-IN")} USDC</span>
            </div>
            <FieldError message={errors.amountUsdc?.message} />
          </Field>
        </Highlight>

        <Highlight id="price" active={highlight === "price"}>
          <Field label="Your price" hint="₹ the buyer pays per USDC">
            <div className={`${inputBase} focus-within:border-brand flex items-center gap-2 px-3 py-2.5 sm:px-4`}>
              <span className="text-muted font-semibold">₹</span>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                {...register("priceInr")}
                placeholder="0.00"
                aria-label="Price in rupees per USDC"
                className="text-foreground placeholder:text-subtle w-full min-w-0 bg-transparent text-base font-semibold tabular-nums focus:outline-none"
              />
              <span className="text-muted text-xs">/ USDC</span>
            </div>
            <FieldError message={errors.priceInr?.message} />
          </Field>
        </Highlight>

        <Highlight id="upi" active={highlight === "upi"}>
          <Field label="Your UPI ID" hint="The buyer pays you here">
            <div className="grid gap-2 sm:grid-cols-[3fr_2fr]">
              <input
                type="text"
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                {...register("upiId")}
                placeholder="name@bank"
                aria-label="Your UPI ID"
                className={`${inputBase} h-11 w-full px-3 font-mono text-xs font-medium sm:h-12 sm:px-4 sm:text-sm`}
              />
              <input
                type="text"
                autoComplete="name"
                {...register("upiName")}
                placeholder="Name (optional)"
                aria-label="Name shown in UPI apps"
                className={`${inputBase} h-11 w-full px-3 text-xs font-medium sm:h-12 sm:px-4 sm:text-sm`}
              />
            </div>
            <FieldError message={errors.upiId?.message ?? errors.upiName?.message} />
          </Field>
        </Highlight>

        <Highlight id="cover" active={highlight === "cover"}>
          <Field label="Cover period" hint={`Costs more beyond ${config.coverDuration.baseDays} days`}>
            {presets.length > 0 ? (
              <Segmented
                ariaLabel="Cover period"
                layoutId="cover-period"
                value={String(coverHours)}
                onChange={(h) => setValue("coverHours", Number(h), CHANGE)}
                options={presets.map((h) => ({ value: String(h), label: hoursLabel(h) }))}
              />
            ) : (
              <p className="text-muted text-xs">Cover lengths couldn&apos;t be read from the contracts. Try again in a minute.</p>
            )}
            <FieldError message={errors.coverHours?.message} />
          </Field>
        </Highlight>

        <Highlight id="level" active={highlight === "level"}>
          <Field label="Cover level" hint="How much of the trade is covered">
            <Segmented
              ariaLabel="Cover level"
              layoutId="cover-level"
              value={values.cover ?? "auto"}
              onChange={(c) => setValue("cover", c, CHANGE)}
              options={[
                { value: "auto", label: "Auto" },
                ...config.coverLevels.map((l) => ({ value: String(l), label: `${l}%` })),
              ]}
            />
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={auto ? "auto" : values.cover}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: EASE }}
                className="text-muted mt-2 text-xs leading-relaxed"
              >
                {auto
                  ? `Your agent aims for ${config.seller.preferredCoverPct}%, goes to ${config.seller.upgradeCoverPct}% if it costs at most ${bpsPct(config.seller.upgradeMaxExtraBps)} more, and settles for ${config.seller.fallbackCoverPct}% only if nothing else is available.`
                  : `Exactly ${values.cover}%. If the insurers can't cover it, the trade is declined.`}
              </motion.p>
            </AnimatePresence>
          </Field>
        </Highlight>

        <Highlight id="insurer" active={highlight === "insurer"}>
          <Field label="Insurer" hint="Leads your cover">
            <InsurerPicker
              insurers={config.insurers}
              value={lead}
              onChange={(k) => setValue("lead", k ?? "auto", CHANGE)}
            />
          </Field>
        </Highlight>

        <Highlight id="buyer" active={highlight === "buyer"}>
          <Field label="Buyer's name" hint="Optional · checked against their bank">
            <input
              type="text"
              {...register("buyerName")}
              placeholder="As on the buyer's bank account"
              className={`${inputBase} h-11 w-full px-3 text-xs font-medium sm:h-12 sm:px-4 sm:text-sm`}
            />
          </Field>
        </Highlight>
    </div>
  );

  return {
    fields,
    position: [
      { label: "Locked in escrow", value: `${formatUsdc(amountUsdc)} USDC` },
      { label: "Most you pay in fees", value: `${formatUsdc(maxFee)} USDC`, sub: bpsPct(config.seller.maxFeeBps) },
      { label: "Total from wallet, at most", value: `${formatUsdc(amountUsdc + maxFee)} USDC` },
      { label: "You receive", value: formatInr(inr), sub: "via UPI" },
    ],
    submit: {
      onSubmit,
      isValid,
      isPending: createTrade.isPending,
      idleLabel: "Open protected trade",
      incompleteLabel: "Fill in the order to continue",
      pendingLabel: "Opening trade…",
      error: createTrade.error?.message ?? null,
      gate: walletGate,
    },
    ticket: {
      side: "sell",
      badge: coverHours ? `Cover · ${hoursLabel(coverHours)}` : "Seller sets cover",
      eyebrow: "Seller wants to protect",
      primary: { value: amountUsdc, decimals: 2, suffix: ` ${config.token.symbol}` },
      secondary: { value: inr, decimals: 0, prefix: "≈ ₹" },
      rate: priceInr,
      rows,
      protectedRows,
    },
    aside: (
      <div className="space-y-4">
      <div className="space-y-2">
        {accountsFailed && !offline && (
          <InlineError
            message={`Couldn't load your balance, so it isn't checked here. ${accountsQuery.error?.message ?? ""}`}
            onRetry={accountsQuery.retry}
            busy={accountsQuery.busy}
          />
        )}
        {agentsFailed && !offline && (
          <InlineError
            message={`Couldn't load the insurers, so their capacity isn't shown. ${agentsQuery.error?.message ?? ""}`}
            onRetry={agentsQuery.retry}
            busy={agentsQuery.busy}
          />
        )}
        <AnimatePresence initial={false}>
          {!config.contractsReady && (
            <Notice key="contracts" tone="warning">
              The contracts aren&apos;t deployed yet, so trades can&apos;t be opened.
            </Notice>
          )}
          {debt != null && debt > 0 && (
            <Notice key="debt" tone="warning">
              You owe {formatUsdc(debt)} USDC from a past claim. Repay it before buying new cover.
            </Notice>
          )}
          {balance != null && amountUsdc > 0 && balance < amountUsdc + maxFee && (
            <Notice key="balance" tone="warning">
              Your balance is {formatUsdc(balance)} USDC. Your agent will reduce the sale so the USDC and fees fit.
            </Notice>
          )}
          {room !== undefined && amountUsdc > 0 && room < coverNeeded && (
            <Notice key="room" tone="warning">
              Insurers can cover about {formatUsdc(room)} USDC more right now, and this needs{" "}
              {formatUsdc(coverNeeded)} USDC. Expect partial cover or a decline.
            </Notice>
          )}
          {inr > config.seller.approvalAboveInr && (
            <Notice key="approval" tone="info">
              Above {formatInr(config.seller.approvalAboveInr)}, you approve the cover before your agent buys it.
            </Notice>
          )}
          {insurerApproval.length > 0 && (
            <Notice key="insurer-approval" tone="info">
              {insurerApproval.join(", ")} need{insurerApproval.length === 1 ? "s" : ""} a team member&apos;s approval
              at this size, so quotes may take longer.
            </Notice>
          )}
        </AnimatePresence>
      </div>

      {!offline && (
        <MatchedBuyers
          amountUsdc={amountUsdc}
          coverPct={coverPct}
          coverHours={coverHours}
          pickedCover={auto ? undefined : coverPct}
          lead={lead}
          upi={upiReady ? { id: values.upiId!.trim(), name: values.upiName?.trim() || undefined } : undefined}
          walletGate={walletGate}
        />
      )}
      </div>
    ),
  };
}

function MatchedBuyers({
  amountUsdc,
  coverPct,
  coverHours,
  pickedCover,
  lead,
  upi,
  walletGate,
}: {
  amountUsdc: number;
  coverPct: number;
  coverHours: number;
  /** The seller's own cover level; the seller agent's rule decides when it is left out. */
  pickedCover?: number;
  /** The insurer the seller picked to lead the cover. */
  lead?: InsurerKey;
  /** The seller's UPI ID from the form, once well formed: the trade's payment QR code. */
  upi?: { id: string; name?: string };
  /** The seller's wallet step, as on the main button. */
  walletGate?: OrderSpec["submit"]["gate"];
}) {
  const sale = amountUsdc > 0 && coverHours > 0 ? { amountUsdc, coverPct, coverHours } : null;
  const { data, isLoading, isError, error, refetch, isFetching } = useMatches(sale);
  const router = useRouter();
  const tradeWith = useTradeWithBuyer();
  // What stops a pick: the seller's wallet first, then the UPI ID the buyer pays to.
  const blocker = walletGate?.label ?? (upi ? undefined : "Add your UPI ID above to trade");
  const pick = async (listingId: string) => {
    if (walletGate) return walletGate.onClick?.();
    if (!upi) return;
    try {
      const t = await tradeWith.mutateAsync({
        listingId,
        amountUsdc,
        coverHours,
        ...(pickedCover ? { coverPct: pickedCover } : {}),
        ...(lead ? { leadInsurer: lead } : {}),
        sellerUpiId: upi.id,
        ...(upi.name ? { sellerUpiName: upi.name } : {}),
      });
      toast.success(t.verificationUrl ? "Trade started: the buyer proves their bank account for it" : "Trade started on the buyer's fresh bank proof");
      router.push(`/trades/${encodeURIComponent(t.tradeId)}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <AnimatePresence initial={false}>
      {sale && (
        <motion.section
          key="matches"
          layout
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
          transition={{ duration: 0.35, ease: EASE }}
          className="border-tint/[0.08] bg-surface space-y-2 rounded-2xl border p-4 sm:p-5"
        >
          <h2 className="text-foreground text-xs font-semibold">Matching buyers</h2>
          {isLoading ? (
            <ul className="space-y-2 py-1">
              {[0, 1].map((i) => (
                <li key={i} className="flex items-center justify-between gap-3">
                  <span className="bg-tint/[0.08] h-3.5 w-36 animate-pulse rounded" />
                  <span className="bg-tint/[0.08] h-3.5 w-24 animate-pulse rounded" />
                </li>
              ))}
            </ul>
          ) : isError && !data ? (
            <InlineError message={error.message} onRetry={() => void refetch()} busy={isFetching} />
          ) : !data?.length ? (
            <p className="text-muted text-xs">No verified buyer fits this sale yet.</p>
          ) : (
            <ul className="divide-line-subtle divide-y text-xs">
              {data.map((m, i) => (
                <motion.li
                  key={m.listingId}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.3, ease: EASE, delay: i * 0.05 }}
                  className="space-y-2 py-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-foreground font-medium">
                      Group {m.group} · ₹{(m.pricePaisePerUsdc / 100).toFixed(2)}/USDC
                    </span>
                    {m.proofFresh && <span className="text-success-light text-[11px]">bank proof fresh</span>}
                  </div>
                  {m.offers && (
                    <ul className="space-y-0.5">
                      {m.offers.map((o) => (
                        <li key={o.insurer} className="text-muted flex justify-between gap-3 font-mono tabular-nums">
                          <span className="capitalize">{o.insurer}</span>
                          <span>{"refused" in o ? o.refused : `${o.coverPct}% cover · ${bpsPct(o.feeBps)} premium · ${bpsPct(o.lockBps)} locked`}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-foreground-secondary font-mono tabular-nums">
                      best ~{bpsPct(m.fee.feeBps)} ({m.fee.insurer})
                      {m.fee.lockBps !== undefined && ` · buyer gets ${((amountUsdc * (10_000 - m.fee.lockBps)) / 10_000).toFixed(2)} USDC now`}
                    </span>
                    <button
                      type="button"
                      onClick={() => void pick(m.listingId)}
                      disabled={tradeWith.isPending || (!walletGate && !upi)}
                      title={blocker}
                      className="bg-tint/[0.06] hover:bg-tint/[0.1] text-foreground rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-60"
                    >
                      {walletGate ? walletGate.label : "Trade with this buyer"}
                    </button>
                  </div>
                </motion.li>
              ))}
            </ul>
          )}
          <p className="text-muted text-[11px]">
            {!walletGate && !upi
              ? "Add your UPI ID above: the buyer pays you there."
              : "Every buyer here passed a bank check. Fees are estimates, not quotes: the insurers quote live once you pick a buyer."}
          </p>
        </motion.section>
      )}
    </AnimatePresence>
  );
}

/**
 * Auto or one insurer, as text: the raised pill slides to the pick, and one line under it morphs to that insurer's
 * terms (from the agents' config). A picked insurer leads the cover; the seller's agent fills the rest cheapest first.
 */
function InsurerPicker({
  insurers,
  value,
  onChange,
}: {
  insurers: InsurerTerms[];
  value?: InsurerKey;
  onChange: (key: InsurerKey | undefined) => void;
}) {
  const picked = insurers.find((i) => i.key === value);
  return (
    <div>
      <Segmented
        ariaLabel="Insurer"
        layoutId="insurer-pick"
        value={value ?? "auto"}
        onChange={(k) => onChange(k === "auto" ? undefined : (k as InsurerKey))}
        options={[{ value: "auto", label: "Auto" }, ...insurers.map((i) => ({ value: i.key, label: i.name }))]}
      />
      <p className="text-muted mt-2 min-h-[1rem] text-[11px]">
        <Swap id={picked?.key ?? "auto"} className="gap-1.5">
          {picked ? (
            <>
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: getModelColor(getModelKey(picked.key)) }}
              />
              <span className="font-mono">{picked.ens}</span>
              <span>
                · <span className="capitalize">{picked.style}</span> · groups {picked.groups.join(", ")} · up to{" "}
                {formatInr(picked.perTradeLimitInr)}
              </span>
            </>
          ) : (
            <span>Cheapest quotes first</span>
          )}
        </Swap>
      </p>
    </div>
  );
}
