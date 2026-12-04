"use client";

import * as React from "react";
import { Drawer as VaulDrawer } from "vaul";
import { X } from "lucide-react";
import { cn } from "../utils";

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  direction?: "right" | "bottom";
  width?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

export function Drawer({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  direction = "right",
  width = "md",
  className,
}: DrawerProps) {
  return (
    <VaulDrawer.Root
      open={isOpen}
      onOpenChange={(open) => !open && onClose()}
      direction={direction}
    >
      <VaulDrawer.Portal>
        <VaulDrawer.Overlay className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-sm" />
        <VaulDrawer.Content
          className={cn(
            "fixed z-50 flex flex-col bg-surface text-foreground shadow-2xl border-tint/[0.08] focus:outline-none",
            direction === "right" && [
              "top-0 right-0 bottom-0 h-full w-full border-l",
              width === "sm" && "max-w-sm",
              width === "md" && "max-w-md",
              width === "lg" && "max-w-xl",
              width === "xl" && "max-w-3xl",
            ],
            direction === "bottom" &&
              "right-0 bottom-0 left-0 max-h-[85vh] rounded-t-2xl border-t",
            className,
          )}
        >
          {direction === "bottom" && (
            <div className="mx-auto mt-3 h-1.5 w-12 rounded-full bg-tint/[0.15]" />
          )}

          {/* Header */}
          <div className="flex items-start justify-between border-b border-tint/[0.08] px-6 py-5">
            <div className="space-y-1">
              {title && (
                <VaulDrawer.Title className="font-mono text-base font-medium tracking-tight text-foreground">
                  {title}
                </VaulDrawer.Title>
              )}
              {description && (
                <VaulDrawer.Description className="text-xs text-muted font-light leading-relaxed">
                  {description}
                </VaulDrawer.Description>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-muted hover:bg-tint/[0.05] hover:text-foreground transition-colors"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5 scrollbar-thin scrollbar-thumb-white/[0.1]">
            {children}
          </div>

          {/* Footer */}
          {footer && (
            <div className="border-t border-tint/[0.08] bg-surface-inset px-6 py-4">
              {footer}
            </div>
          )}
        </VaulDrawer.Content>
      </VaulDrawer.Portal>
    </VaulDrawer.Root>
  );
}
