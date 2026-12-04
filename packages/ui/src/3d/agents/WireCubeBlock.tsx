"use client";

import { useMemo } from "react";
import DotBlockCanvas, { type BlockProps } from "./DotBlockCanvas";
import { buildWireCubeGeometry } from "./geometries";

export default function WireCubeBlock(props: BlockProps) {
  const geometryData = useMemo(() => buildWireCubeGeometry(), []);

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
