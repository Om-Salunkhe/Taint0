"use client";

import React from "react";
import { Drawer } from "@taintzero/ui";
import { HelpCircle } from "lucide-react";

export interface HelpStep {
  title: string;
  description: string;
}

export interface HelpDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  steps: HelpStep[];
}

export function HelpDrawer({ isOpen, onClose, title, steps }: HelpDrawerProps) {
  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-brand-muted" />
          <span>{title}</span>
        </div>
      }
      width="md"
    >
      <div className="space-y-6">
        {steps.map((step, idx) => (
          <div key={step.title} className="flex items-start gap-4">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-brand/40 bg-brand/10 font-mono text-xs font-semibold text-brand-muted">
              {idx + 1}
            </div>
            <div className="space-y-1">
              <h4 className="font-mono text-xs font-medium tracking-tight text-foreground uppercase">
                {step.title}
              </h4>
              <p className="text-xs leading-relaxed font-light text-muted">
                {step.description}
              </p>
            </div>
          </div>
        ))}
      </div>
    </Drawer>
  );
}
