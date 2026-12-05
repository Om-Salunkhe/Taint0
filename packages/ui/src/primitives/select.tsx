"use client";

import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "../utils";
import { Modal } from "./modal";

export interface SelectOption {
  value: string;
  /** Shown in the list and on the trigger; defaults to `value`. */
  label?: React.ReactNode;
  /** Secondary text on the right, e.g. a rate. */
  detail?: React.ReactNode;
  /** Small badge, e.g. "Soon". */
  note?: string;
  disabled?: boolean;
}

export interface SelectModalProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  /** Modal heading. */
  title: React.ReactNode;
  description?: React.ReactNode;
  placeholder?: string;
  icon?: React.ReactNode;
  /** Replaces the trigger's default classes. */
  triggerClassName?: string;
  /** Accessible name for the trigger. */
  ariaLabel?: string;
}

/** A trigger button that opens a modal list of options. Use instead of a dropdown. */
export function SelectModal({
  value,
  onChange,
  options,
  title,
  description,
  placeholder = "Select…",
  icon,
  triggerClassName,
  ariaLabel,
}: SelectModalProps) {
  const [open, setOpen] = React.useState(false);
  const selected = options.find((o) => o.value === value);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={ariaLabel}
        className={
          triggerClassName ??
          "flex h-8 items-center justify-between gap-2 rounded-lg border border-tint/[0.08] bg-tint/[0.02] px-3 font-mono text-xs text-foreground-secondary transition-colors hover:border-tint/[0.14] hover:bg-tint/[0.04] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
        }
      >
        <span className="flex items-center gap-1.5 truncate">
          {icon && <span className="shrink-0 text-muted">{icon}</span>}
          <span className="truncate">
            {selected ? (selected.label ?? selected.value) : placeholder}
          </span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
      </button>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={title}
        description={description}
        size="sm"
      >
        <div role="listbox" aria-label={ariaLabel} className="-mx-2 space-y-1">
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left text-sm transition-colors",
                  isSelected
                    ? "bg-brand/[0.08] text-foreground"
                    : "text-foreground hover:bg-tint/[0.05]",
                  "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
                )}
              >
                <span className="font-medium">{opt.label ?? opt.value}</span>
                <span className="flex items-center gap-2">
                  {opt.detail && (
                    <span className="font-mono text-xs tabular-nums text-foreground-muted">
                      {opt.detail}
                    </span>
                  )}
                  {opt.note ? (
                    <span className="rounded bg-tint/[0.08] px-1.5 py-0.5 text-[10px] text-muted">
                      {opt.note}
                    </span>
                  ) : isSelected ? (
                    <Check className="h-4 w-4 text-brand" />
                  ) : (
                    <span className="h-4 w-4" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </Modal>
    </>
  );
}
