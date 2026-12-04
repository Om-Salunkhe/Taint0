export type UnderwriterAgentKey = "treasury" | "actuary" | "recovery";

export interface AgentGeometryData {
  positions: Float32Array;
  groups: Float32Array;
  normals: Float32Array;
  pointSize: number;
  bobAmp: number;
  rotationSpeed: [number, number, number];
  tilt: [number, number, number];
}

export const MORPH_POINT_COUNT = 9000;

export const rnd = (a = -1, b = 1) => a + Math.random() * (b - a);

export function randomInSphere(r: number): [number, number, number] {
  const u = Math.random();
  const v = Math.random();
  const th = 2 * Math.PI * u;
  const ph = Math.acos(2 * v - 1);
  const rad = r * Math.cbrt(Math.random());
  return [
    rad * Math.sin(ph) * Math.cos(th),
    rad * Math.sin(ph) * Math.sin(th),
    rad * Math.cos(ph),
  ];
}

function shuffleGeometry(
  positions: Float32Array,
  groups: Float32Array,
  normals: Float32Array,
) {
  const count = groups.length;
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    if (i === j) continue;

    const i3 = i * 3;
    const j3 = j * 3;

    const px = positions[i3]!;
    const py = positions[i3 + 1]!;
    const pz = positions[i3 + 2]!;
    positions[i3] = positions[j3]!;
    positions[i3 + 1] = positions[j3 + 1]!;
    positions[i3 + 2] = positions[j3 + 2]!;
    positions[j3] = px;
    positions[j3 + 1] = py;
    positions[j3 + 2] = pz;

    const nx = normals[i3]!;
    const ny = normals[i3 + 1]!;
    const nz = normals[i3 + 2]!;
    normals[i3] = normals[j3]!;
    normals[i3 + 1] = normals[j3 + 1]!;
    normals[i3 + 2] = normals[j3 + 2]!;
    normals[j3] = nx;
    normals[j3 + 1] = ny;
    normals[j3 + 2] = nz;

    const g = groups[i]!;
    groups[i] = groups[j]!;
    groups[j] = g;
  }
}

export function buildWireCubeGeometry(totalPoints = 16640): AgentGeometryData {
  const sOuter = 0.95;
  const sInner = 0.42;
  const outerRadius = 0.115;
  const innerRadius = 0.02;
  const bridgeRadius = 0.036;

  const scale = totalPoints / 16640;
  const outerEdgeBase = Math.max(1, Math.floor(840 * scale));
  const innerEdgePer = Math.max(1, Math.round(220 * scale));
  const bridgePer = Math.max(1, Math.round(340 * scale));
  const outerJuncPer = Math.max(1, Math.round(120 * scale));
  const innerJuncPer = Math.max(1, Math.round(30 * scale));

  const allocatedWithoutOuter =
    12 * innerEdgePer + 8 * bridgePer + 8 * outerJuncPer + 8 * innerJuncPer;
  const outerTotal = Math.max(12, totalPoints - allocatedWithoutOuter);
  const outerEdgePer = Math.floor(outerTotal / 12);
  const outerRemainder = outerTotal - outerEdgePer * 12;

  const pts: number[] = [];
  const grps: number[] = [];
  const norms: number[] = [];

  const buildCylindricalStrut = (
    p1: number[],
    p2: number[],
    count: number,
    radius: number,
    grp: number,
  ) => {
    const dx = p2[0]! - p1[0]!;
    const dy = p2[1]! - p1[1]!;
    const dz = p2[2]! - p1[2]!;
    const len = Math.hypot(dx, dy, dz) || 1;

    const dirX = dx / len;
    const dirY = dy / len;
    const dirZ = dz / len;

    const ref = Math.abs(dirX) > 0.85 ? [0, 1, 0] : [1, 0, 0];
    const ux = dirY * ref[2]! - dirZ * ref[1]!;
    const uy = dirZ * ref[0]! - dirX * ref[2]!;
    const uz = dirX * ref[1]! - dirY * ref[0]!;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    const u = [ux / uLen, uy / uLen, uz / uLen];

    const vx = dirY * u[2]! - dirZ * u[1]!;
    const vy = dirZ * u[0]! - dirX * u[2]!;
    const vz = dirX * u[1]! - dirY * u[0]!;

    for (let i = 0; i < count; i++) {
      const t = Math.random();
      const angle = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 0.5) * radius;

      const offX = (u[0]! * Math.cos(angle) + vx * Math.sin(angle)) * r;
      const offY = (u[1]! * Math.cos(angle) + vy * Math.sin(angle)) * r;
      const offZ = (u[2]! * Math.cos(angle) + vz * Math.sin(angle)) * r;

      const px = p1[0]! + dx * t + offX;
      const py = p1[1]! + dy * t + offY;
      const pz = p1[2]! + dz * t + offZ;

      const nx = u[0]! * Math.cos(angle) + vx * Math.sin(angle);
      const ny = u[1]! * Math.cos(angle) + vy * Math.sin(angle);
      const nz = u[2]! * Math.cos(angle) + vz * Math.sin(angle);

      pts.push(px, py, pz);
      grps.push(grp);
      norms.push(nx, ny, nz);
    }
  };

  const buildJunction = (center: number[], radius: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = radius * Math.cbrt(Math.random());

      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.sin(phi) * Math.sin(theta);
      const nz = Math.cos(phi);

      pts.push(center[0]! + r * nx, center[1]! + r * ny, center[2]! + r * nz);
      grps.push(0);
      norms.push(nx, ny, nz);
    }
  };

  const outerCorners = [
    [-sOuter, -sOuter, -sOuter],
    [sOuter, -sOuter, -sOuter],
    [sOuter, sOuter, -sOuter],
    [-sOuter, sOuter, -sOuter],
    [-sOuter, -sOuter, sOuter],
    [sOuter, -sOuter, sOuter],
    [sOuter, sOuter, sOuter],
    [-sOuter, sOuter, sOuter],
  ];

  const innerCorners = [
    [-sInner, -sInner, -sInner],
    [sInner, -sInner, -sInner],
    [sInner, sInner, -sInner],
    [-sInner, sInner, -sInner],
    [-sInner, -sInner, sInner],
    [sInner, -sInner, sInner],
    [sInner, sInner, sInner],
    [-sInner, sInner, sInner],
  ];

  const cubeEdges = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 4],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];

  const effectiveOuterPer = Math.max(outerEdgeBase, outerEdgePer);
  cubeEdges.forEach(([a, b], idx) => {
    const count =
      outerTotal > 12
        ? outerEdgePer + (idx < outerRemainder ? 1 : 0)
        : effectiveOuterPer;
    buildCylindricalStrut(
      outerCorners[a!]!,
      outerCorners[b!]!,
      count,
      outerRadius,
      0,
    );
  });

  cubeEdges.forEach(([a, b]) => {
    buildCylindricalStrut(
      innerCorners[a!]!,
      innerCorners[b!]!,
      innerEdgePer,
      innerRadius,
      0.35,
    );
  });

  for (let i = 0; i < 8; i++) {
    buildCylindricalStrut(
      innerCorners[i]!,
      outerCorners[i]!,
      bridgePer,
      bridgeRadius,
      0.18,
    );
  }

  outerCorners.forEach((c) =>
    buildJunction(c, outerRadius * 1.25, outerJuncPer),
  );
  innerCorners.forEach((c) =>
    buildJunction(c, innerRadius * 1.3, innerJuncPer),
  );

  const positions = new Float32Array(totalPoints * 3);
  const groups = new Float32Array(totalPoints);
  const normals = new Float32Array(totalPoints * 3);

  const available = Math.min(
    totalPoints,
    groups.length,
    Math.floor(pts.length / 3),
  );
  for (let i = 0; i < available; i++) {
    positions[i * 3] = pts[i * 3]!;
    positions[i * 3 + 1] = pts[i * 3 + 1]!;
    positions[i * 3 + 2] = pts[i * 3 + 2]!;
    groups[i] = grps[i]!;
    normals[i * 3] = norms[i * 3]!;
    normals[i * 3 + 1] = norms[i * 3 + 1]!;
    normals[i * 3 + 2] = norms[i * 3 + 2]!;
  }

  shuffleGeometry(positions, groups, normals);

  return {
    positions,
    groups,
    normals,
    pointSize: totalPoints < 12000 ? 31 : 30,
    bobAmp: 0.035,
    rotationSpeed: [0.06, 0.28, 0.03],
    tilt: [0.45, 0.55, 0.1],
  };
}

export function buildStackedSlabsGeometry(
  totalPoints = 9000,
): AgentGeometryData {
  const layers = 3;
  const w = 1.25;
  const h = 0.12;
  const d = 1.25;

  const perLayerBase = Math.floor(totalPoints / layers);
  const remainder = totalPoints - perLayerBase * layers;

  const pts: number[] = [];
  const grps: number[] = [];
  const norms: number[] = [];

  for (let l = 0; l < layers; l++) {
    const y0 = (l - 1) * 0.62;
    const x0 = (l - 1) * 0.22;
    const layerPhase = l / layers;

    const layerTotal = perLayerBase + (l < remainder ? 1 : 0);
    const edgePoints = Math.round(layerTotal * (400 / 3000));
    const corePoints = layerTotal - edgePoints;

    for (let n = 0; n < corePoints; n++) {
      const x = x0 + rnd(-w, w);
      const y = y0 + rnd(-h, h);
      const z = rnd(-d, d);

      pts.push(x, y, z);
      grps.push(layerPhase);

      const ny = y - y0 > 0 ? 0.9 : -0.8;
      norms.push(0, ny, z > 0 ? 0.3 : -0.3);
    }

    for (let e = 0; e < edgePoints; e++) {
      const t = Math.random();
      const side = Math.floor(Math.random() * 4);
      let ex = 0;
      let ez = 0;
      let enx = 0;
      let enz = 0;

      if (side === 0) {
        ex = -w + 2 * w * t;
        ez = -d;
        enz = -1;
      } else if (side === 1) {
        ex = w;
        ez = -d + 2 * d * t;
        enx = 1;
      } else if (side === 2) {
        ex = -w + 2 * w * t;
        ez = d;
        enz = 1;
      } else {
        ex = -w;
        ez = -d + 2 * d * t;
        enx = -1;
      }

      pts.push(x0 + ex, y0 + rnd(-h, h), ez);
      grps.push(layerPhase);
      norms.push(enx, 0.4, enz);
    }
  }

  const positions = new Float32Array(pts);
  const groups = new Float32Array(grps);
  const normals = new Float32Array(norms);

  shuffleGeometry(positions, groups, normals);

  return {
    positions,
    groups,
    normals,
    pointSize: 33,
    bobAmp: 0.12,
    rotationSpeed: [0, 0.22, 0],
    tilt: [0.55, 0.5, 0],
  };
}

export function buildParticleClustersGeometry(
  totalPoints = 4200,
): AgentGeometryData {
  const centers: [number, number, number][] = [
    [-0.9, 0.9, 0.2],
    [0.8, 1.0, -0.4],
    [-1.2, -0.1, -0.3],
    [0.1, 0.1, 0.5],
    [1.1, -0.2, 0.3],
    [-0.8, -1.1, 0.1],
    [0.7, -1.1, -0.2],
  ];

  const basePer = Math.floor(totalPoints / centers.length);
  const remainder = totalPoints - basePer * centers.length;

  const positions = new Float32Array(totalPoints * 3);
  const groups = new Float32Array(totalPoints);
  const normals = new Float32Array(totalPoints * 3);

  let cursor = 0;
  centers.forEach((c, ci) => {
    const r = 0.34 + (ci % 3) * 0.05;
    const count = basePer + (ci < remainder ? 1 : 0);
    for (let n = 0; n < count; n++) {
      const [x, y, z] = randomInSphere(r);
      const i = cursor++;

      positions[i * 3] = c[0]! + x;
      positions[i * 3 + 1] = c[1]! + y;
      positions[i * 3 + 2] = c[2]! + z;

      groups[i] = (ci * 0.37) % 1;

      const len = Math.hypot(x, y, z) || 1;
      normals[i * 3] = x / len;
      normals[i * 3 + 1] = y / len;
      normals[i * 3 + 2] = z / len;
    }
  });

  shuffleGeometry(positions, groups, normals);

  return {
    positions,
    groups,
    normals,
    pointSize: totalPoints > 6000 ? 27 : 33,
    bobAmp: 0.16,
    rotationSpeed: [0.04, 0.22, 0.01],
    tilt: [0.25, 0.35, 0],
  };
}

export function getUnderwriterGeometry(
  key: UnderwriterAgentKey,
  totalPoints = MORPH_POINT_COUNT,
): AgentGeometryData {
  if (key === "treasury") return buildWireCubeGeometry(totalPoints);
  if (key === "actuary") return buildStackedSlabsGeometry(totalPoints);
  return buildParticleClustersGeometry(totalPoints);
}
