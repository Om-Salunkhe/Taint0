"use client";

import React, { useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import { EyeOff, ExternalLink, Landmark, PiggyBank, QrCode, Tag, Wallet } from "lucide-react";
import { toast } from "@taintzero/ui";
import type { BuyerListing, StatusTone, TradeConfig } from "@taintzero/types";
import { useCreateListing, useListings } from "@/lib/queries/listings";
import { useWalletToken } from "@/lib/queries/wallet";
import { useTradeWallet } from "@/lib/wallet/useTradeWallet";
import { shortAddress } from "@/lib/wallet/format";
import { buildListingSchema, type ListingFormValues } from "@/lib/schemas/trade";
import { ToneTag } from "@/components/shared/StatusTag";
import { isServiceDown } from "@/lib/queries/http";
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
export function useBuyListing({
  config,
  highlight,
  offline,
}: {
  config: TradeConfig;
  highlight: JumpTarget | null;
  /** The agents are down: the listings can't load, and the page says so once, at the top. */
  offline: boolean;
}): OrderSpec {
  const schema = useMemo(() => buildListingSchema(config), [config]);
  const createListing = useCreateListing();
  // The buyer's own wallet, if they connect one: their bank proof is bound to it and Escrow releases the USDC to it.
  // Without one, the agents use the buyer agent's wallet (the listing is sent without buyerWallet).
  const wallet = useTradeWallet();
  const token = useWalletToken(wallet.address);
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
        ...(wallet.address ? { buyerWallet: wallet.address } : {}),
      });
      window.open(created.verificationUrl, "_blank", "noopener,noreferrer");
      toast.success("Almost there. Finish verifying your bank in the new tab.");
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
        <span className="text-foreground-secondary text-xs">Add your price</span>
      ),
    },
    {
      key: "wallet",
      icon: <Wallet className="h-4 w-4" />,
      label: "USDC to",
      swapKey: wallet.address ?? "none",
      value: wallet.address ? (
        <span className="font-mono text-xs tabular-nums">{shortAddress(wallet.address)}</span>
      ) : (
        <span className="text-foreground-secondary text-xs">
          Your agent&apos;s wallet ·{" "}
          <button type="button" onClick={wallet.openWallet} className="text-foreground underline underline-offset-2">
            use your own
          </button>
        </span>
      ),
    },
    {
      key: "bank",
      icon: <Landmark className="h-4 w-4" />,
      label: "Bank check",
      value: <span className="text-foreground-secondary text-xs">In your own netbanking</span>,
    },
  ];

  const protectedRows: TicketRow[] = [
    {
      key: "pay",
      icon: <QrCode className="h-4 w-4" />,
      label: "Pay INR to",
      value: <span className="text-foreground-secondary text-xs">Seller&apos;s UPI QR, once matched</span>,
    },
    {
      key: "lock",
      icon: <PiggyBank className="h-4 w-4" />,
      label: "Held while cover runs",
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
          <Field label="You spend" hint="The most you'll pay">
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
          <Field label="Your price" hint="₹ you pay per USDC">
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

  // A wallet is optional. A connected one must be able to receive the USDC (a failed check doesn't block: the release
  // would).
  const t = token.data;
  const gate: OrderSpec["submit"]["gate"] = !wallet.address
    ? undefined
    : token.isLoading
      ? { label: "Checking your wallet…" }
      : t && !t.exists
        ? { label: "Wallet isn't on Hedera yet" }
        : t && !t.canReceive
          ? { label: `Associate ${config.token.symbol} in your wallet` }
          : undefined;
  const walletNote = !wallet.address
    ? "No wallet needed: the USDC goes to your agent's wallet. Connect your own Hedera wallet to receive it there."
    : t && !t.exists
      ? "Send this wallet a little testnet HBAR first, so it becomes a Hedera account."
      : t && !t.canReceive
        ? `Associate token ${config.token.tokenId} with ${t.accountId} in your wallet (or HashScan), so it can receive ${config.token.symbol}.`
        : token.isError
          ? "Couldn't check whether your wallet can receive the USDC. Make sure it's associated with the token."
          : undefined;

  return {
    fields,
    position: [
      { label: "You pay, at most", value: formatInr(amountInr), sub: "via UPI" },
      {
        label: "You receive",
        value: `≈ ${formatUsdc(Math.round(usdc * 100) / 100)} ${config.token.symbol}`,
        sub: priceInr ? `@ ₹${priceInr.toFixed(2)}` : undefined,
      },
      { label: "Held until cover ends", value: `${bpsPct(lockMin)}–${bpsPct(lockMax)}` },
    ],
    submit: {
      onSubmit,
      isValid,
      isPending: createListing.isPending,
      idleLabel: "List me as a buyer",
      incompleteLabel: "Fill in the listing to continue",
      pendingLabel: "Starting your bank check…",
      note: walletNote ?? "Sellers see your risk group only. Never your balance, account number or name.",
      error: createListing.error?.message ?? null,
      gate,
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
    aside: <ListingsPanel offline={offline} />,
  };
}

const LISTING_TAG: Record<BuyerListing["status"], { label: string; tone: StatusTone }> = {
  proving: { label: "Verifying bank", tone: "warning" },
  listed: { label: "Listed", tone: "success" },
  rejected: { label: "Not verified", tone: "danger" },
  matched: { label: "In a trade", tone: "brand" },
};
/** A status tag, with a plain fallback so a status the agents add later can't break the page. */
const listingTag = (status: string) => LISTING_TAG[status as BuyerListing["status"]] ?? { label: status, tone: "neutral" as const };

/** Buyers' listings. `offline`: the agents are down and the page already says so, so this only notes it quietly. */
export function ListingsPanel({ offline = false }: { offline?: boolean }) {
  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = useListings();
  const down = !data && (offline || (isError && isServiceDown(error)));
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
      {down ? (
        <p className="text-muted text-xs">Listings will show here once the agents are back online.</p>
      ) : isLoading ? (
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
        <p className="text-muted text-xs">No buyers listed yet.</p>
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
                  <ToneTag tone={listingTag(l.status).tone}>{listingTag(l.status).label}</ToneTag>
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
                      Continue <ExternalLink className="h-3 w-3" />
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
