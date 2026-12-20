import * as THREE from 'three';
import { PHYSICS_COLORS } from '../physics/constants';
import { Vec3 } from '../physics/vec3';
import {
  createKeepOutAnchor,
  createSmartLabelAnchor,
  LabelCategory,
} from './labelManager';

export function toThreeVec(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z);
}

/**
 * Returns theme-legible high-contrast 3D hex colors for I (gold), B (cyan-blue), F (green)
 * so arrows stand out sharply in Cosmic, Dark, AND Light themes.
 */
export function getArrowColorHex(
  kind: 'I' | 'B' | 'F',
  theme: 'cosmic' | 'dark' | 'light' = 'cosmic'
): number {
  if (theme === 'light') {
    if (kind === 'I') return 0xd97706;
    if (kind === 'B') return 0x0284c7;
    return 0x16a34a;
  }
  if (kind === 'I') return PHYSICS_COLORS.currentHex;
  if (kind === 'B') return PHYSICS_COLORS.fieldHex;
  return PHYSICS_COLORS.forceHex;
}

function inferLabelMetadata(text: string): {
  category: LabelCategory;
  shortText?: string;
  minOffsetPx: number;
} {
  const trimmed = text.trim();
  // Essential polarity, terminal, compass cardinal, and meter identifiers (stay visible even when aux labels are hidden)
  if (
    trimmed === 'N' ||
    trimmed === 'S' ||
    trimmed === 'N 極' ||
    trimmed === 'S 極' ||
    trimmed === '+' ||
    trimmed === '−' ||
    trimmed === '?' ||
    trimmed === '北 N' ||
    trimmed === '南 S' ||
    trimmed === '東 E' ||
    trimmed === '西 W' ||
    trimmed === '檢流計 G'
  ) {
    return { category: 'essential', minOffsetPx: 14 };
  }

  // Core physical quantity / hand direction labels
  if (
    trimmed.startsWith('I ') ||
    trimmed.startsWith('B ') ||
    trimmed.startsWith('F ') ||
    trimmed.startsWith('拇指') ||
    trimmed.startsWith('四指') ||
    trimmed.startsWith('掌心') ||
    trimmed.startsWith('⊙') ||
    trimmed.startsWith('⊗')
  ) {
    const shortMap: Record<string, string> = {
      '拇指：I 電流': '拇指 I',
      '四指：B 磁場': '四指 B',
      '四指：I 電流': '四指 I',
      '拇指：N 極': '拇指 N',
      'B 磁場 (N→S)': 'B 磁場',
      '⊙ 箭頭朝向你（射出紙面）': '⊙ 出紙面',
      '⊗ 箭尾朝向你（射入紙面）': '⊗ 入紙面',
    };
    return {
      category: 'vector',
      shortText: shortMap[trimmed],
      minOffsetPx: 30,
    };
  }

  // Auxiliary apparatus / environment labels
  const auxShortMap: Record<string, string> = {
    '半圓形集電環與電刷': '換向器與電刷',
    '兩個完整集電環與電刷': '雙集電環',
    '地磁（向北）': '地磁',
    '開關：閉合': '通路',
    '開關：斷開': '斷路',
  };
  return {
    category: 'aux',
    shortText: auxShortMap[trimmed],
    minOffsetPx: 34,
  };
}

/**
 * Creates a screen-space dynamically avoiding Smart Label Anchor (replacing old scaling THREE.Sprite).
 * Preserves exact call signature so all units seamlessly inherit collision avoidance,
 * clamped screen typography, leader lines, and global show/hide control.
 */
export function makeTextSprite(
  text: string,
  options: {
    color?: string;
    bgColor?: string;
    borderColor?: string;
    fontSize?: number;
    scale?: number;
    category?: LabelCategory;
    shortText?: string;
    minOffsetPx?: number;
    preferAngleRad?: number;
  } = {}
): THREE.Object3D {
  const inferred = inferLabelMetadata(text);
  return createSmartLabelAnchor(text, {
    category: options.category ?? inferred.category,
    shortText: options.shortText ?? inferred.shortText,
    color: options.color ?? '#FFFFFF',
    bgColor: options.bgColor ?? 'rgba(15, 23, 42, 0.90)',
    borderColor: options.borderColor ?? 'rgba(148, 163, 184, 0.45)',
    minOffsetPx: options.minOffsetPx ?? inferred.minOffsetPx,
    preferAngleRad: options.preferAngleRad,
  });
}

/**
 * Unified Scientific 3D Vector Arrow (consistent shaft-to-head proportions + automatic keep-out obstacles).
 */
export function createVectorArrow3D(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  len: number,
  colorHex: number,
  options: {
    shaftRadius?: number;
    headLength?: number;
    headRadius?: number;
    label?: string;
    labelColor?: string;
    labelScale?: number;
    labelPreferAngle?: number;
  } = {}
): THREE.Group {
  const group = new THREE.Group();
  if (len < 0.01 || dir.lengthSq() < 1e-8) return group;

  const unit = dir.clone().normalize();
  const shaftRadius = options.shaftRadius ?? 0.046;
  const headLength = Math.min(len * 0.42, options.headLength ?? Math.max(0.24, shaftRadius * 5.4));
  const headRadius = options.headRadius ?? shaftRadius * 2.38;
  const shaftLen = Math.max(0.01, len - headLength);

  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.32,
    metalness: 0.14,
    emissive: colorHex,
    emissiveIntensity: 0.24,
  });

  const shaftGeo = new THREE.CylinderGeometry(shaftRadius, shaftRadius, shaftLen, 14);
  const shaft = new THREE.Mesh(shaftGeo, mat);
  shaft.position.y = shaftLen / 2;

  const headGeo = new THREE.ConeGeometry(headRadius, headLength, 16);
  const head = new THREE.Mesh(headGeo, mat);
  head.position.y = shaftLen + headLength / 2;

  const arrowLocal = new THREE.Group();
  arrowLocal.add(shaft, head);

  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);
  arrowLocal.quaternion.copy(quat);
  arrowLocal.position.copy(origin);
  group.add(arrowLocal);

  // Register keep-out zones on shaft midpoint & arrow tip so smart labels NEVER cover direction arrows!
  const midKeep = createKeepOutAnchor(22, 1.3);
  midKeep.position.copy(origin).addScaledVector(unit, len * 0.5);
  const tipKeep = createKeepOutAnchor(34, 2.2);
  tipKeep.position.copy(origin).addScaledVector(unit, len);
  group.add(midKeep, tipKeep);

  if (options.label) {
    const anchorPos = origin.clone().addScaledVector(unit, len * 0.88);
    const hexCss = options.labelColor ?? `#${colorHex.toString(16).padStart(6, '0')}`;
    const lbl = makeTextSprite(options.label, {
      color: hexCss,
      borderColor: hexCss,
      category: 'vector',
      minOffsetPx: 32,
      preferAngleRad: options.labelPreferAngle,
    });
    lbl.position.copy(anchorPos);
    group.add(lbl);
  }

  return group;
}

/**
 * Detached Tangent Current Arrow (full shaft + crisp triangular cone head) placed OUTSIDE
 * a wire or curved/helical coil surface along `outwardNormal`, eliminating "beads on wire" artifacts!
 */
export function createDetachedTangentArrow3D(
  wirePoint: THREE.Vector3,
  tangentDir: THREE.Vector3,
  outwardNormal: THREE.Vector3,
  options: {
    offsetDist?: number;
    length?: number;
    shaftRadius?: number;
    colorHex?: number;
    registerKeepOut?: boolean;
  } = {}
): THREE.Group {
  const {
    offsetDist = 0.2,
    length = 0.44,
    shaftRadius = 0.028,
    colorHex = PHYSICS_COLORS.currentHex,
    registerKeepOut = true,
  } = options;

  const group = new THREE.Group();
  if (tangentDir.lengthSq() < 1e-8) return group;

  const tan = tangentDir.clone().normalize();
  const out = outwardNormal.lengthSq() > 1e-6 ? outwardNormal.clone().normalize() : new THREE.Vector3(0, 0, 1);

  const center = wirePoint.clone().addScaledVector(out, offsetDist);
  const headLen = Math.min(length * 0.44, shaftRadius * 5.6);
  const shaftLen = Math.max(0.05, length - headLen);

  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.36,
    roughness: 0.28,
    metalness: 0.12,
  });

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftRadius, shaftRadius, shaftLen, 12), mat);
  shaft.position.y = -length * 0.5 + shaftLen * 0.5;
  const head = new THREE.Mesh(new THREE.ConeGeometry(shaftRadius * 2.45, headLen, 14), mat);
  head.position.y = -length * 0.5 + shaftLen + headLen * 0.5;

  const holder = new THREE.Group();
  holder.add(shaft, head);
  holder.position.copy(center);
  holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan);
  group.add(holder);

  if (registerKeepOut) {
    const keep = createKeepOutAnchor(18, 1.0);
    keep.position.copy(center);
    group.add(keep);
  }

  return group;
}

/**
 * Creates a smooth closed magnetic field line tube + crisp directional arrows.
 */
export function createClosedFieldLoop3D(
  points: Vec3[],
  exteriorArrowIdx: number,
  interiorArrowIdx: number,
  options: {
    colorHex?: number;
    tubeRadius?: number;
    opacity?: number;
    showInteriorArrow?: boolean;
  } = {}
): THREE.Group {
  const {
    colorHex = PHYSICS_COLORS.fieldHex,
    tubeRadius = 0.017,
    opacity = 0.72,
    showInteriorArrow = true,
  } = options;

  const group = new THREE.Group();
  if (points.length < 4) return group;

  const vecs = points.map(toThreeVec);
  const curve = new THREE.CatmullRomCurve3(vecs, true, 'catmullrom', 0.3);
  const tubeGeo = new THREE.TubeGeometry(curve, Math.max(48, points.length * 2), tubeRadius, 8, true);
  const tubeMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    roughness: 0.4,
    emissive: colorHex,
    emissiveIntensity: 0.24,
  });
  group.add(new THREE.Mesh(tubeGeo, tubeMat));

  const addConeAt = (idx: number, coneScale = 1) => {
    const safeIdx = ((idx % points.length) + points.length) % points.length;
    const nextIdx = (safeIdx + 1) % points.length;
    const pos = vecs[safeIdx];
    const tan = vecs[nextIdx].clone().sub(pos).normalize();
    if (tan.lengthSq() < 1e-6) return;

    const coneGeo = new THREE.ConeGeometry(0.068 * coneScale, 0.2 * coneScale, 14);
    const coneMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.34,
      roughness: 0.3,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.copy(pos);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan);
    group.add(cone);
  };

  addConeAt(exteriorArrowIdx, 1.0);
  if (showInteriorArrow) {
    addConeAt(interiorArrowIdx, 0.88);
  }

  return group;
}

/**
 * Creates a realistic 3D Bar Magnet centered at origin, length = 2*halfLength along X.
 */
export function createBarMagnet3D(
  halfLength: number,
  halfWidth: number,
  polarity: 1 | -1 = 1,
  showPoleLabels = true
): THREE.Group {
  const group = new THREE.Group();
  const h = halfWidth * 2;
  const d = halfWidth * 2;

  const nGeo = new THREE.BoxGeometry(halfLength, h, d);
  const nMat = new THREE.MeshStandardMaterial({
    color: PHYSICS_COLORS.poleNHex,
    roughness: 0.35,
    metalness: 0.2,
  });
  const nMesh = new THREE.Mesh(nGeo, nMat);
  nMesh.position.x = (halfLength / 2) * polarity;

  const sGeo = new THREE.BoxGeometry(halfLength, h, d);
  const sMat = new THREE.MeshStandardMaterial({
    color: PHYSICS_COLORS.poleSHex,
    roughness: 0.35,
    metalness: 0.2,
  });
  const sMesh = new THREE.Mesh(sGeo, sMat);
  sMesh.position.x = (-halfLength / 2) * polarity;

  group.add(nMesh, sMesh);

  if (showPoleLabels) {
    const nLabel = makeTextSprite('N', {
      color: '#FFFFFF',
      bgColor: '#DC2626',
      borderColor: '#FCA5A5',
      category: 'essential',
      minOffsetPx: 12,
    });
    nLabel.position.set(halfLength * 0.56 * polarity, halfWidth + 0.18, 0);

    const sLabel = makeTextSprite('S', {
      color: '#FFFFFF',
      bgColor: '#2563EB',
      borderColor: '#93C5FD',
      category: 'essential',
      minOffsetPx: 12,
    });
    sLabel.position.set(-halfLength * 0.56 * polarity, halfWidth + 0.18, 0);

    group.add(nLabel, sLabel);
  }

  return group;
}

/**
 * Creates a 3D magnetic compass with keep-out obstacle so labels never obscure the needle.
 */
export function createCompass3D(radius = 0.42): {
  root: THREE.Group;
  needleGroup: THREE.Group;
} {
  const root = new THREE.Group();

  const bezelGeo = new THREE.TorusGeometry(radius, radius * 0.11, 12, 32);
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.65,
    roughness: 0.25,
  });
  const bezel = new THREE.Mesh(bezelGeo, bezelMat);
  bezel.rotation.x = Math.PI / 2;
  root.add(bezel);

  const dialGeo = new THREE.CylinderGeometry(radius * 0.95, radius * 0.95, radius * 0.14, 32);
  const dialMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.7,
    metalness: 0.1,
  });
  const dial = new THREE.Mesh(dialGeo, dialMat);
  dial.position.y = -radius * 0.08;
  root.add(dial);

  const needleGroup = new THREE.Group();
  needleGroup.position.y = radius * 0.06;

  const tipLen = radius * 0.78;
  const tipGeo = new THREE.ConeGeometry(radius * 0.16, tipLen, 4);
  tipGeo.rotateZ(-Math.PI / 2);
  const nMat = new THREE.MeshStandardMaterial({
    color: PHYSICS_COLORS.poleNHex,
    emissive: PHYSICS_COLORS.poleNHex,
    emissiveIntensity: 0.28,
    roughness: 0.3,
  });
  const nNeedle = new THREE.Mesh(tipGeo, nMat);
  nNeedle.position.x = tipLen / 2;

  const tailGeo = new THREE.ConeGeometry(radius * 0.16, tipLen, 4);
  tailGeo.rotateZ(Math.PI / 2);
  const sMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.4,
  });
  const sNeedle = new THREE.Mesh(tailGeo, sMat);
  sNeedle.position.x = -tipLen / 2;

  const pinGeo = new THREE.CylinderGeometry(radius * 0.08, radius * 0.08, radius * 0.22, 12);
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.7, roughness: 0.2 });
  const pin = new THREE.Mesh(pinGeo, pinMat);

  needleGroup.add(nNeedle, sNeedle, pin);
  root.add(needleGroup);

  // Keep-out obstacle protecting compass dial & needle from floating labels
  root.add(createKeepOutAnchor(34, 1.5));

  return { root, needleGroup };
}

/**
 * Creates a clean 3D cylindrical battery lying along the X axis.
 */
export function createBattery3D(polarity: 1 | -1, halfLen = 0.55): THREE.Group {
  const group = new THREE.Group();
  const radius = 0.24;

  const bodyGeo = new THREE.CylinderGeometry(radius, radius, halfLen * 1.45, 24);
  bodyGeo.rotateZ(Math.PI / 2);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.3,
  });
  group.add(new THREE.Mesh(bodyGeo, bodyMat));

  const bandLen = halfLen * 0.45;
  const bandGeo = new THREE.CylinderGeometry(radius * 1.01, radius * 1.01, bandLen, 24);
  bandGeo.rotateZ(Math.PI / 2);
  const bandMat = new THREE.MeshStandardMaterial({
    color: PHYSICS_COLORS.currentHex,
    roughness: 0.3,
    metalness: 0.55,
  });
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.position.x = -polarity * (halfLen * 0.52);
  group.add(band);

  const nubGeo = new THREE.CylinderGeometry(radius * 0.42, radius * 0.42, 0.14, 16);
  nubGeo.rotateZ(Math.PI / 2);
  const nubMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.75, roughness: 0.2 });
  const nub = new THREE.Mesh(nubGeo, nubMat);
  nub.position.x = -polarity * (halfLen * 0.85);
  group.add(nub);

  const plusSprite = makeTextSprite('+', {
    color: '#FBBF24',
    borderColor: '#F59E0B',
    category: 'essential',
    minOffsetPx: 14,
  });
  plusSprite.position.set(-polarity * (halfLen * 0.72), 0.34, 0);

  const minusSprite = makeTextSprite('−', {
    color: '#CBD5E1',
    borderColor: '#64748B',
    category: 'essential',
    minOffsetPx: 14,
  });
  minusSprite.position.set(polarity * (halfLen * 0.72), 0.34, 0);

  group.add(plusSprite, minusSprite);
  return group;
}
