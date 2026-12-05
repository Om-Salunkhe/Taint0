"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "../utils";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Centred dialog: focus-trapped, closes on Escape and on overlay click.
 * Radix handles behaviour; framer-motion animates enter and exit.
 */
export function Modal({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  className,
}: ModalProps) {
  const reduceMotion = useReducedMotion();
  const panel = reduceMotion
    ? { hidden: { opacity: 0 }, shown: { opacity: 1 } }
    : {
        hidden: { opacity: 0, y: 12, scale: 0.97 },
        shown: { opacity: 1, y: 0, scale: 1 },
      };

  return (
    <DialogPrimitive.Root
      open={isOpen}
      onOpenChange={(open) => !open && onClose()}
    >
      <AnimatePresence>
        {isOpen && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              />
            </DialogPrimitive.Overlay>

            {/* Centring wrapper; clicks pass through to the overlay. */}
            <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4">
              <DialogPrimitive.Content
                asChild
                forceMount
                {...(description ? {} : { "aria-describedby": undefined })}
              >
                <motion.div
                  className={cn(
                    "pointer-events-auto flex max-h-[85vh] w-full flex-col rounded-2xl border border-tint/[0.08] bg-surface text-foreground shadow-2xl focus:outline-none",
                    size === "sm" && "max-w-sm",
                    size === "md" && "max-w-md",
                    size === "lg" && "max-w-xl",
                    className,
                  )}
                  variants={panel}
                  initial="hidden"
                  animate="shown"
                  exit="hidden"
                  transition={{ duration: 0.22, ease: EASE }}
                >
                  <div className="flex items-start justify-between gap-3 border-b border-tint/[0.08] px-5 py-4">
                    <div className="min-w-0 space-y-1">
                      <DialogPrimitive.Title className="text-base font-semibold tracking-tight text-foreground">
                        {title}
                      </DialogPrimitive.Title>
                      {description && (
                        <DialogPrimitive.Description className="text-xs leading-relaxed text-muted">
                          {description}
                        </DialogPrimitive.Description>
                      )}
                    </div>
                    <DialogPrimitive.Close
                      className="rounded-lg p-1 text-muted transition-colors hover:bg-tint/[0.05] hover:text-foreground"
                      aria-label="Close"
                    >
                      <X className="h-4 w-4" />
                    </DialogPrimitive.Close>
                  </div>

                  <div className="flex-1 overflow-y-auto px-5 py-4">
                    {children}
                  </div>

                  {footer && (
                    <div className="rounded-b-2xl border-t border-tint/[0.08] bg-surface-inset px-5 py-4">
                      {footer}
                    </div>
                  )}
                </motion.div>
              </DialogPrimitive.Content>
            </div>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}
