"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type BlockProps = {
  title?: string;
  description?: string;
  className?: string;
  style?: React.CSSProperties;
  color?: string;
  isSelected?: boolean;
  showTooltip?: boolean;
  enableOrbit?: boolean;
  reducedMotion?: boolean;
};

export type DotBlockMotionMode = "default" | "containment" | "prism";

type Props = BlockProps & {
  positions: Float32Array;
  groups: Float32Array;
  normals?: Float32Array;
  pointSize?: number;
  rotationSpeed?: [number, number, number];
  tilt?: [number, number, number];
  bobAmp?: number;
  motionMode?: DotBlockMotionMode;
  morphDurationMs?: number;
};

const vertexShader = `
  uniform float uTime;
  uniform float uSize;
  uniform float uTargetSize;
  uniform float uAmp;
  uniform float uTargetAmp;
  uniform float uMorph;
  uniform float uHover;
  uniform float uSelected;
  uniform float uPixelRatio;
  uniform float uMotionMode;
  attribute float aGroup;
  attribute float aTargetGroup;
  attribute float aSeed;
  attribute vec3 aNormal;
  attribute vec3 aTargetPosition;
  attribute vec3 aTargetNormal;
  varying float vDepth;
  varying float vSeed;
  varying float vLighting;
  varying float vHighlight;

  vec3 rotateX(vec3 p, float a) {
    float s = sin(a);
    float c = cos(a);
    return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
  }

  vec3 rotateY(vec3 p, float a) {
    float s = sin(a);
    float c = cos(a);
    return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  }

  void main() {
    float stagger = aSeed * 0.28;
    float localMorph = clamp((uMorph - stagger) / 0.72, 0.0, 1.0);
    float easedMorph = localMorph * localMorph * (3.0 - 2.0 * localMorph);

    vec3 basePos = mix(position, aTargetPosition, easedMorph);
    float burst = sin(easedMorph * 3.14159265);
    float swirlAngle = burst * 0.75 * (aSeed - 0.5);
    basePos = rotateY(basePos, swirlAngle);
    vec3 jitter = vec3(
      aSeed - 0.5,
      fract(aSeed * 7.13) - 0.5,
      fract(aSeed * 13.37) - 0.5
    ) * 0.55;
    vec3 burstDir = normalize(basePos + jitter + vec3(0.0001));
    vec3 p = basePos + burstDir * burst * 0.42 * (0.4 + aSeed * 0.6);

    vec3 n = normalize(mix(aNormal, aTargetNormal, easedMorph) + vec3(0.0001));
    float grp = mix(aGroup, aTargetGroup, easedMorph);
    float curAmp = mix(uAmp, uTargetAmp, easedMorph);
    float curSize = mix(uSize, uTargetSize, easedMorph);

    float highlight = burst * 0.42;
    float sizeBoost = 1.0 + burst * 0.3;

    if (uMotionMode < 0.5) {
      p.y += sin(uTime * 0.9 + grp * 6.2831) * curAmp;
      p.x += cos(uTime * 0.6 + grp * 6.2831) * curAmp * 0.35;
    } else if (uMotionMode < 1.5) {
      if (grp < 0.05) {
        p *= 1.0 + 0.015 * sin(uTime * 1.4);
      } else if (grp < 0.75) {
        float clampPulse = pow(max(sin(uTime * 0.95), 0.0), 6.0);
        float ringScale = 1.0 - 0.075 * clampPulse;
        float speed = 0.24 + grp * 0.35;
        float dir = grp < 0.3 ? 1.0 : (grp < 0.5 ? -1.0 : 0.85);
        float ay = uTime * speed * dir;
        float ax = uTime * 0.14 * dir;
        p = rotateY(p, ay);
        p = rotateX(p, ax);
        p *= ringScale;
        n = rotateY(n, ay);
        n = rotateX(n, ax);
        highlight = max(highlight, clampPulse * 0.45 + step(0.88, aSeed) * 0.22);
      } else {
        float orbitY = uTime * 0.32;
        float orbitX = sin(uTime * 0.25) * 0.18;
        p = rotateY(p, orbitY);
        p = rotateX(p, orbitX);
        n = rotateY(n, orbitY);
        n = rotateX(n, orbitX);
        highlight = max(highlight, step(0.82, aSeed) * 0.55);
      }
    } else {
      if (grp < 0.65) {
        float dir = grp < 0.2 ? 1.0 : (grp < 0.4 ? -0.8 : 0.65);
        float angle = uTime * 0.22 * dir;
        p = rotateY(p, angle);
        n = rotateY(n, angle);
        p.y += sin(uTime * 0.9 + grp * 6.2831) * curAmp;
      } else if (grp < 0.8) {
        p.y += sin(uTime * 0.5) * 0.018;
      } else {
        p.y = mod(p.y + 1.05 + uTime * 0.52, 2.1) - 1.05;
        highlight = max(highlight, 0.4);
      }

      float scanY = -1.25 + fract(uTime * 0.32) * 2.5;
      float scanBand = exp(-pow((p.y - scanY) * 4.5, 2.0));
      highlight = max(highlight, scanBand * 0.85);
      sizeBoost = max(sizeBoost, 1.0 + scanBand * 0.35);
    }

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    vec3 N = normalize(mat3(modelViewMatrix) * n);
    vec3 keyLight = normalize(vec3(0.55, 0.75, 0.85));
    float diff = max(dot(N, keyLight), 0.0);
    float facing = max(dot(N, vec3(0.0, 0.0, 1.0)), 0.0);
    float ambient = 0.16;

    vLighting = ambient + diff * 0.72 + facing * 0.12;

    float twinkle = 0.9 + 0.1 * sin(uTime * 1.5 + aSeed * 25.0);
    float scaleByLight = mix(0.72, 1.15, clamp(vLighting, 0.0, 1.0));
    gl_PointSize = curSize * uPixelRatio * scaleByLight * sizeBoost * (1.0 + uHover * 0.12 + uSelected * 0.08) * twinkle / -mv.z;

    vDepth = clamp((-mv.z - 3.5) / 4.0, 0.0, 1.0);
    vSeed = aSeed;
    vHighlight = highlight;
  }
`;

const fragmentShader = `
  uniform vec3 uColor;
  uniform vec3 uTargetColor;
  uniform float uMorph;
  uniform float uHover;
  uniform float uSelected;
  varying float vDepth;
  varying float vSeed;
  varying float vLighting;
  varying float vHighlight;

  void main() {
    vec2 p = abs((gl_PointCoord - 0.5) * 2.0);
    float d = max(p.x * 0.8660254 + p.y * 0.5, p.y);
    if (d > 1.0) discard;

    float edge = smoothstep(1.0, 0.4, d);

    vec3 activeColor = mix(uColor, uTargetColor, uMorph);
    vec3 darkShadow = activeColor * 0.16;
    vec3 brightLit = activeColor * 1.38;
    vec3 col = mix(darkShadow, brightLit, clamp(vLighting, 0.0, 1.0));

    col = mix(col, col * 0.65, vDepth);

    float boost = (uHover * 0.22) + (uSelected * 0.4);
    col *= (1.0 + boost);
    col += vec3(0.18) * (uHover * step(0.65, vSeed) + uSelected * 0.3) * vLighting;
    col = mix(col, vec3(1.0), clamp(vHighlight, 0.0, 0.85));

    float alpha = edge * mix(0.28, 0.96, clamp(vLighting, 0.0, 1.0));
    alpha *= (1.0 - vDepth * 0.22 + uSelected * 0.15);
    alpha = max(alpha, edge * clamp(vHighlight, 0.0, 0.9));

    gl_FragColor = vec4(col, min(alpha, 1.0));
  }
`;

function getMotionModeValue(mode: DotBlockMotionMode): number {
  if (mode === "containment") return 1.0;
  if (mode === "prism") return 2.0;
  return 0.0;
}

function buildFallbackNormals(positions: Float32Array): Float32Array {
  const normArray = new Float32Array(positions.length);
  const count = positions.length / 3;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3]!;
    const y = positions[i * 3 + 1]!;
    const z = positions[i * 3 + 2]!;
    const len = Math.hypot(x, y, z) || 1;
    normArray[i * 3] = x / len;
    normArray[i * 3 + 1] = y / len;
    normArray[i * 3 + 2] = z / len;
  }
  return normArray;
}

export default function DotBlockCanvas(props: Props) {
  const {
    positions,
    groups,
    normals,
    color = "#34c7b0",
    pointSize = 34,
    rotationSpeed = [0, 0.22, 0],
    tilt = [0.45, 0.6, 0],
    bobAmp = 0.0,
    motionMode = "default",
    morphDurationMs = 0,
    title,
    description,
    className,
    style,
    isSelected = false,
    showTooltip = true,
    enableOrbit = false,
    reducedMotion = false,
  } = props;

  const containerRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const initPositions = useRef(positions);
  const initGroups = useRef(groups);
  const initNormals = useRef(normals);
  const initTilt = useRef(tilt);

  const stateRef = useRef({
    color,
    pointSize,
    bobAmp,
    rotationSpeed,
    motionMode,
    hovered,
    isSelected,
    enableOrbit,
    reducedMotion,
    isDragging: false,
  });

  const runtimeRef = useRef<{
    geometry: THREE.BufferGeometry;
    uniforms: {
      uTime: { value: number };
      uSize: { value: number };
      uTargetSize: { value: number };
      uAmp: { value: number };
      uTargetAmp: { value: number };
      uMorph: { value: number };
      uHover: { value: number };
      uSelected: { value: number };
      uPixelRatio: { value: number };
      uColor: { value: THREE.Color };
      uTargetColor: { value: THREE.Color };
      uMotionMode: { value: number };
    };
    hitBoxMesh: THREE.Mesh;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls | null;
    isCoarsePointer: boolean;
    morphAnim: {
      active: boolean;
      elapsed: number;
      duration: number;
    };
    lastTargets: {
      positions: Float32Array;
      groups: Float32Array;
      normals: Float32Array | undefined;
      color: string;
      pointSize: number;
      bobAmp: number;
    };
  } | null>(null);

  useEffect(() => {
    stateRef.current = {
      ...stateRef.current,
      color,
      pointSize,
      bobAmp,
      rotationSpeed,
      motionMode,
      hovered,
      isSelected,
      enableOrbit,
      reducedMotion,
    };
  }, [
    color,
    pointSize,
    bobAmp,
    rotationSpeed,
    motionMode,
    hovered,
    isSelected,
    enableOrbit,
    reducedMotion,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      40,
      container.clientWidth / (container.clientHeight || 1),
      0.1,
      1000,
    );
    camera.position.set(0, 0, 6);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const pos = initPositions.current;
    const grp = initGroups.current;
    const normArray =
      initNormals.current && initNormals.current.length === pos.length
        ? initNormals.current
        : buildFallbackNormals(pos);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(pos), 3),
    );
    geometry.setAttribute(
      "aTargetPosition",
      new THREE.BufferAttribute(new Float32Array(pos), 3),
    );
    geometry.setAttribute(
      "aGroup",
      new THREE.BufferAttribute(new Float32Array(grp), 1),
    );
    geometry.setAttribute(
      "aTargetGroup",
      new THREE.BufferAttribute(new Float32Array(grp), 1),
    );
    geometry.setAttribute(
      "aNormal",
      new THREE.BufferAttribute(new Float32Array(normArray), 3),
    );
    geometry.setAttribute(
      "aTargetNormal",
      new THREE.BufferAttribute(new Float32Array(normArray), 3),
    );

    const seeds = new Float32Array(grp.length);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));

    geometry.computeBoundingBox();
    const bbox = geometry.boundingBox!;
    const bboxSize = bbox.getSize(new THREE.Vector3());
    const bboxCenter = bbox.getCenter(new THREE.Vector3());

    const initialColor = new THREE.Color(stateRef.current.color);
    const uniforms = {
      uTime: { value: 0 },
      uSize: { value: stateRef.current.pointSize },
      uTargetSize: { value: stateRef.current.pointSize },
      uAmp: { value: stateRef.current.bobAmp },
      uTargetAmp: { value: stateRef.current.bobAmp },
      uMorph: { value: 1.0 },
      uHover: { value: 0 },
      uSelected: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() },
      uColor: { value: initialColor.clone() },
      uTargetColor: { value: initialColor.clone() },
      uMotionMode: { value: getMotionModeValue(stateRef.current.motionMode) },
    };

    const shaderMaterial = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    const pointsMesh = new THREE.Points(geometry, shaderMaterial);
    const rootGroup = new THREE.Group();
    rootGroup.rotation.set(
      initTilt.current[0],
      initTilt.current[1],
      initTilt.current[2],
    );
    rootGroup.add(pointsMesh);

    const hitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const hitBoxMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const hitBoxMesh = new THREE.Mesh(hitBoxGeo, hitBoxMat);
    hitBoxMesh.scale.copy(bboxSize);
    hitBoxMesh.position.copy(bboxCenter);
    rootGroup.add(hitBoxMesh);

    scene.add(rootGroup);

    const isCoarsePointer =
      typeof window !== "undefined" &&
      window.matchMedia("(hover: none) and (pointer: coarse)").matches;

    const morphAnim = {
      active: false,
      elapsed: 0,
      duration: 0.9,
    };

    runtimeRef.current = {
      geometry,
      uniforms,
      hitBoxMesh,
      camera,
      renderer,
      controls: null,
      isCoarsePointer,
      morphAnim,
      lastTargets: {
        positions: pos,
        groups: grp,
        normals: initNormals.current,
        color: stateRef.current.color,
        pointSize: stateRef.current.pointSize,
        bobAmp: stateRef.current.bobAmp,
      },
    };

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2(-999, -999);

    const onPointerMove = (e: MouseEvent) => {
      if (stateRef.current.isDragging) {
        setHovered(false);
        return;
      }

      const rect = container.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      mouse.set(x, y);

      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObject(hitBoxMesh);
      const isHit = intersects.length > 0;
      setHovered(isHit);

      if (tipRef.current) {
        const tip = tipRef.current;
        const tipW = tip.offsetWidth || 230;
        const tipH = tip.offsetHeight || 60;
        const offsetX = e.clientX - rect.left;
        const offsetY = e.clientY - rect.top;

        let posX = offsetX + 14;
        let posY = offsetY + 14;

        if (posX + tipW > rect.width - 8) {
          posX = offsetX - tipW - 14;
        }
        if (posY + tipH > rect.height - 8) {
          posY = offsetY - tipH - 14;
        }

        posX = Math.max(6, Math.min(posX, rect.width - tipW - 6));
        posY = Math.max(6, Math.min(posY, rect.height - tipH - 6));

        tip.style.transform = `translate3d(${posX}px, ${posY}px, 0)`;
      }
    };

    const onPointerLeave = () => {
      mouse.set(-999, -999);
      setHovered(false);
    };

    container.addEventListener("mousemove", onPointerMove);
    container.addEventListener("mouseleave", onPointerLeave);

    let frameId: number;
    const clock = new THREE.Clock();
    let currentSpeedMult = 1.0;

    const animate = () => {
      const dt = clock.getDelta();
      const time = clock.getElapsedTime();
      const cur = stateRef.current;
      const runtime = runtimeRef.current;

      uniforms.uTime.value = time;
      uniforms.uPixelRatio.value = renderer.getPixelRatio();
      uniforms.uMotionMode.value = getMotionModeValue(cur.motionMode);

      if (morphAnim.active) {
        morphAnim.elapsed += dt;
        const t =
          morphAnim.duration > 0
            ? Math.min(1, morphAnim.elapsed / morphAnim.duration)
            : 1;
        uniforms.uMorph.value = t;
        if (t >= 1) {
          morphAnim.active = false;
        }
      } else {
        uniforms.uSize.value = cur.pointSize;
        uniforms.uTargetSize.value = cur.pointSize;
        uniforms.uAmp.value = cur.bobAmp;
        uniforms.uTargetAmp.value = cur.bobAmp;
      }

      uniforms.uHover.value = THREE.MathUtils.damp(
        uniforms.uHover.value,
        cur.hovered && !cur.isDragging ? 1 : 0,
        5,
        dt,
      );

      uniforms.uSelected.value = THREE.MathUtils.damp(
        uniforms.uSelected.value,
        cur.isSelected ? 1 : 0,
        5,
        dt,
      );

      const controls = runtime?.controls ?? null;
      if (controls) {
        controls.autoRotate = !cur.reducedMotion && !cur.isDragging;
        controls.update();
      } else if (!cur.reducedMotion) {
        const targetSpeedMult = cur.isSelected ? 0 : cur.hovered ? 1.3 : 1.0;
        currentSpeedMult = THREE.MathUtils.damp(
          currentSpeedMult,
          targetSpeedMult,
          4.5,
          dt,
        );

        rootGroup.rotation.x += cur.rotationSpeed[0] * dt * currentSpeedMult;
        rootGroup.rotation.y += cur.rotationSpeed[1] * dt * currentSpeedMult;
        rootGroup.rotation.z += cur.rotationSpeed[2] * dt * currentSpeedMult;
      }

      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };

    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      container.removeEventListener("mousemove", onPointerMove);
      container.removeEventListener("mouseleave", onPointerLeave);
      runtimeRef.current?.controls?.dispose();
      runtimeRef.current = null;
      geometry.dispose();
      shaderMaterial.dispose();
      hitBoxGeo.dispose();
      hitBoxMat.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    if (!enableOrbit) {
      if (runtime.controls) {
        runtime.controls.dispose();
        runtime.controls = null;
      }
      runtime.camera.position.set(0, 0, 6);
      runtime.camera.lookAt(0, 0, 0);
      runtime.renderer.domElement.style.touchAction = "auto";
      stateRef.current.isDragging = false;
      setIsDragging(false);
      return;
    }

    const controls = new OrbitControls(
      runtime.camera,
      runtime.renderer.domElement,
    );
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.rotateSpeed = 0.75;
    controls.autoRotate = !reducedMotion;
    controls.autoRotateSpeed = 1.1;

    if (runtime.isCoarsePointer) {
      controls.enableRotate = false;
      runtime.renderer.domElement.style.touchAction = "pan-y";
    } else {
      runtime.renderer.domElement.style.touchAction = "none";
    }

    const onStart = () => {
      stateRef.current.isDragging = true;
      setIsDragging(true);
      setHovered(false);
    };

    const onEnd = () => {
      stateRef.current.isDragging = false;
      setIsDragging(false);
    };

    controls.addEventListener("start", onStart);
    controls.addEventListener("end", onEnd);
    runtime.controls = controls;

    return () => {
      controls.removeEventListener("start", onStart);
      controls.removeEventListener("end", onEnd);
      controls.dispose();
      if (runtime.controls === controls) {
        runtime.controls = null;
      }
    };
  }, [enableOrbit, reducedMotion]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const { geometry, uniforms, hitBoxMesh, morphAnim, lastTargets } = runtime;
    const geometryChanged =
      lastTargets.positions !== positions ||
      lastTargets.groups !== groups ||
      lastTargets.normals !== normals;
    const visualChanged =
      lastTargets.color !== color ||
      lastTargets.pointSize !== pointSize ||
      lastTargets.bobAmp !== bobAmp;

    if (!geometryChanged && !visualChanged) return;

    const srcPosAttr = geometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    const tgtPosAttr = geometry.getAttribute(
      "aTargetPosition",
    ) as THREE.BufferAttribute;
    const srcNormAttr = geometry.getAttribute(
      "aNormal",
    ) as THREE.BufferAttribute;
    const tgtNormAttr = geometry.getAttribute(
      "aTargetNormal",
    ) as THREE.BufferAttribute;
    const srcGrpAttr = geometry.getAttribute("aGroup") as THREE.BufferAttribute;
    const tgtGrpAttr = geometry.getAttribute(
      "aTargetGroup",
    ) as THREE.BufferAttribute;
    const seedAttr = geometry.getAttribute("aSeed") as THREE.BufferAttribute;

    const curMorph = uniforms.uMorph.value;

    if (geometryChanged && positions.length === srcPosAttr.array.length) {
      const srcPos = srcPosAttr.array as Float32Array;
      const tgtPos = tgtPosAttr.array as Float32Array;
      const srcNorm = srcNormAttr.array as Float32Array;
      const tgtNorm = tgtNormAttr.array as Float32Array;
      const srcGrp = srcGrpAttr.array as Float32Array;
      const tgtGrp = tgtGrpAttr.array as Float32Array;
      const seeds = seedAttr.array as Float32Array;
      const count = seeds.length;

      for (let i = 0; i < count; i++) {
        const stagger = seeds[i]! * 0.28;
        const localMorph = Math.min(
          1,
          Math.max(0, (curMorph - stagger) / 0.72),
        );
        const eased = localMorph * localMorph * (3 - 2 * localMorph);

        const i3 = i * 3;
        srcPos[i3] = srcPos[i3]! + (tgtPos[i3]! - srcPos[i3]!) * eased;
        srcPos[i3 + 1] =
          srcPos[i3 + 1]! + (tgtPos[i3 + 1]! - srcPos[i3 + 1]!) * eased;
        srcPos[i3 + 2] =
          srcPos[i3 + 2]! + (tgtPos[i3 + 2]! - srcPos[i3 + 2]!) * eased;

        const nx = srcNorm[i3]! + (tgtNorm[i3]! - srcNorm[i3]!) * eased;
        const ny =
          srcNorm[i3 + 1]! + (tgtNorm[i3 + 1]! - srcNorm[i3 + 1]!) * eased;
        const nz =
          srcNorm[i3 + 2]! + (tgtNorm[i3 + 2]! - srcNorm[i3 + 2]!) * eased;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        srcNorm[i3] = nx / nLen;
        srcNorm[i3 + 1] = ny / nLen;
        srcNorm[i3 + 2] = nz / nLen;

        srcGrp[i] = srcGrp[i]! + (tgtGrp[i]! - srcGrp[i]!) * eased;
      }

      srcPosAttr.needsUpdate = true;
      srcNormAttr.needsUpdate = true;
      srcGrpAttr.needsUpdate = true;

      tgtPos.set(positions);
      const nextNormals =
        normals && normals.length === positions.length
          ? normals
          : buildFallbackNormals(positions);
      tgtNorm.set(nextNormals);
      tgtGrp.set(groups);

      tgtPosAttr.needsUpdate = true;
      tgtNormAttr.needsUpdate = true;
      tgtGrpAttr.needsUpdate = true;

      const nextBox = new THREE.Box3().setFromArray(positions);
      const nextSize = nextBox.getSize(new THREE.Vector3());
      const nextCenter = nextBox.getCenter(new THREE.Vector3());
      hitBoxMesh.scale.copy(nextSize);
      hitBoxMesh.position.copy(nextCenter);
    }

    uniforms.uColor.value.lerp(uniforms.uTargetColor.value, curMorph);
    uniforms.uTargetColor.value.set(color);

    uniforms.uSize.value =
      uniforms.uSize.value +
      (uniforms.uTargetSize.value - uniforms.uSize.value) * curMorph;
    uniforms.uTargetSize.value = pointSize;

    uniforms.uAmp.value =
      uniforms.uAmp.value +
      (uniforms.uTargetAmp.value - uniforms.uAmp.value) * curMorph;
    uniforms.uTargetAmp.value = bobAmp;

    if (reducedMotion || morphDurationMs <= 0) {
      uniforms.uColor.value.set(color);
      uniforms.uTargetColor.value.set(color);
      uniforms.uSize.value = pointSize;
      uniforms.uTargetSize.value = pointSize;
      uniforms.uAmp.value = bobAmp;
      uniforms.uTargetAmp.value = bobAmp;
      uniforms.uMorph.value = 1;
      morphAnim.active = false;
    } else {
      uniforms.uMorph.value = 0;
      morphAnim.elapsed = 0;
      morphAnim.duration = morphDurationMs / 1000;
      morphAnim.active = true;
    }

    runtime.lastTargets = {
      positions,
      groups,
      normals,
      color,
      pointSize,
      bobAmp,
    };
  }, [
    positions,
    groups,
    normals,
    color,
    pointSize,
    bobAmp,
    morphDurationMs,
    reducedMotion,
  ]);

  const hasTooltipContent = Boolean(title) || Boolean(description);
  const canOrbitWithPointer =
    enableOrbit && !(runtimeRef.current?.isCoarsePointer ?? false);
  const resolvedCursor = canOrbitWithPointer
    ? isDragging
      ? "grabbing"
      : "grab"
    : "pointer";

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        minHeight: 200,
        cursor: resolvedCursor,
        ...style,
      }}
    >
      {showTooltip && hasTooltipContent && (
        <div
          ref={tipRef}
          aria-hidden={!hovered || isDragging}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            pointerEvents: "none",
            opacity: hovered && !isDragging ? 1 : 0,
            transition: "opacity 160ms ease",
            maxWidth: 240,
            padding: "8px 10px",
            background: "rgba(10, 15, 20, 0.92)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            borderRadius: 6,
            color: "#e0e4e6",
            fontFamily: "var(--font-mono), monospace",
            fontSize: 11,
            lineHeight: 1.45,
            letterSpacing: "0.02em",
            backdropFilter: "blur(8px)",
            zIndex: 50,
            boxShadow: "0 8px 24px -4px rgba(0, 0, 0, 0.55)",
            whiteSpace: "normal",
          }}
        >
          {title && (
            <div style={{ fontWeight: 600, color: "#fff", marginBottom: 3 }}>
              {title}
            </div>
          )}
          {description && <div style={{ opacity: 0.85 }}>{description}</div>}
        </div>
      )}
    </div>
  );
}
