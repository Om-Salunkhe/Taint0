"use client";

import React, { useState } from "react";
import { HeroCanvas } from "@/components/marketing/HeroCanvas";
import { FactsStrip } from "@/components/marketing/FactsStrip";
import { HowItWorksSection } from "@/components/marketing/HowItWorksSection";
import { ThreeAgentRow } from "@/components/marketing/ThreeAgentRow";
import { FaqSection } from "@/components/marketing/FaqSection";
import { CtaSection } from "@/components/marketing/CtaSection";
import { DemoVideoModal } from "@/components/marketing/DemoVideoModal";

/** The landing page is static: it reads nothing from the agents, the contracts or any /api route. */
export function LandingView() {
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);

  return (
    <div className="flex w-full flex-col">
      <HeroCanvas onOpenVideoModal={() => setIsVideoModalOpen(true)} />
      <FactsStrip />
      <ThreeAgentRow />
      <HowItWorksSection />
      <FaqSection />
      <CtaSection />
      <DemoVideoModal
        isOpen={isVideoModalOpen}
        onClose={() => setIsVideoModalOpen(false)}
      />
    </div>
  );
}
