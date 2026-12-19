import * as THREE from 'three';
import { PHYSICS_COLORS } from '../physics/constants';
import { Vec3 } from '../physics/vec3';

export function toThreeVec(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z);
}

/**
 * Creates a crisp high-DPI text badge sprite that stays readable from any camera angle.
 */
export function makeTextSprite(
  text: string,
  options: {
    color?: string;
    bgColor?: string;
    borderColor?: string;
    fontSize?: number;
    scale?: number;
  } = {}
): THREE.Sprite {
  const {
    color = '#FFFFFF',
    bgColor = 'rgba(15, 23, 42, 0.86)',
    borderColor = 'rgba(255, 255, 255, 0.25)',
    fontSize = 42,
    scale = 0.65,
  } = options;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `700 ${fontSize}px "Noto Sans TC", "Segoe UI", system-ui, sans-serif`;
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const padX = 22;
  const padY = 14;
  const w = Math.max(64, Math.ceil(metrics.width + padX * 2));
  const h = Math.ceil(fontSize + padY * 2);

  canvas.width = w;
  canvas.height = h;

  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const r = Math.min(18, h / 2);
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(w, 0, w, h, r);
  ctx.arcTo(w, h, 0, h, r);
  ctx.arcTo(0, h, 0, 0, r);
  ctx.arcTo(0, 0, w, 0, r);
  ctx.closePath();

  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = borderColor;
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, h / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set((w / h) * scale, scale, 1);
  sprite.renderOrder = 20;
  return sprite;
}

/**
 * Creates a clean 3D vector arrow from `origin` along `dir` of length `len`.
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
  } = {}
): THREE.Group {
  const group = new THREE.Group();
  if (len < 0.01 || dir.lengthSq() < 1e-8) return group;

  const unit = dir.clone().normalize();
  const shaftRadius = options.shaftRadius ?? 0.045;
  const headLength = Math.min(len * 0.45, options.headLength ?? 0.28);
  const headRadius = options.headRadius ?? shaftRadius * 2.45;
  const shaftLen = Math.max(0.01, len - headLength);

  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.35,
    metalness: 0.15,
    emissive: colorHex,
    emissiveIntensity: 0.22,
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

  if (options.label) {
    const tipPos = origin.clone().addScaledVector(unit, len + 0.34);
    const hexCss = options.labelColor ?? `#${colorHex.toString(16).padStart(6, '0')}`;
    const sprite = makeTextSprite(options.label, {
      color: hexCss,
      borderColor: hexCss,
      scale: options.labelScale ?? 0.56,
    });
    sprite.position.copy(tipPos);
    group.add(sprite);
  }

  return group;
}

/**
 * Creates a smooth closed magnetic field line tube + directional arrow cones.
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
    emissiveIntensity: 0.25,
  });
  group.add(new THREE.Mesh(tubeGeo, tubeMat));

  const addConeAt = (idx: number, coneScale = 1) => {
    const safeIdx = ((idx % points.length) + points.length) % points.length;
    const nextIdx = (safeIdx + 1) % points.length;
    const pos = vecs[safeIdx];
    const tan = vecs[nextIdx].clone().sub(pos).normalize();
    if (tan.lengthSq() < 1e-6) return;

    const coneGeo = new THREE.ConeGeometry(0.068 * coneScale, 0.19 * coneScale, 12);
    const coneMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.35,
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
 * polarity = +1 => N (+X, red), S (-X, blue); polarity = -1 => N (-X, red), S (+X, blue).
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
      bgColor: 'rgba(239, 68, 68, 0.92)',
      borderColor: '#FCA5A5',
      scale: 0.56,
    });
    nLabel.position.set(halfLength * 0.62 * polarity, halfWidth + 0.38, 0);

    const sLabel = makeTextSprite('S', {
      color: '#FFFFFF',
      bgColor: 'rgba(59, 130, 246, 0.92)',
      borderColor: '#93C5FD',
      scale: 0.56,
    });
    sLabel.position.set(-halfLength * 0.62 * polarity, halfWidth + 0.38, 0);

    group.add(nLabel, sLabel);
  }

  return group;
}

/**
 * Creates a 3D magnetic compass.
 * Local needle points along +X by default (`needleGroup` rotates so its +X points along local B).
 */
export function createCompass3D(radius = 0.42): {
  root: THREE.Group;
  needleGroup: THREE.Group;
} {
  const root = new THREE.Group();

  // Outer ring bezel
  const bezelGeo = new THREE.TorusGeometry(radius, radius * 0.11, 12, 32);
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.65,
    roughness: 0.25,
  });
  const bezel = new THREE.Mesh(bezelGeo, bezelMat);
  bezel.rotation.x = Math.PI / 2;
  root.add(bezel);

  // Dial base
  const dialGeo = new THREE.CylinderGeometry(radius * 0.95, radius * 0.95, radius * 0.14, 32);
  const dialMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.7,
    metalness: 0.1,
  });
  const dial = new THREE.Mesh(dialGeo, dialMat);
  dial.position.y = -radius * 0.08;
  root.add(dial);

  // Needle group: Red N-tip points along +X, White/Blue S-tail points along -X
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

  return { root, needleGroup };
}

/**
 * Creates a clean 3D cylindrical battery lying along the X axis.
 * polarity = +1 => '+' cap on LEFT (-X), '-' on RIGHT (+X)
 * polarity = -1 => '+' cap on RIGHT (+X), '-' on LEFT (-X)
 */
export function createBattery3D(polarity: 1 | -1, halfLen = 0.55): THREE.Group {
  const group = new THREE.Group();
  const radius = 0.24;

  // Main dark body
  const bodyGeo = new THREE.CylinderGeometry(radius, radius, halfLen * 1.45, 24);
  bodyGeo.rotateZ(Math.PI / 2);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.3,
  });
  group.add(new THREE.Mesh(bodyGeo, bodyMat));

  // Gold band on '+' side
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

  // Positive terminal nub
  const nubGeo = new THREE.CylinderGeometry(radius * 0.42, radius * 0.42, 0.14, 16);
  nubGeo.rotateZ(Math.PI / 2);
  const nubMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.75, roughness: 0.2 });
  const nub = new THREE.Mesh(nubGeo, nubMat);
  nub.position.x = -polarity * (halfLen * 0.85);
  group.add(nub);

  // Labels '+' and '-'
  const plusSprite = makeTextSprite('+', {
    color: '#FBBF24',
    borderColor: '#F59E0B',
    scale: 0.42,
  });
  plusSprite.position.set(-polarity * (halfLen * 0.65), 0.46, 0);

  const minusSprite = makeTextSprite('−', {
    color: '#CBD5E1',
    borderColor: '#64748B',
    scale: 0.42,
  });
  minusSprite.position.set(polarity * (halfLen * 0.65), 0.46, 0);

  group.add(plusSprite, minusSprite);
  return group;
}
