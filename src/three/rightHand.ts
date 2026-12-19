import * as THREE from 'three';
import { PHYSICS_COLORS } from '../physics/constants';
import { Vec3 } from '../physics/vec3';
import { makeTextSprite, toThreeVec } from './primitives';

/**
 * Procedural Anatomical 3D RIGHT HAND Models (NEVER mirrored left hands!)
 *
 * 1. Right-Hand Grip (`createRightHandGrip3D`):
 *    - Built in strict right-handed local space:
 *      * Thumb extends along +Y (pointing toward +Y = I for straight wire, or N pole for solenoid).
 *      * Four fingers curl around the Y axis in the CCW direction when viewed from +Y looking down:
 *        angle phi increases along x = R*cos(phi), z = -R*sin(phi).
 *        (Verify: at +X (phi=0), tangent is -Z; (+Y) × (+X) = -Z => exact right-hand rule!)
 *    - Oriented with a pure rotation quaternion (`setFromUnitVectors`), determinant = +1.
 *
 * 2. Right-Hand Open Palm (`createRightHandOpenPalm3D`):
 *    - Built in strict right-handed local space (x × y = +z):
 *      * +X = Thumb direction (I 電流)
 *      * +Y = Four fingers direction (B 磁場): index on +X side next to thumb, pinky on -X side
 *      * +Z = Palm push direction (F 受力): palm pads face +Z, knuckles & fingernails face -Z
 *    - Oriented with `Matrix4.makeBasis(uI, uB, uF)` where det = +1.
 */

function createSkinMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xe6b89c,
    roughness: 0.55,
    metalness: 0.05,
  });
}

function createNailMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xf7dfd0,
    roughness: 0.35,
    metalness: 0.05,
  });
}

function createPalmAccentMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xdca586,
    roughness: 0.65,
    metalness: 0.02,
  });
}

/**
 * Creates a true 3D Right-Hand Grip model around the Y axis.
 * Thumb points strictly along +Y; four fingers curl CCW around +Y (when viewed from +Y).
 */
export function createRightHandGrip3D(
  mode: 'wire' | 'solenoid' = 'wire',
  gripRadius = 0.58
): THREE.Group {
  const root = new THREE.Group();
  const skinMat = createSkinMaterial();
  const nailMat = createNailMaterial();
  const cuffMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.5,
  });

  // 1. Curled four fingers wrapping CCW around Y axis: x = R*cos(phi), z = -R*sin(phi)
  // Palm sits around phi = -0.55 rad (front-right), fingers wrap through phi = 0 (+X),
  // phi = pi/2 (-Z back), phi = pi (-X left), ending near phi = 1.45*pi (front-left).
  const fingerYs = [0.32, 0.11, -0.1, -0.3];
  const fingerRadii = [0.095, 0.1, 0.092, 0.078];
  const fingerStartPhi = -0.35;
  const fingerEndPhi = Math.PI * 1.42;

  for (let f = 0; f < 4; f++) {
    const y = fingerYs[f];
    const rTube = fingerRadii[f];
    const ringR = gripRadius + rTube * 0.4;
    const pts: THREE.Vector3[] = [];
    const segs = 16;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const phi = fingerStartPhi + t * (fingerEndPhi - fingerStartPhi);
      pts.push(new THREE.Vector3(ringR * Math.cos(phi), y, -ringR * Math.sin(phi)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 20, rTube, 10, false);
    root.add(new THREE.Mesh(tubeGeo, skinMat));

    // Rounded fingertip + fingernail on outer side so hand orientation is unmistakable
    const tipPos = pts[pts.length - 1];
    const tipSphere = new THREE.Mesh(new THREE.SphereGeometry(rTube * 0.96, 10, 10), skinMat);
    tipSphere.position.copy(tipPos);
    root.add(tipSphere);

    const outDir = new THREE.Vector3(tipPos.x, 0, tipPos.z).normalize();
    const nail = new THREE.Mesh(new THREE.BoxGeometry(rTube * 0.9, rTube * 0.9, rTube * 0.35), nailMat);
    nail.position.copy(tipPos).addScaledVector(outDir, rTube * 0.78);
    nail.lookAt(tipPos.clone().addScaledVector(outDir, 2));
    root.add(nail);
  }

  // 2. Palm body on the knuckle-base side (phi ≈ -0.45 rad)
  const palmAngle = -0.45;
  const palmCenter = new THREE.Vector3(
    (gripRadius + 0.18) * Math.cos(palmAngle),
    0.0,
    -(gripRadius + 0.18) * Math.sin(palmAngle)
  );
  const palmGeo = new THREE.BoxGeometry(0.32, 0.88, 0.52);
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.position.copy(palmCenter);
  palm.rotation.y = palmAngle;
  root.add(palm);

  // Wrist & cuff extending gently from palm bottom-outer side
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.5, 14), cuffMat);
  wrist.position.set(
    (gripRadius + 0.52) * Math.cos(palmAngle - 0.15),
    -0.36,
    -(gripRadius + 0.52) * Math.sin(palmAngle - 0.15)
  );
  wrist.rotation.z = -0.65;
  wrist.rotation.y = palmAngle;
  root.add(wrist);

  // 3. Thumb extending strictly UPWARD along +Y from the upper-front edge of the palm
  const thumbBase = new THREE.Vector3(
    (gripRadius + 0.12) * Math.cos(palmAngle - 0.35),
    0.26,
    -(gripRadius + 0.12) * Math.sin(palmAngle - 0.35)
  );
  const thumbMid = new THREE.Vector3(
    (gripRadius + 0.14) * Math.cos(palmAngle - 0.55),
    0.66,
    -(gripRadius + 0.14) * Math.sin(palmAngle - 0.55)
  );
  const thumbTip = new THREE.Vector3(
    (gripRadius + 0.1) * Math.cos(palmAngle - 0.65),
    1.08,
    -(gripRadius + 0.1) * Math.sin(palmAngle - 0.65)
  );
  const thumbCurve = new THREE.CatmullRomCurve3([thumbBase, thumbMid, thumbTip]);
  const thumbGeo = new THREE.TubeGeometry(thumbCurve, 16, 0.115, 12, false);
  root.add(new THREE.Mesh(thumbGeo, skinMat));

  const thumbCap = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 12), skinMat);
  thumbCap.position.copy(thumbTip);
  root.add(thumbCap);

  // Color-coded indicator ring around thumb and curled fingers + crisp badge
  const thumbColor = mode === 'wire' ? PHYSICS_COLORS.currentHex : PHYSICS_COLORS.poleNHex;
  const fingerColor = mode === 'wire' ? PHYSICS_COLORS.fieldHex : PHYSICS_COLORS.currentHex;

  const thumbRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.145, 0.028, 10, 20),
    new THREE.MeshStandardMaterial({ color: thumbColor, emissive: thumbColor, emissiveIntensity: 0.4 })
  );
  thumbRing.position.copy(thumbMid);
  thumbRing.rotation.x = Math.PI / 2;
  root.add(thumbRing);

  const thumbLabel = makeTextSprite(mode === 'wire' ? '拇指：I' : '拇指：N極', {
    color: mode === 'wire' ? '#FBBF24' : '#FCA5A5',
    borderColor: mode === 'wire' ? '#F59E0B' : '#EF4444',
    scale: 0.44,
  });
  thumbLabel.position.copy(thumbTip).add(new THREE.Vector3(0, 0.34, 0));
  root.add(thumbLabel);

  // Curved directional arrow around fingers showing finger curl direction (CCW from +Y)
  const curlPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const phi = 0.2 + (i / 18) * (Math.PI * 1.15);
    curlPts.push(new THREE.Vector3((gripRadius + 0.34) * Math.cos(phi), 0.08, -(gripRadius + 0.34) * Math.sin(phi)));
  }
  const curlCurve = new THREE.CatmullRomCurve3(curlPts);
  const curlTube = new THREE.Mesh(
    new THREE.TubeGeometry(curlCurve, 20, 0.025, 8, false),
    new THREE.MeshStandardMaterial({ color: fingerColor, emissive: fingerColor, emissiveIntensity: 0.4 })
  );
  root.add(curlTube);

  const lastCurl = curlPts[curlPts.length - 1];
  const prevCurl = curlPts[curlPts.length - 2];
  const curlTan = lastCurl.clone().sub(prevCurl).normalize();
  const curlCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.08, 0.2, 12),
    new THREE.MeshStandardMaterial({ color: fingerColor, emissive: fingerColor, emissiveIntensity: 0.4 })
  );
  curlCone.position.copy(lastCurl);
  curlCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curlTan);
  root.add(curlCone);

  const fingerLabel = makeTextSprite(mode === 'wire' ? '四指：B' : '四指：I', {
    color: mode === 'wire' ? '#38BDF8' : '#FBBF24',
    borderColor: mode === 'wire' ? '#38BDF8' : '#F59E0B',
    scale: 0.44,
  });
  fingerLabel.position.copy(lastCurl).add(new THREE.Vector3(-0.25, -0.25, 0.25));
  root.add(fingerLabel);

  return root;
}

/** Orients Right-Hand Grip so local +Y (thumb) aligns strictly with `thumbDir` (det = +1). */
export function orientRightHandGrip(hand: THREE.Group, thumbDir: Vec3): void {
  const dir = toThreeVec(thumbDir).normalize();
  if (dir.lengthSq() < 1e-6) return;
  const up = new THREE.Vector3(0, 1, 0);
  if (dir.dot(up) < -0.999) {
    // 180° pure rotation around X axis (still det = +1!)
    hand.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
  } else {
    hand.quaternion.setFromUnitVectors(up, dir);
  }
}

/**
 * Creates a true anatomical 3D Right-Hand OPEN PALM model in strict right-handed local space:
 *   +X = Thumb (電流 I)
 *   +Y = Four straight fingers (磁場 B), Index on +X side, Pinky on -X side
 *   +Z = Palm face / push direction (受力 F)
 *   -Z = Back of hand / fingernails
 */
export function createRightHandOpenPalm3D(): THREE.Group {
  const root = new THREE.Group();
  const skinMat = createSkinMaterial();
  const palmPadMat = createPalmAccentMaterial();
  const nailMat = createNailMaterial();
  const cuffMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });

  // Palm slab centered near origin
  const palmGeo = new THREE.BoxGeometry(0.86, 0.9, 0.22);
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.position.set(0, 0, 0);
  root.add(palm);

  // Palm face pad (+Z side) with subtle green push indicator disc so palm vs back is immediately obvious
  const palmDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.03, 24),
    new THREE.MeshStandardMaterial({
      color: PHYSICS_COLORS.forceHex,
      emissive: PHYSICS_COLORS.forceHex,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    })
  );
  palmDisc.rotation.x = Math.PI / 2;
  palmDisc.position.set(0.02, 0.02, 0.12);
  root.add(palmDisc);

  // Subtle palm crease lines on +Z face
  const padMesh = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.68, 0.02), palmPadMat);
  padMesh.position.set(0, -0.02, 0.11);
  root.add(padMesh);

  // Wrist & forearm stub extending toward -Y
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.31, 0.58, 16), cuffMat);
  wrist.position.set(-0.04, -0.72, 0);
  root.add(wrist);

  // Four straight fingers extending along +Y:
  // Index (+X side, next to thumb) -> Middle -> Ring -> Pinky (-X side)
  const fingerConfigs = [
    { x: 0.31, len: 0.86, r: 0.095 },  // Index (食指, +X side)
    { x: 0.10, len: 0.96, r: 0.098 },  // Middle (中指)
    { x: -0.11, len: 0.88, r: 0.092 }, // Ring (無名指)
    { x: -0.32, len: 0.70, r: 0.08 },  // Pinky (小指, -X side)
  ];

  for (const fc of fingerConfigs) {
    const fGeo = new THREE.CapsuleGeometry(fc.r, fc.len - fc.r * 2, 6, 12);
    const finger = new THREE.Mesh(fGeo, skinMat);
    finger.position.set(fc.x, 0.42 + fc.len / 2, 0);
    root.add(finger);

    // Fingernail on BACK of hand (-Z side!)
    const nail = new THREE.Mesh(
      new THREE.BoxGeometry(fc.r * 1.15, fc.r * 1.45, 0.03),
      nailMat
    );
    nail.position.set(fc.x, 0.42 + fc.len - fc.r * 0.9, -fc.r * 0.95);
    root.add(nail);
  }

  // Thumb extending strictly along +X from the +X side of the palm (90° from fingers)
  const thumbGeo = new THREE.CapsuleGeometry(0.11, 0.62, 6, 12);
  thumbGeo.rotateZ(Math.PI / 2);
  const thumb = new THREE.Mesh(thumbGeo, skinMat);
  thumb.position.set(0.42 + 0.36, -0.05, 0.03);
  root.add(thumb);

  // Thumbnail on back (-Z) of thumb
  const thumbNail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.03), nailMat);
  thumbNail.position.set(0.42 + 0.64, -0.05, -0.09);
  root.add(thumbNail);

  // Color-coded badges attached to Thumb (+X = I), Fingers (+Y = B), Palm (+Z = F)
  const thumbTag = makeTextSprite('拇指：I', {
    color: '#FBBF24',
    borderColor: '#F59E0B',
    scale: 0.38,
  });
  thumbTag.position.set(1.22, -0.05, 0.05);
  root.add(thumbTag);

  const fingersTag = makeTextSprite('四指：B', {
    color: '#38BDF8',
    borderColor: '#38BDF8',
    scale: 0.38,
  });
  fingersTag.position.set(0.05, 1.65, 0);
  root.add(fingersTag);

  // Palm push mini-arrow pointing strictly along +Z
  const pushShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.45, 12),
    new THREE.MeshStandardMaterial({
      color: PHYSICS_COLORS.forceHex,
      emissive: PHYSICS_COLORS.forceHex,
      emissiveIntensity: 0.4,
    })
  );
  pushShaft.rotation.x = Math.PI / 2;
  pushShaft.position.set(0.02, 0.02, 0.36);
  const pushCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.24, 14),
    new THREE.MeshStandardMaterial({
      color: PHYSICS_COLORS.forceHex,
      emissive: PHYSICS_COLORS.forceHex,
      emissiveIntensity: 0.45,
    })
  );
  pushCone.rotation.x = Math.PI / 2;
  pushCone.position.set(0.02, 0.02, 0.68);
  root.add(pushShaft, pushCone);

  const palmTag = makeTextSprite('掌心：F', {
    color: '#4ADE80',
    borderColor: '#22C55E',
    scale: 0.38,
  });
  palmTag.position.set(0.02, 0.02, 1.02);
  root.add(palmTag);

  return root;
}

/**
 * Orients the 3D Right-Hand Open Palm strictly to an orthonormal right-handed basis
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
