"use client";

import React, { useState } from "react";
import { HeroCanvas } from "@/components/marketing/HeroCanvas";
import { LiveStatsStrip } from "@/components/marketing/LiveStatsStrip";
import { HowItWorksSection } from "@/components/marketing/HowItWorksSection";
import { ThreeAgentRow } from "@/components/marketing/ThreeAgentRow";
import { LiveFeedTeaser } from "@/components/marketing/LiveFeedTeaser";
import { DemoVideoModal } from "@/components/marketing/DemoVideoModal";

export function LandingView() {
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);

  return (
    <div className="flex w-full flex-col">
      <HeroCanvas onOpenVideoModal={() => setIsVideoModalOpen(true)} />
      <LiveStatsStrip />
      <ThreeAgentRow />
      <HowItWorksSection />
      <LiveFeedTeaser />
      <DemoVideoModal
        isOpen={isVideoModalOpen}
        onClose={() => setIsVideoModalOpen(false)}
      />
    </div>
  );
}
