import type { ComponentType } from "react";
import type { InsurerKey } from "@taintzero/types";
import {
  ParticleClustersBlock,
  StackedSlabsBlock,
  WireCubeBlock,
  type BlockProps,
  type UnderwriterAgentKey,
} from "@taintzero/ui";

// The 3D shapes in @taintzero/ui are named after their geometry set ("treasury", "actuary", "recovery"); here they
// only stand for agents visually.

export interface AgentModelConfig {
  Component: ComponentType<BlockProps>;
  color: string;
}

const COLORS: Record<UnderwriterAgentKey, string> = {
  treasury: "#34c7b0",
  actuary: "#6f8fe0",
  recovery: "#e8b04a",
};

const COMPONENTS: Record<UnderwriterAgentKey, ComponentType<BlockProps>> = {
  treasury: WireCubeBlock,
  actuary: StackedSlabsBlock,
  recovery: ParticleClustersBlock,
};

/** Which 3D shape stands for each insurer. */
const INSURER_SHAPES: Record<InsurerKey, UnderwriterAgentKey> = {
  sentinel: "treasury",
  vanguard: "actuary",
  alpha: "recovery",
};

export const getModelKey = (id: InsurerKey): UnderwriterAgentKey => INSURER_SHAPES[id];

export const getModelColor = (key: UnderwriterAgentKey): string => COLORS[key];

/** The 3D shape and colour for an insurer agent, by its key. */
export function getInsurer3DModel(id: InsurerKey): AgentModelConfig {
  const key = INSURER_SHAPES[id];
  return { Component: COMPONENTS[key], color: COLORS[key] };
}
