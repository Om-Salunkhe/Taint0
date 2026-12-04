"use client";

import { useMemo } from "react";
import DotBlockCanvas, { type BlockProps } from "./DotBlockCanvas";
import {
  MORPH_POINT_COUNT,
  getUnderwriterGeometry,
  type UnderwriterAgentKey,
} from "./geometries";

export type MorphingAgentBlockProps = BlockProps & {
  agentKey: UnderwriterAgentKey;
  morphDurationMs?: number;
};

export default function MorphingAgentBlock({
  agentKey,
  morphDurationMs = 900,
  ...props
}: MorphingAgentBlockProps) {
  const geometries = useMemo(
    () => ({
      treasury: getUnderwriterGeometry("treasury", MORPH_POINT_COUNT),
      actuary: getUnderwriterGeometry("actuary", MORPH_POINT_COUNT),
      recovery: getUnderwriterGeometry("recovery", MORPH_POINT_COUNT),
    }),
    [],
  );

  const active = geometries[agentKey];

  return (
    <DotBlockCanvas
      {...props}
      positions={active.positions}
      groups={active.groups}
      normals={active.normals}
      pointSize={active.pointSize}
      bobAmp={active.bobAmp}
      tilt={active.tilt}
      rotationSpeed={active.rotationSpeed}
      morphDurationMs={morphDurationMs}
    />
  );
}
