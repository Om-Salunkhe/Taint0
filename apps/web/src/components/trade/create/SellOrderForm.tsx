"use client";

import React, { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Info, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "@taintzero/ui";
import type { AgentAccountsResponse, AgentsDashboardResponse, TradeConfig } from "@taintzero/types";
import { useCreateTrade } from "@/lib/queries/trades";
import { useMatches } from "@/lib/queries/listings";
import { buildSellSchema, saleInr, type SellFormValues } from "@/lib/schemas/trade";
import { Field, FieldError, Segmented, bpsPct, formatInr, formatUsdc, inputBase } from "./formParts";

/** Cover-length shortcuts inside the contract's range: a day, the pricing base, a month, the maximum. */
function coverPresets(config: TradeConfig): { hours: number; label: string }[] {
  const min = config.coverDuration.minHours ?? 1;
  const max = config.coverDuration.maxHours ?? config.tradeLimits.maxCoverHours;
  const days = [1, config.coverDuration.baseDays, 30, Math.floor(max / 24)];
  const seen = new Set<number>();
  return days
    .map((d) => d * 24)
    .filter((h) => h >= min && h <= max && !seen.has(h) && seen.add(h))
    .map((h) => ({ hours: h, label: h % 24 === 0 ? `${h / 24} day${h === 24 ? "" : "s"}` : `${h} h` }));
}

export function SellOrderForm({
  config,
  accounts,
  agents,
}: {
  config: TradeConfig;
  accounts?: AgentAccountsResponse;
  agents?: AgentsDashboardResponse;
}) {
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
      coverHours: presets.find((p) => p.hours === config.coverDuration.baseDays * 24)?.hours ?? presets[0]?.hours,
    },
  });
  const values = useWatch({ control });
  const amountUsdc = Number(values.amountUsdc) || 0;
  const priceInr = Number(values.priceInr) || 0;
  const coverHours = Number(values.coverHours) || 0;
  const coverPct = values.cover && values.cover !== "auto" ? Number(values.cover) : config.seller.preferredCoverPct;

  const onSubmit = handleSubmit(async (v) => {
    try {
      const created = await createTrade.mutateAsync({
        amountUsdc: v.amountUsdc,
        amountInr: saleInr(v.amountUsdc, v.priceInr),
        coverHours: v.coverHours,
        coverPct: v.cover === "auto" ? undefined : Number(v.cover),
        buyerName: v.buyerName || undefined,
      });
      if (created.reduced) {
        toast.success(`Trade opened for ${formatUsdc(created.amountUsdc)} USDC: cut so the fees fit your balance`);
      } else {
        toast.success("Trade opened: the buyer's bank check is next");
      }
      router.push(`/trades/${created.tradeId}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  });

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-4 sm:p-6 lg:col-span-7"
      >
        <Field label="You sell" hint={`${config.token.symbol} on Hedera (${config.token.tokenId})`}>
          <div className={`${inputBase} focus-within:border-brand flex items-center gap-2 px-3 py-2.5 sm:px-4 sm:py-3.5`}>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              {...register("amountUsdc")}
              placeholder="0.00"
              aria-label="USDC to sell"
              className="text-foreground placeholder:text-subtle w-full min-w-0 bg-transparent text-xl font-semibold tabular-nums focus:outline-none sm:text-2xl"
            />
            <span className="text-muted text-sm font-semibold">USDC</span>
          </div>
          <FieldError message={errors.amountUsdc?.message} />
        </Field>

        <Field label="Your price" hint="Rupees the buyer pays per USDC">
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
          {amountUsdc > 0 && priceInr > 0 && (
            <p className="text-muted mt-1.5 font-mono text-xs tabular-nums">
              The buyer pays {formatInr(saleInr(amountUsdc, priceInr))} by UPI
            </p>
          )}
        </Field>

        <Field label="Cover length" hint={`Fees grow past ${config.coverDuration.baseDays} days`}>
          {presets.length > 0 && (
            <Segmented
              ariaLabel="Cover length"
              value={String(coverHours)}
              onChange={(h) => setValue("coverHours", Number(h), { shouldValidate: true, shouldDirty: true })}
              options={presets.map((p) => ({ value: String(p.hours), label: p.label }))}
            />
          )}
          <div className={`${inputBase} mt-2 flex items-center gap-2 px-3 py-2`}>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              {...register("coverHours")}
              aria-label="Cover length in hours"
              className="text-foreground w-full min-w-0 bg-transparent text-sm tabular-nums focus:outline-none"
            />
            <span className="text-muted text-xs">hours</span>
          </div>
          <FieldError message={errors.coverHours?.message} />
        </Field>

        <Field label="Cover level" hint="Share of the trade a proven hold pays">
          <Segmented
            ariaLabel="Cover level"
            value={values.cover ?? "auto"}
            onChange={(c) => setValue("cover", c, { shouldValidate: true, shouldDirty: true })}
            options={[
              { value: "auto", label: "Agent picks" },
              ...config.coverLevels.map((l) => ({ value: String(l), label: `${l}%` })),
            ]}
          />
          <p className="text-muted mt-2 text-xs leading-relaxed">
            {values.cover === "auto" || !values.cover
              ? `Your agent takes the cheapest full ${config.seller.preferredCoverPct}% cover, moves up to ${config.seller.upgradeCoverPct}% when that costs at most ${bpsPct(config.seller.upgradeMaxExtraBps)} more, and falls back to ${config.seller.fallbackCoverPct}% only when nothing else is fully covered.`
              : `Only ${values.cover}% cover will do: if the insurers can't fill it, your agent declines the trade.`}
          </p>
        </Field>

        <Field label="Buyer's name (optional)" hint="Matched against the bank account in the bank check">
          <input
            type="text"
            {...register("buyerName")}
            placeholder="As on the buyer's bank account"
            className={`${inputBase} h-11 w-full px-3 text-sm`}
          />
        </Field>

        <button
          type="submit"
          disabled={!isValid || createTrade.isPending}
          className="bg-brand text-on-brand hover:bg-brand-hover flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-50"
        >
          {createTrade.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Starting the buyer&apos;s bank check…</span>
            </>
          ) : (
            <span>Open protected trade</span>
          )}
        </button>
        <p className="text-muted text-center text-[11px]">
          The trade ID, the quotes and every transaction come from the agents. Nothing is charged until your agent
          accepts a quote and locks the USDC.
        </p>
      </form>

      <div className="space-y-4 lg:sticky lg:top-24 lg:col-span-5">
        <SellPreview
          config={config}
          accounts={accounts}
          agents={agents}
          amountUsdc={amountUsdc}
          priceInr={priceInr}
          coverPct={coverPct}
          auto={!values.cover || values.cover === "auto"}
        />
        <MatchedBuyers amountUsdc={amountUsdc} coverPct={coverPct} coverHours={coverHours} />
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 text-xs">
      <dt className="text-muted">{label}</dt>
      <dd className="text-foreground text-right font-mono tabular-nums">{children}</dd>
    </div>
  );
}

function Notice({ tone, children }: { tone: "warning" | "info"; children: React.ReactNode }) {
  const Icon = tone === "warning" ? AlertTriangle : Info;
  return (
    <p
      className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
        tone === "warning" ? "border-warning/30 bg-warning/10 text-warning-light" : "border-tint/[0.08] text-muted"
      }`}
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function SellPreview({
  config,
  accounts,
  agents,
  amountUsdc,
  priceInr,
  coverPct,
  auto,
}: {
  config: TradeConfig;
  accounts?: AgentAccountsResponse;
  agents?: AgentsDashboardResponse;
  amountUsdc: number;
  priceInr: number;
  coverPct: number;
  auto: boolean;
}) {
  const inr = saleInr(amountUsdc, priceInr);
  const maxFee = (amountUsdc * config.seller.maxFeeBps) / 10_000;
  const locks = Object.values(config.lockBpsByGroup);
  const lockMin = (amountUsdc * Math.min(...locks)) / 10_000;
  const lockMax = (amountUsdc * Math.max(...locks)) / 10_000;
  const coverNeeded = (amountUsdc * coverPct) / 100;

  // The room each insurer has left, as the agents compute it: its stop line of the pool, less what it has promised,
  // capped by the pool contract's per-share limit.
  const room = agents?.insurers.reduce((sum, i) => {
    if (!i.pool || i.paused) return sum;
    const caps = config.insurers.find((c) => c.key === i.key)?.pool;
    const left = Math.max(0, (i.pool.balanceUsdc * i.settings.stopLinePct) / 100 - i.pool.promisedUsdc);
    return sum + (caps ? Math.min(left, caps.maxPerTradeUsdc) : left);
  }, 0);

  const balance = accounts?.seller.usdcBalance.value;
  const debt = accounts?.seller.debtUsdc.value;
  const insurerApproval = config.insurers.filter((i) => inr > i.approvalAboveInr).map((i) => i.name);

  return (
    <section className="border-tint/[0.08] bg-surface space-y-3 rounded-2xl border p-4 sm:p-5">
      <div className="text-brand-muted flex items-center gap-2 text-xs font-semibold">
        <ShieldCheck className="h-4 w-4" />
        <span>What happens</span>
      </div>
      <dl className="divide-line-subtle divide-y">
        <Row label="Locked in escrow">{formatUsdc(amountUsdc)} USDC</Row>
        <Row label="Buyer pays you">{formatInr(inr)}</Row>
        <Row label={`Cover at ${coverPct}%${auto ? " (likely)" : ""}`}>{formatUsdc(coverNeeded)} USDC</Row>
        <Row label="Most you pay in fees">
          {formatUsdc(maxFee)} USDC ({bpsPct(config.seller.maxFeeBps)} cap)
        </Row>
        <Row label="Kept back from the buyer">
          {formatUsdc(lockMin)}–{formatUsdc(lockMax)} USDC
        </Row>
      </dl>
      <p className="text-muted text-[11px] leading-relaxed">
        The fee comes from the insurers&apos; signed quotes after the buyer&apos;s bank check; your agent refuses any above
        {` ${bpsPct(config.seller.maxFeeBps)}`}. Part of the trade is kept back from the buyer by risk group until the
        claim window ends, and a claim takes it first.
      </p>

      {!config.contractsReady && (
        <Notice tone="warning">
          The agents have no contract addresses: they can quote, but no policy or escrow can be created.
        </Notice>
      )}
      {debt !== null && debt !== undefined && debt > 0 && (
        <Notice tone="warning">
          Your account owes {formatUsdc(debt)} USDC from a paid claim. PolicyManager refuses new cover until it is repaid.
        </Notice>
      )}
      {balance !== null && balance !== undefined && amountUsdc > 0 && balance < amountUsdc + maxFee && (
        <Notice tone="warning">
          Your account holds {formatUsdc(balance)} USDC. Your agent will cut the sale so the USDC and the fees fit.
        </Notice>
      )}
      {room !== undefined && amountUsdc > 0 && room < coverNeeded && (
        <Notice tone="warning">
          The insurers can take about {formatUsdc(room)} USDC more cover right now, less than the {formatUsdc(coverNeeded)}{" "}
          USDC this needs: expect a partial fill or a decline.
        </Notice>
      )}
      {inr > config.seller.approvalAboveInr && (
        <Notice tone="info">
          Above {formatInr(config.seller.approvalAboveInr)}, you approve the cover yourself before your agent buys it.
        </Notice>
      )}
      {insurerApproval.length > 0 && (
        <Notice tone="info">
          {insurerApproval.join(", ")} need{insurerApproval.length === 1 ? "s" : ""} a person on their team to approve a
          trade this size before quoting (Insurer console).
        </Notice>
      )}
      {accounts && !accounts.seller.upiConfigured && (
        <Notice tone="info">
          No seller UPI ID is set on the agents (SELLER_UPI_ID), so the buyer won&apos;t see a payment QR code.
        </Notice>
      )}
    </section>
  );
}

function MatchedBuyers({ amountUsdc, coverPct, coverHours }: { amountUsdc: number; coverPct: number; coverHours: number }) {
  const sale = amountUsdc > 0 && coverHours > 0 ? { amountUsdc, coverPct, coverHours } : null;
  const { data, isError } = useMatches(sale);
  if (!sale || isError || !data) return null;

  return (
    <section className="border-tint/[0.08] bg-surface space-y-2 rounded-2xl border p-4 sm:p-5">
      <h2 className="text-foreground text-xs font-semibold">Buyers listed for this sale</h2>
      {data.matches.length === 0 ? (
        <p className="text-muted text-xs">No verified buyer listing fits this sale right now.</p>
      ) : (
        <ul className="divide-line-subtle divide-y text-xs">
          {data.matches.map((m) => (
            <li key={m.listingId} className="flex items-center justify-between gap-3 py-2">
              <span className="text-foreground-secondary">
                Group {m.group} · ₹{(m.pricePaisePerUsdc / 100).toFixed(2)}/USDC
              </span>
              <span className="text-muted font-mono tabular-nums">
                ~{bpsPct(m.fee.feeBps)} fee ({m.fee.insurer})
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted text-[11px]">
        From the matching agent. Each listed buyer proved their bank account; the fee shown is the formula&apos;s starting
        rate, not a quote.
      </p>
    </section>
  );
}
