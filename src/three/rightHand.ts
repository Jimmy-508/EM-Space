import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PHYSICS_COLORS } from '../physics/constants';
import { Vec3 } from '../physics/vec3';
import { getArrowColorHex, makeTextSprite, toThreeVec } from './primitives';
import { createKeepOutAnchor } from './labelManager';

/**
 * GLB-Based Anatomical 3D RIGHT HAND Loader & Orientation Module
 *
 * Uses the CC0 static right-hand GLB meshes from EM-Hand Lab (public/models/):
 * - right-grip-wire.glb  (Unit 03 長直導線): +Y thumb (I), CCW fingers (B), -X front face
 * - right-grip-coil.glb  (Unit 04 螺線型線圈): +Y thumb (N/B), CCW fingers (I), -X front face
 * - right-open-palm.glb  (Unit 06 右手開掌定則): +X thumb (I), +Y fingers (B), +Z palm (F)
 *
 * Strictly forbids mirroring, negative scaling, non-uniform scaling, or mesh modification.
 * All orientations use proper right-handed orthonormal rotation matrices (det = +1).
 */

export type RightHandKind = 'wire' | 'coil' | 'palm';

const MODEL_PATHS: Record<RightHandKind, string> = {
  wire: './models/right-grip-wire.glb',
  coil: './models/right-grip-coil.glb',
  palm: './models/right-open-palm.glb',
};

const loader = new GLTFLoader();
const templateCache = new Map<RightHandKind, THREE.Group>();
const pendingLoads = new Map<RightHandKind, Promise<THREE.Group>>();

/** Preloads and caches a static right-hand GLB template (safe to call repeatedly). */
export function preloadRightHandGLB(kind: RightHandKind): Promise<THREE.Group> {
  const cached = templateCache.get(kind);
  if (cached) return Promise.resolve(cached);

  const inflight = pendingLoads.get(kind);
  if (inflight) return inflight;

  const promise = new Promise<THREE.Group>((resolve, reject) => {
    loader.load(
      MODEL_PATHS[kind],
      (gltf) => {
        const root = gltf.scene;
        templateCache.set(kind, root);
        pendingLoads.delete(kind);
        resolve(root);
      },
      undefined,
      (err) => {
        pendingLoads.delete(kind);
        reject(err);
      }
    );
  });

  pendingLoads.set(kind, promise);
  return promise;
}

export function isRightHandLoaded(kind: RightHandKind): boolean {
  return templateCache.has(kind);
}

/**
 * Clones the cached GLB scene with independent BufferGeometry and tuned teaching material
 * so clearGroup/disposeObject3D in scenes never disposes the cached template buffers.
 */
function cloneHandTemplate(kind: RightHandKind, theme: 'cosmic' | 'dark' | 'light' = 'cosmic'): THREE.Group | null {
  const template = templateCache.get(kind);
  if (!template) return null;

  const clone = template.clone(true);
  clone.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    // Clone geometry so per-scene disposal never invalidates the cached template
    mesh.geometry = mesh.geometry.clone();

    // Preserve GLB geometry verbatim; apply balanced warm teaching lighting response across dark & light themes
    const isLight = theme === 'light';
    mesh.material = new THREE.MeshStandardMaterial({
      color: isLight ? 0xe6bca1 : 0xf0ccb3,
      roughness: 0.52,
      metalness: 0.02,
      emissive: new THREE.Color(isLight ? 0x160a04 : 0x26140a),
      emissiveIntensity: isLight ? 0.08 : 0.18,
      side: THREE.DoubleSide,
    });
  });

  return clone;
}

function buildCompactArrow(
  start: THREE.Vector3,
  end: THREE.Vector3,
  colorHex: number,
  shaftRadius: number
): THREE.Group {
  const group = new THREE.Group();
  const delta = end.clone().sub(start);
  const len = delta.length();
  if (len < 1e-5) return group;
  const dir = delta.normalize();
  const headLen = Math.min(len * 0.42, shaftRadius * 5.2);
  const shaftLen = Math.max(0.01, len - headLen);

  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.38,
    roughness: 0.3,
  });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftRadius, shaftRadius, shaftLen, 14), mat);
  shaft.position.y = shaftLen / 2;
  const head = new THREE.Mesh(new THREE.ConeGeometry(shaftRadius * 2.4, headLen, 16), mat);
  head.position.y = shaftLen + headLen / 2;

  const holder = new THREE.Group();
  holder.add(shaft, head);
  holder.position.copy(start);
  holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  group.add(holder);

  // Protect arrow shaft & tip from any overlapping smart labels
  const tipKeep = createKeepOutAnchor(30, 2.0);
  tipKeep.position.copy(end);
  const midKeep = createKeepOutAnchor(20, 1.2);
  midKeep.position.copy(start).lerp(end, 0.5);
  group.add(tipKeep, midKeep);

  return group;
}

/**
 * 1. Builds the Unit 03 (Straight Wire) & Unit 04 (Solenoid) Right-Hand Grip assembly
 * from `right-grip-wire.glb` / `right-grip-coil.glb` using strictly positive uniform scaling.
 *
 * Local GLB axes:
 *   +Y = Thumb (I for wire, N pole / internal B for coil)
 *   -X = Front face of curled fingers (facing viewer)
 *   CCW curl around +Y when looking from +Y toward origin
 */
export function createRightHandGripGLB(
  mode: 'wire' | 'coil',
  options: {
    uniformScale?: number;
    theme?: 'cosmic' | 'dark' | 'light';
    showGuides?: boolean;
    showLabels?: boolean;
  } = {}
): THREE.Group | null {
  const {
    uniformScale = mode === 'wire' ? 11.2 : 12.8,
    theme = 'cosmic',
    showGuides = true,
    showLabels = true,
  } = options;

  const handMesh = cloneHandTemplate(mode, theme);
  if (!handMesh) return null;

  const root = new THREE.Group();
  // Strictly positive uniform scaling (never mirrored or non-uniform)
  handMesh.scale.setScalar(uniformScale);
  root.add(handMesh);

  const S = uniformScale;
  const thumbColor = mode === 'wire' ? getArrowColorHex('I', theme) : PHYSICS_COLORS.poleNHex;
  const fingerColor = mode === 'wire' ? getArrowColorHex('B', theme) : getArrowColorHex('I', theme);

  // Keep-out obstacles protecting GLB right-hand thumb, curled fingers, and palm from label overlap
  const handKeepPts: [number, number, number, number][] = [
    [0.0, 0.11 * S, 0.01 * S, 28],   // thumb tip
    [-0.03 * S, 0.01 * S, 0.02 * S, 36], // front curled fingers
    [0.02 * S, 0.01 * S, 0.0, 32],   // palm body
  ];
  for (const [kx, ky, kz, kr] of handKeepPts) {
    const ko = createKeepOutAnchor(kr, 1.8);
    ko.position.set(kx, ky, kz);
    root.add(ko);
  }

  if (showGuides) {
    // Thumb direction arrow parallel to +Y, positioned cleanly outside thumb on -X/+Z side
    const tStart = new THREE.Vector3(-0.046 * S, 0.048 * S, 0.046 * S);
    const tEnd = new THREE.Vector3(-0.046 * S, 0.156 * S, 0.046 * S);
    root.add(buildCompactArrow(tStart, tEnd, thumbColor, 0.003 * S));

    // Curved arc hugging outside the curled fingers on the front (-X) side in exact CCW sense around +Y
    const arcR = (mode === 'wire' ? 0.062 : 0.072) * S;
    const arcY = 0.006 * S;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 22; i++) {
      const a = (0.68 + (i / 22) * 0.66) * Math.PI;
      pts.push(new THREE.Vector3(arcR * Math.cos(a), arcY, -arcR * Math.sin(a)));
    }
    const fMat = new THREE.MeshStandardMaterial({
      color: fingerColor,
      emissive: fingerColor,
      emissiveIntensity: 0.4,
      roughness: 0.3,
    });
    root.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0024 * S, 10, false),
        fMat
      )
    );
    const lastPt = pts[pts.length - 1];
    const prevPt = pts[pts.length - 2];
    const tan = lastPt.clone().sub(prevPt).normalize();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.0074 * S, 0.019 * S, 14), fMat);
    cone.position.copy(lastPt);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan);
    root.add(cone);

    const tipKeep = createKeepOutAnchor(28, 1.8);
    tipKeep.position.copy(lastPt);
    root.add(tipKeep);

    // For Unit 04 coil grip, add a subtle reference coil-axis ring inside the grip hollow (r = 0.011 < 0.0157m)
    if (mode === 'coil') {
      const refPts: THREE.Vector3[] = [];
      const turns = 2.5;
      const rRef = 0.011 * S;
      for (let i = 0; i <= 72; i++) {
        const t = i / 72;
        const a = t * turns * Math.PI * 2;
        refPts.push(new THREE.Vector3(rRef * Math.cos(a), (-0.042 + t * 0.084) * S, -rRef * Math.sin(a)));
      }
      root.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(refPts), 72, 0.0018 * S, 8, false),
          new THREE.MeshStandardMaterial({
            color: PHYSICS_COLORS.copperHex,
            metalness: 0.55,
            roughness: 0.32,
          })
        )
      );
    }
  }

  if (showLabels) {
    const thumbLabel = makeTextSprite(mode === 'wire' ? '拇指：I 電流' : '拇指：N 極', {
      color: mode === 'wire' ? '#FBBF24' : '#FCA5A5',
      bgColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: mode === 'wire' ? '#F59E0B' : '#EF4444',
      category: 'vector',
      minOffsetPx: 30,
      preferAngleRad: -Math.PI / 2,
    });
    thumbLabel.position.set(-0.046 * S, 0.156 * S, 0.046 * S);
    root.add(thumbLabel);

    const fingerLabel = makeTextSprite(mode === 'wire' ? '四指：B 磁場' : '四指：I 電流', {
      color: mode === 'wire' ? '#38BDF8' : '#FBBF24',
      bgColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: mode === 'wire' ? '#38BDF8' : '#F59E0B',
      category: 'vector',
      minOffsetPx: 32,
      preferAngleRad: Math.PI / 3,
    });
    fingerLabel.position.set(-0.062 * S, -0.01 * S, 0.056 * S);
    root.add(fingerLabel);
  }

  return root;
}

/**
 * Orients `right-grip-wire.glb` or `right-grip-coil.glb` using a strict right-handed
 * orthonormal basis (`det = +1`, zero reflection):
 * - Local `+Y` (thumb) aligns strictly with `thumbDir`.
 * - Local `-X` (front face of curled fingers) aims cleanly toward `frontHint` (default +Z camera).
 */
export function orientRightHandGrip(
  hand: THREE.Group,
  thumbDir: Vec3,
  frontHint: Vec3 = { x: 0, y: 0, z: 1 }
): void {
  const uY = toThreeVec(thumbDir).normalize();
  if (uY.lengthSq() < 1e-6) return;

  const hint = toThreeVec(frontHint);
  // Project hint orthogonal to uY; local -X should point along projected hint => uX = -projectedHint
  let frontProj = hint.clone().addScaledVector(uY, -hint.dot(uY));
  if (frontProj.lengthSq() < 1e-5) {
    frontProj = new THREE.Vector3(0, 0, 1).addScaledVector(uY, -uY.z);
    if (frontProj.lengthSq() < 1e-5) {
      frontProj = new THREE.Vector3(1, 0, 0).addScaledVector(uY, -uY.x);
    }
  }
  frontProj.normalize();

  const uX = frontProj.clone().negate();
  // Strict right-handed basis: uZ = uX × uY => det([uX, uY, uZ]) = +1!
  const uZ = new THREE.Vector3().crossVectors(uX, uY).normalize();
  const mat = new THREE.Matrix4().makeBasis(uX, uY, uZ);
  hand.quaternion.setFromRotationMatrix(mat);
}

/**
 * 2. Builds the Unit 06 (Right-Hand Open Palm) assembly from `right-open-palm.glb`
 * using strictly positive uniform scaling.
 *
 * Local GLB axes (verified in EM-Hand-Lab):
 *   +X = Thumb (I 電流 — Gold arrow)
 *   +Y = Four straight fingers (B 磁場 — Blue arrow)
 *   +Z = Palm face normal / push direction (F 受力 — Green arrow)
 */
export function createRightHandOpenPalmGLB(
  options: {
    uniformScale?: number;
    theme?: 'cosmic' | 'dark' | 'light';
    showArrows?: boolean;
    showLabels?: boolean;
  } = {}
): THREE.Group | null {
  const {
    uniformScale = 10.6,
    theme = 'cosmic',
    showArrows = true,
    showLabels = true,
  } = options;

  const handMesh = cloneHandTemplate('palm', theme);
  if (!handMesh) return null;

  const root = new THREE.Group();
  handMesh.scale.setScalar(uniformScale);
  root.add(handMesh);

  const S = uniformScale;

  // Keep-out obstacles protecting GLB open-palm thumb, fingers, and palm center from any label overlap
  const palmKeepPts: [number, number, number, number][] = [
    [0.015 * S, 0.055 * S, 0.01 * S, 36], // palm center
    [0.002 * S, 0.145 * S, 0.004 * S, 30], // four fingertips
    [0.105 * S, 0.035 * S, 0.004 * S, 26], // thumb tip
  ];
  for (const [kx, ky, kz, kr] of palmKeepPts) {
    const ko = createKeepOutAnchor(kr, 2.0);
    ko.position.set(kx, ky, kz);
    root.add(ko);
  }

  // Arrow endpoints match EM-Hand-Lab's exact calibrated GLB anchor points!
  if (showArrows) {
    // Gold arrow along Thumb (+X = I)
    root.add(
      buildCompactArrow(
        new THREE.Vector3(0.118 * S, 0.035 * S, 0.004 * S),
        new THREE.Vector3(0.195 * S, 0.035 * S, 0.004 * S),
        getArrowColorHex('I', theme),
        0.003 * S
      )
    );
    // Blue arrow along Four Fingers (+Y = B)
    root.add(
      buildCompactArrow(
        new THREE.Vector3(0.002 * S, 0.165 * S, 0.004 * S),
        new THREE.Vector3(0.002 * S, 0.242 * S, 0.004 * S),
        getArrowColorHex('B', theme),
        0.003 * S
      )
    );
    // Green arrow perpendicular outward from Palm Center (+Z = F)
    root.add(
      buildCompactArrow(
        new THREE.Vector3(0.015 * S, 0.055 * S, 0.022 * S),
        new THREE.Vector3(0.015 * S, 0.055 * S, 0.115 * S),
        getArrowColorHex('F', theme),
        0.0034 * S
      )
    );
  }

  if (showLabels) {
    const thumbTag = makeTextSprite('拇指：I', {
      color: '#FBBF24',
      bgColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: '#F59E0B',
      category: 'vector',
      minOffsetPx: 28,
    });
    thumbTag.position.set(0.195 * S, 0.035 * S, 0.004 * S);
    root.add(thumbTag);

    const fingersTag = makeTextSprite('四指：B', {
      color: '#38BDF8',
      bgColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: '#38BDF8',
      category: 'vector',
      minOffsetPx: 28,
    });
    fingersTag.position.set(0.002 * S, 0.242 * S, 0.004 * S);
    root.add(fingersTag);

    const palmTag = makeTextSprite('掌心：F', {
      color: '#4ADE80',
      bgColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: '#22C55E',
      category: 'vector',
      minOffsetPx: 28,
    });
    palmTag.position.set(0.015 * S, 0.055 * S, 0.115 * S);
    root.add(palmTag);
  }

  return root;
}

/**
 * Orients `right-open-palm.glb` strictly to an orthonormal right-handed basis
 * (thumb = uI, fingers = uB, palm = uF = uI × uB). Guaranteed det = +1 (zero reflection).
 */
export function orientRightHandOpenPalm(
  hand: THREE.Group,
  thumbI: Vec3,
  fingersB: Vec3,
  palmF: Vec3
): void {
  const xAxis = toThreeVec(thumbI).normalize();
  const yAxis = toThreeVec(fingersB).normalize();
  const zAxis = toThreeVec(palmF).normalize();
  const mat = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  hand.quaternion.setFromRotationMatrix(mat);
}
