import type React from "react";
import type { PositionRow } from "./formParts";
import type { OrderTicketProps } from "./OrderTicket";

/**
 * One side of the order page (sell or buy), as its hook builds it. The page renders the shell once (form card, position
 * card, ticket) and fills it from the active side, so switching sides only swaps fields and values.
 */
export interface OrderSpec {
  /** The side's own inputs, shown under the Sell/Buy switch. */
  fields: React.ReactNode;
  position: PositionRow[];
  submit: {
    onSubmit: (e?: React.BaseSyntheticEvent) => Promise<void>;
    isValid: boolean;
    isPending: boolean;
    idleLabel: string;
    incompleteLabel: string;
    pendingLabel: string;
    /** One muted line under the submit button; left out, nothing shows. */
    note?: React.ReactNode;
    /** Why the last submit failed; cleared when the next one starts. */
    error: string | null;
    /**
     * A step before the form can be sent, shown in place of the submit label: connect a wallet (`onClick` opens the
     * wallet window), or a wallet problem the user fixes outside the form (no `onClick`: the button stays disabled).
     */
    gate?: { label: string; onClick?: () => void };
  };
  ticket: Pick<OrderTicketProps, "side" | "badge" | "eyebrow" | "primary" | "secondary" | "rate" | "rows" | "protectedRows">;
  /** Cards between the form and the summary (notices, matching buyers, listings). */
  aside: React.ReactNode;
}

/** A query's result as the order page passes it down: the data, why it failed, and a retry. */
export interface Loaded<T> {
  data: T | undefined;
  error: Error | null;
  retry: () => void;
  busy: boolean;
}
