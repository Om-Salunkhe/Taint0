"use client";

import * as React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "../utils";

export interface SelectOption {
  label: string;
  value: string;
}

export interface SelectDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  icon?: React.ReactNode;
  className?: string;
  align?: "start" | "center" | "end";
}

export function SelectDropdown({
  value,
  onChange,
  options,
  placeholder = "Select...",
  icon,
  className,
  align = "start",
}: SelectDropdownProps) {
  const [open, setOpen] = React.useState(false);
  const selectedOption = options.find((opt) => opt.value === value);

  return (
    <DropdownMenuPrimitive.Root open={open} onOpenChange={setOpen}>
      <DropdownMenuPrimitive.Trigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-8 items-center justify-between gap-2 rounded-lg border border-tint/[0.08] bg-tint/[0.02] px-3 font-mono text-xs text-foreground-secondary transition-colors hover:border-tint/[0.14] hover:bg-tint/[0.04] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand",
            open && "border-tint/[0.2] bg-tint/[0.05]",
            className,
          )}
        >
          <div className="flex items-center gap-1.5 truncate">
            {icon && <span className="shrink-0 text-muted">{icon}</span>}
            <span className="truncate">
              {selectedOption ? selectedOption.label : placeholder}
            </span>
          </div>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-muted transition-transform duration-200",
              open && "rotate-180 text-foreground",
            )}
          />
        </button>
      </DropdownMenuPrimitive.Trigger>

      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align={align}
          sideOffset={5}
          className="z-50 min-w-[10rem] overflow-hidden rounded-xl border border-tint/[0.08] bg-surface-elevated/95 p-1 shadow-2xl backdrop-blur-xl animate-in fade-in-0 zoom-in-95"
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <DropdownMenuPrimitive.Item
                key={opt.value}
                onSelect={() => onChange(opt.value)}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 font-mono text-xs transition-colors focus:outline-none select-none",
                  isSelected
                    ? "bg-brand/10 font-medium text-brand-muted"
                    : "text-foreground-secondary hover:bg-tint/[0.05] hover:text-foreground focus:bg-tint/[0.05] focus:text-foreground",
                )}
              >
                <span>{opt.label}</span>
                {isSelected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-brand-muted" />
                )}
              </DropdownMenuPrimitive.Item>
            );
          })}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
