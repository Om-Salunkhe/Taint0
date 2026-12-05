import type { ComponentType } from "react";
import type { UnderwriterChoice } from "@taintzero/types";
import {
  ParticleClustersBlock,
  StackedSlabsBlock,
  WireCubeBlock,
  type BlockProps,
  type UnderwriterAgentKey,
} from "@taintzero/ui";

export interface AgentModelConfig {
  Component: ComponentType<BlockProps>;
  color: string;
}

const UNDERWRITER_COLORS: Record<UnderwriterAgentKey, string> = {
  treasury: "#34c7b0",
  actuary: "#6f8fe0",
  recovery: "#e8b04a",
};

const UNDERWRITER_COMPONENTS: Record<
  UnderwriterAgentKey,
  ComponentType<BlockProps>
> = {
  treasury: WireCubeBlock,
  actuary: StackedSlabsBlock,
  recovery: ParticleClustersBlock,
};

export function getUnderwriterAgentKey(
  ens: string,
  index?: number,
): UnderwriterAgentKey {
  const lower = ens.toLowerCase();
  if (lower.includes("treasury")) return "treasury";
  if (lower.includes("actuary")) return "actuary";
  if (lower.includes("recovery")) return "recovery";
  if (index === 0) return "treasury";
  if (index === 1) return "actuary";
  return "recovery";
}

export function getUnderwriterAgentColor(key: UnderwriterAgentKey): string {
  return UNDERWRITER_COLORS[key];
}

export function getAgent3DModel(ens: string, index: number): AgentModelConfig {
  const key = getUnderwriterAgentKey(ens, index);
  return {
    Component: UNDERWRITER_COMPONENTS[key],
    color: UNDERWRITER_COLORS[key],
  };
}

/** Which 3D shape stands for each insurer agent on the order form. */
const INSURER_MODEL_KEYS: Record<UnderwriterChoice, UnderwriterAgentKey> = {
  sentinel: "treasury",
  vanguard: "actuary",
  alpha: "recovery",
};

export function getInsurerModel(id: UnderwriterChoice): {
  agentKey: UnderwriterAgentKey;
  color: string;
} {
  const agentKey = INSURER_MODEL_KEYS[id];
  return { agentKey, color: UNDERWRITER_COLORS[agentKey] };
}

/** The 3D shape and colour for an insurer agent, by its key. */
export function getInsurer3DModel(id: UnderwriterChoice): AgentModelConfig {
  const agentKey = INSURER_MODEL_KEYS[id];
  return {
    Component: UNDERWRITER_COMPONENTS[agentKey],
    color: UNDERWRITER_COLORS[agentKey],
  };
}
