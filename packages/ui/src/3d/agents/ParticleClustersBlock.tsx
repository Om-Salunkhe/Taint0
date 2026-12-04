"use client";

import { useMemo } from "react";
import DotBlockCanvas, { type BlockProps } from "./DotBlockCanvas";
import { buildParticleClustersGeometry } from "./geometries";

export default function ParticleClustersBlock(props: BlockProps) {
  const geometryData = useMemo(() => buildParticleClustersGeometry(), []);

  return (
    <DotBlockCanvas
      {...props}
      positions={geometryData.positions}
      groups={geometryData.groups}
      normals={geometryData.normals}
      rotationSpeed={geometryData.rotationSpeed}
      tilt={geometryData.tilt}
      bobAmp={geometryData.bobAmp}
      pointSize={geometryData.pointSize}
    />
  );
}
