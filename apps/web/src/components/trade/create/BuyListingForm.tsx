"use client";

import React, { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ExternalLink, Loader2 } from "lucide-react";
import { toast } from "@taintzero/ui";
import type { BuyerListing, TradeConfig } from "@taintzero/types";
import { useCreateListing, useListings } from "@/lib/queries/listings";
import { buildListingSchema, type ListingFormValues } from "@/lib/schemas/trade";
import { StatusTag } from "@/components/shared/StatusTag";
import { Field, FieldError, formatInr, inputBase } from "./formParts";

export function BuyListingForm({ config }: { config: TradeConfig }) {
  const schema = useMemo(() => buildListingSchema(config), [config]);
  const createListing = useCreateListing();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isValid },
  } = useForm<ListingFormValues>({ resolver: zodResolver(schema), mode: "onChange" });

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

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="border-tint/[0.08] bg-surface space-y-5 rounded-2xl border p-4 sm:p-6 lg:col-span-7"
      >
        <Field label="You spend" hint="The most you want to spend, in rupees">
          <div className={`${inputBase} focus-within:border-brand flex items-center gap-2 px-3 py-2.5 sm:px-4 sm:py-3.5`}>
            <span className="text-muted text-xl font-semibold">₹</span>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              {...register("amountInr")}
              placeholder="0"
              aria-label="Rupees to spend"
              className="text-foreground placeholder:text-subtle w-full min-w-0 bg-transparent text-xl font-semibold tabular-nums focus:outline-none sm:text-2xl"
            />
          </div>
          <FieldError message={errors.amountInr?.message} />
        </Field>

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

        <button
          type="submit"
          disabled={!isValid || createListing.isPending}
          className="bg-brand text-on-brand hover:bg-brand-hover flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:opacity-50"
        >
          {createListing.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Starting your bank check…</span>
            </>
          ) : (
            <span>List me as a buyer</span>
          )}
        </button>
        <p className="text-muted text-[11px] leading-relaxed">
          You prove your bank account once with Reclaim, in your own netbanking. The matching agent then lists you by risk
          group for 24 hours so sellers can find you. Your balance, account number and name are never shown.
        </p>
      </form>

      <div className="lg:col-span-5">
        <ListingsPanel />
      </div>
    </div>
  );
}

const LISTING_TAG: Record<BuyerListing["status"], string> = {
  proving: "Pending Approval",
  listed: "Verified",
  rejected: "Rejected",
};

export function ListingsPanel() {
  const { data, isLoading, isError, error } = useListings();
  return (
    <section className="border-tint/[0.08] bg-surface space-y-3 rounded-2xl border p-4 sm:p-5">
      <h2 className="text-foreground text-sm font-semibold">Buyer listings</h2>
      {isLoading ? (
        <p className="text-muted text-xs">Loading…</p>
      ) : isError ? (
        <p className="text-danger-light text-xs">{error.message}</p>
      ) : !data?.listings.length ? (
        <p className="text-muted text-xs">No buyer has listed yet.</p>
      ) : (
        <ul className="divide-line-subtle divide-y">
          {data.listings.map((l) => (
            <li key={l.listingId} className="space-y-1 py-2.5 text-xs">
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
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
