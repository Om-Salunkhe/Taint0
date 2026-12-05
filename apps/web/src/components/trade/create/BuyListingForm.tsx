"use client";

import React, { useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import { EyeOff, ExternalLink, Landmark, PiggyBank, QrCode, Tag } from "lucide-react";
import { toast } from "@taintzero/ui";
import type { BuyerListing, TradeConfig } from "@taintzero/types";
import { useCreateListing, useListings } from "@/lib/queries/listings";
import { buildListingSchema, type ListingFormValues } from "@/lib/schemas/trade";
import { StatusTag } from "@/components/shared/StatusTag";
import { InlineError, RefreshError } from "@/components/shared/QueryErrors";
import {
  EASE,
  Field,
  FieldError,
  Highlight,
  bpsPct,
  formatInr,
  formatUsdc,
  inputBase,
  type JumpTarget,
} from "./formParts";
import type { TicketRow } from "./OrderTicket";
import type { OrderSpec } from "./orderSpec";

/** The buy side of the order page: list yourself as a buyer after a bank check. */
export function useBuyListing({ config, highlight }: { config: TradeConfig; highlight: JumpTarget | null }): OrderSpec {
  const schema = useMemo(() => buildListingSchema(config), [config]);
  const createListing = useCreateListing();
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isValid },
  } = useForm<ListingFormValues>({ resolver: zodResolver(schema), mode: "onChange" });

  const values = useWatch({ control });
  const amountInr = Number(values.amountInr) || 0;
  const priceInr = Number(values.priceInr) || 0;
  const usdc = priceInr > 0 ? amountInr / priceInr : 0;
  const locks = Object.values(config.lockBpsByGroup);
  const lockMin = Math.min(...locks);
  const lockMax = Math.max(...locks);

  const onSubmit = handleSubmit(async (v) => {
    try {
      const created = await createListing.mutateAsync({
        amountInr: v.amountInr,
        pricePaisePerUsdc: Math.round(v.priceInr * 100),
      });
      window.open(created.verificationUrl, "_blank", "noopener,noreferrer");
      toast.success("Listing started: finish the bank check in the new tab");
      reset();
    } catch (err) {
      toast.error((err as Error).message);
    }
  });

  const rows: TicketRow[] = [
    {
      key: "price",
      icon: <Tag className="h-4 w-4" />,
      label: "Your price",
      target: "price",
      swapKey: priceInr ? "set" : "empty",
      value: priceInr ? (
        <span className="font-mono text-xs tabular-nums">₹{priceInr.toFixed(2)} / USDC</span>
      ) : (
        <span className="text-foreground-secondary text-xs">Set your price</span>
      ),
    },
    {
      key: "bank",
      icon: <Landmark className="h-4 w-4" />,
      label: "Bank check",
      value: <span className="text-foreground-secondary text-xs">Reclaim · your netbanking</span>,
    },
  ];

  const protectedRows: TicketRow[] = [
    {
      key: "pay",
      icon: <QrCode className="h-4 w-4" />,
      label: "Pay INR to",
      value: <span className="text-foreground-secondary text-xs">Seller&apos;s UPI QR, after match</span>,
    },
    {
      key: "lock",
      icon: <PiggyBank className="h-4 w-4" />,
      label: "Kept back while cover runs",
      value: (
        <span className="font-mono text-xs tabular-nums">
          {bpsPct(lockMin)}–{bpsPct(lockMax)}
        </span>
      ),
    },
    {
      key: "private",
      icon: <EyeOff className="h-4 w-4" />,
      label: "Sellers see",
      value: <span className="text-foreground-secondary text-xs">Your risk group only</span>,
    },
  ];

  const fields = (
    <div className="space-y-5 sm:space-y-6">
        <Highlight id="amount" active={highlight === "amount"}>
          <Field label="You spend" hint="The most you want to spend, in rupees">
            <div className={`${inputBase} focus-within:border-brand flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3.5`}>
              <span className="text-muted text-xl font-semibold sm:text-2xl">₹</span>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                {...register("amountInr")}
                placeholder="0"
                aria-label="Rupees to spend"
                className="text-foreground placeholder:text-subtle w-full min-w-0 bg-transparent text-xl font-semibold tabular-nums focus:outline-none sm:text-2xl"
              />
              <span className="bg-tint/[0.06] text-foreground shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium sm:px-3 sm:py-2 sm:text-sm">
                INR
              </span>
            </div>
            <div className="text-muted mt-1.5 flex items-center justify-between text-xs">
              <span className="font-mono tabular-nums">
                {usdc > 0 ? `≈ ${formatUsdc(Math.round(usdc * 100) / 100)} ${config.token.symbol}` : " "}
              </span>
              <span>Max {formatInr(config.tradeLimits.maxAmountInr)}</span>
            </div>
            <FieldError message={errors.amountInr?.message} />
          </Field>
        </Highlight>

        <Highlight id="price" active={highlight === "price"}>
          <Field label="Your price" hint="Rupees you pay per USDC">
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
    </div>
  );

  return {
    fields,
    position: [
      { label: "You pay, at most", value: formatInr(amountInr), sub: "via UPI" },
      {
        label: "You receive",
        value: `≈ ${formatUsdc(Math.round(usdc * 100) / 100)} ${config.token.symbol}`,
        sub: priceInr ? `@ ₹${priceInr.toFixed(2)}` : undefined,
      },
      { label: "Possible hold back", value: `${bpsPct(lockMin)}–${bpsPct(lockMax)}`, sub: "until the cover ends" },
    ],
    submit: {
      onSubmit,
      isValid,
      isPending: createListing.isPending,
      idleLabel: "List me as a buyer",
      incompleteLabel: "Complete the listing details",
      pendingLabel: "Starting your bank check…",
      note: "You prove your bank account once with Reclaim, in your own netbanking. The matching agent then lists you by risk group so sellers can find you. Your balance, account number and name are never shown.",
      error: createListing.error?.message ?? null,
    },
    ticket: {
      side: "buy",
      badge: "Bank check first",
      eyebrow: "Buyer wants to spend",
      primary: { value: amountInr, decimals: 0, prefix: "₹" },
      secondary: { value: usdc, decimals: 2, prefix: "≈ ", suffix: ` ${config.token.symbol}` },
      rate: priceInr,
      rows,
      protectedRows,
    },
    aside: <ListingsPanel />,
  };
}

const LISTING_TAG: Record<BuyerListing["status"], string> = {
  proving: "Pending Approval",
  listed: "Verified",
  rejected: "Rejected",
};

export function ListingsPanel() {
  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = useListings();
  return (
    <section className="border-tint/[0.08] bg-surface space-y-3 rounded-2xl border p-4 sm:p-5">
      <h2 className="text-foreground text-sm font-semibold">Buyer listings</h2>
      <RefreshError
        what="listings"
        error={isError && data ? error : null}
        updatedAt={dataUpdatedAt}
        onRetry={() => void refetch()}
        busy={isFetching}
      />
      {isLoading ? (
        <ul className="space-y-3 py-1">
          {[0, 1, 2].map((i) => (
            <li key={i} className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="bg-tint/[0.08] h-3.5 w-32 animate-pulse rounded" />
                <span className="bg-tint/[0.08] h-5 w-20 animate-pulse rounded-full" />
              </div>
              <span className="bg-tint/[0.06] block h-3 w-48 animate-pulse rounded" />
            </li>
          ))}
        </ul>
      ) : isError && !data ? (
        <InlineError message={error.message} onRetry={() => void refetch()} busy={isFetching} />
      ) : !data?.listings.length ? (
        <p className="text-muted text-xs">No buyer has listed yet.</p>
      ) : (
        <ul className="divide-line-subtle divide-y">
          <AnimatePresence initial={false}>
            {data.listings.map((l, i) => (
              <motion.li
                key={l.listingId}
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3, ease: EASE, delay: Math.min(i, 6) * 0.04 }}
                className="space-y-1 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-foreground font-mono">{l.listingId}</span>
                  <StatusTag status={LISTING_TAG[l.status]} />
                </div>
                <div className="text-muted flex flex-wrap items-center justify-between gap-2">
                  <span className="tabular-nums">
                    Up to {formatInr(l.amountInr)} at ₹{(l.pricePaisePerUsdc / 100).toFixed(2)}/USDC
                    {l.group ? ` · group ${l.group}` : ""}
                  </span>
                  {l.status === "proving" && (
                    <a
                      href={l.proof.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-brand-muted hover:text-brand inline-flex items-center gap-1"
                    >
                      Bank check <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                {l.status === "rejected" && l.reason && <p className="text-danger-light">{l.reason}</p>}
                {l.status === "listed" && l.expiresAt && (
                  <p className="text-muted">Listed until {new Date(l.expiresAt * 1000).toLocaleString()}</p>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  );
}
