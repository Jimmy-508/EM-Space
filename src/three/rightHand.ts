import * as THREE from 'three';
import { PHYSICS_COLORS } from '../physics/constants';
import { Vec3 } from '../physics/vec3';
import { makeTextSprite, toThreeVec } from './primitives';

/**
 * Refined Sculpted Anatomical 3D RIGHT HAND Models (NEVER mirrored left hands!)
 *
 * Uses smooth beveled palm geometry, tapered multi-phalanx fingers with subtle joints,
 * sculpted thenar thumb base, and clean ceramic-mannequin shading.
 *
 * 1. Right-Hand Grip (`createRightHandGrip3D`):
 *    - Local +Y = Thumb direction (I for straight wire, N pole for solenoid).
 *    - Four fingers curl CCW around +Y when viewed from +Y looking down (x = R cos φ, z = -R sin φ).
 *
 * 2. Right-Hand Open Palm (`createRightHandOpenPalm3D`):
 *    - Strictly right-handed local frame (x × y = +z):
 *      * +X = Thumb (I 電流)
 *      * +Y = Four fingers (B 磁場): index on +X side next to thumb, pinky on -X side
 *      * +Z = Palm face / push direction (F 受力)
 *      * -Z = Back of hand / fingernails
 */

function createSkinMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xf0cdb8,
    roughness: 0.44,
    metalness: 0.04,
  });
}

function createJointAccentMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xe3b89e,
    roughness: 0.52,
    metalness: 0.03,
  });
}

function createNailMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xfbeae0,
    roughness: 0.28,
    metalness: 0.05,
  });
}

function createCuffMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.42,
    metalness: 0.25,
  });
}

/** Creates a smooth rounded-rectangle ExtrudeGeometry centered at origin */
function createRoundedPalmGeometry(w: number, h: number, depth: number, radius: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(radius, hw, hh);
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.05,
    bevelSegments: 4,
    curveSegments: 10,
  });
  geo.center();
  return geo;
}

/**
 * Creates a refined 3D Right-Hand Grip model around the Y axis.
 * Thumb points strictly along +Y; four tapered fingers curl CCW around +Y.
 */
export function createRightHandGrip3D(
  mode: 'wire' | 'solenoid' = 'wire',
  gripRadius = 0.58
): THREE.Group {
  const root = new THREE.Group();
  const skinMat = createSkinMaterial();
  const jointMat = createJointAccentMaterial();
  const nailMat = createNailMaterial();
  const cuffMat = createCuffMaterial();

  // 1. Four sculpted tapered curled fingers wrapping CCW around Y axis
  const fingerSpecs = [
    { y: 0.3, r: 0.086, endPhi: Math.PI * 1.44 },  // Index
    { y: 0.1, r: 0.092, endPhi: Math.PI * 1.50 },  // Middle
    { y: -0.1, r: 0.084, endPhi: Math.PI * 1.42 }, // Ring
    { y: -0.28, r: 0.072, endPhi: Math.PI * 1.32 }, // Pinky
  ];
  const fingerStartPhi = -0.34;

  for (const fs of fingerSpecs) {
    const ringR = gripRadius + fs.r * 0.48;
    const segCount = 3; // Proximal, middle, distal phalanges with smooth joint spheres
    const dPhi = (fs.endPhi - fingerStartPhi) / segCount;

    for (let s = 0; s < segCount; s++) {
      const phi0 = fingerStartPhi + s * dPhi;
      const phi1 = phi0 + dPhi;
      const midPhi = (phi0 + phi1) / 2;
      const taper = 1 - s * 0.1;

      const pts = [
        new THREE.Vector3(ringR * Math.cos(phi0), fs.y, -ringR * Math.sin(phi0)),
        new THREE.Vector3((ringR + 0.015) * Math.cos(midPhi), fs.y, -(ringR + 0.015) * Math.sin(midPhi)),
        new THREE.Vector3(ringR * Math.cos(phi1), fs.y, -ringR * Math.sin(phi1)),
      ];
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 12, fs.r * taper, 12, false),
        skinMat
      );
      root.add(tube);

      // Subtle knuckle/joint sphere
      const joint = new THREE.Mesh(
        new THREE.SphereGeometry(fs.r * taper * 1.03, 12, 12),
        s === 0 ? jointMat : skinMat
      );
      joint.position.copy(pts[0]);
      root.add(joint);

      if (s === segCount - 1) {
        const tipPos = pts[2];
        const tipSphere = new THREE.Mesh(
          new THREE.SphereGeometry(fs.r * taper * 0.96, 12, 12),
          skinMat
        );
        tipSphere.position.copy(tipPos);
        root.add(tipSphere);

        const outDir = new THREE.Vector3(tipPos.x, 0, tipPos.z).normalize();
        const nail = new THREE.Mesh(
          new THREE.SphereGeometry(fs.r * 0.65, 10, 8),
          nailMat
        );
        nail.scale.set(1.0, 1.0, 0.35);
        nail.position.copy(tipPos).addScaledVector(outDir, fs.r * 0.62);
        nail.lookAt(tipPos.clone().addScaledVector(outDir, 2));
        root.add(nail);
      }
    }
  }

  // 2. Sculpted rounded palm + smooth wrist cuff on palm side (phi ≈ -0.46 rad)
  const palmAngle = -0.46;
  const palmGeo = createRoundedPalmGeometry(0.24, 0.78, 0.44, 0.1);
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.position.set(
    (gripRadius + 0.16) * Math.cos(palmAngle),
    0.0,
    -(gripRadius + 0.16) * Math.sin(palmAngle)
  );
  palm.rotation.y = palmAngle;
  root.add(palm);

  // Smooth wrist transition + sleek dark sleeve cuff
  const wrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.24, 8, 16), skinMat);
  wrist.position.set(
    (gripRadius + 0.36) * Math.cos(palmAngle - 0.12),
    -0.26,
    -(gripRadius + 0.36) * Math.sin(palmAngle - 0.12)
  );
  wrist.rotation.z = -0.62;
  wrist.rotation.y = palmAngle;
  root.add(wrist);

  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.24, 0.32, 18), cuffMat);
  cuff.position.set(
    (gripRadius + 0.52) * Math.cos(palmAngle - 0.14),
    -0.42,
    -(gripRadius + 0.52) * Math.sin(palmAngle - 0.14)
  );
  cuff.rotation.z = -0.62;
  cuff.rotation.y = palmAngle;
  root.add(cuff);

  // 3. Sculpted Thumb with thenar muscle pad extending cleanly along +Y
  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 14), skinMat);
  thenar.scale.set(0.95, 1.35, 0.9);
  thenar.position.set(
    (gripRadius + 0.14) * Math.cos(palmAngle - 0.32),
    0.18,
    -(gripRadius + 0.14) * Math.sin(palmAngle - 0.32)
  );
  root.add(thenar);

  const thumbBase = new THREE.Vector3(
    (gripRadius + 0.12) * Math.cos(palmAngle - 0.36),
    0.26,
    -(gripRadius + 0.12) * Math.sin(palmAngle - 0.36)
  );
  const thumbMid = new THREE.Vector3(
    (gripRadius + 0.13) * Math.cos(palmAngle - 0.52),
    0.66,
    -(gripRadius + 0.13) * Math.sin(palmAngle - 0.52)
  );
  const thumbTip = new THREE.Vector3(
    (gripRadius + 0.1) * Math.cos(palmAngle - 0.6),
    1.04,
    -(gripRadius + 0.1) * Math.sin(palmAngle - 0.6)
  );
  const thumbCurve = new THREE.CatmullRomCurve3([thumbBase, thumbMid, thumbTip]);
  root.add(new THREE.Mesh(new THREE.TubeGeometry(thumbCurve, 18, 0.105, 14, false), skinMat));

  const thumbCap = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 14), skinMat);
  thumbCap.position.copy(thumbTip);
  root.add(thumbCap);

  // Color-coded scientific indicator ring & curved curl arrow
  const thumbColor = mode === 'wire' ? PHYSICS_COLORS.currentHex : PHYSICS_COLORS.poleNHex;
  const fingerColor = mode === 'wire' ? PHYSICS_COLORS.fieldHex : PHYSICS_COLORS.currentHex;

  const thumbRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.132, 0.024, 10, 24),
    new THREE.MeshStandardMaterial({ color: thumbColor, emissive: thumbColor, emissiveIntensity: 0.45 })
  );
  thumbRing.position.copy(thumbMid);
  thumbRing.rotation.x = Math.PI / 2;
  root.add(thumbRing);

  const thumbLabel = makeTextSprite(mode === 'wire' ? '拇指：I' : '拇指：N極', {
    color: mode === 'wire' ? '#FBBF24' : '#FCA5A5',
    borderColor: mode === 'wire' ? '#F59E0B' : '#EF4444',
    scale: 0.42,
  });
  thumbLabel.position.copy(thumbTip).add(new THREE.Vector3(0, 0.34, 0));
  root.add(thumbLabel);

  const curlPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const phi = 0.2 + (i / 20) * (Math.PI * 1.15);
    curlPts.push(new THREE.Vector3((gripRadius + 0.32) * Math.cos(phi), 0.06, -(gripRadius + 0.32) * Math.sin(phi)));
  }
  const curlCurve = new THREE.CatmullRomCurve3(curlPts);
  root.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(curlCurve, 24, 0.024, 8, false),
      new THREE.MeshStandardMaterial({ color: fingerColor, emissive: fingerColor, emissiveIntensity: 0.4 })
    )
  );

  const lastCurl = curlPts[curlPts.length - 1];
  const prevCurl = curlPts[curlPts.length - 2];
  const curlTan = lastCurl.clone().sub(prevCurl).normalize();
  const curlCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.075, 0.19, 14),
    new THREE.MeshStandardMaterial({ color: fingerColor, emissive: fingerColor, emissiveIntensity: 0.4 })
  );
  curlCone.position.copy(lastCurl);
  curlCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curlTan);
  root.add(curlCone);

  const fingerLabel = makeTextSprite(mode === 'wire' ? '四指：B' : '四指：I', {
    color: mode === 'wire' ? '#38BDF8' : '#FBBF24',
    borderColor: mode === 'wire' ? '#38BDF8' : '#F59E0B',
    scale: 0.42,
  });
  fingerLabel.position.copy(lastCurl).add(new THREE.Vector3(-0.22, -0.24, 0.24));
  root.add(fingerLabel);

  return root;
}

/** Orients Right-Hand Grip so local +Y (thumb) aligns strictly with `thumbDir` (det = +1). */
export function orientRightHandGrip(hand: THREE.Group, thumbDir: Vec3): void {
  const dir = toThreeVec(thumbDir).normalize();
  if (dir.lengthSq() < 1e-6) return;
  const up = new THREE.Vector3(0, 1, 0);
  if (dir.dot(up) < -0.999) {
    hand.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
  } else {
    hand.quaternion.setFromUnitVectors(up, dir);
  }
}

/**
 * Creates a refined sculpted 3D Right-Hand OPEN PALM model in strict right-handed local space:
 *   +X = Thumb (電流 I)
 *   +Y = Four straight fingers (磁場 B), Index on +X side, Pinky on -X side
 *   +Z = Palm face / push direction (受力 F)
 *   -Z = Back of hand / fingernails
 */
export function createRightHandOpenPalm3D(): THREE.Group {
  const root = new THREE.Group();
  const skinMat = createSkinMaterial();
  const jointMat = createJointAccentMaterial();
  const nailMat = createNailMaterial();
  const cuffMat = createCuffMaterial();

  // Smooth beveled palm body
  const palmGeo = createRoundedPalmGeometry(0.84, 0.88, 0.14, 0.18);
  const palm = new THREE.Mesh(palmGeo, skinMat);
  root.add(palm);

  // Soft sculpted thenar mound on the +X thumb side of palm (+Z face)
  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 16), jointMat);
  thenar.scale.set(0.95, 1.35, 0.42);
  thenar.position.set(0.26, -0.18, 0.08);
  root.add(thenar);

  // Palm push disc indicator (+Z face)
  const palmDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.03, 28),
    new THREE.MeshStandardMaterial({
      color: PHYSICS_COLORS.forceHex,
      emissive: PHYSICS_COLORS.forceHex,
      emissiveIntensity: 0.45,
      roughness: 0.28,
    })
  );
  palmDisc.rotation.x = Math.PI / 2;
  palmDisc.position.set(0.0, 0.04, 0.13);
  root.add(palmDisc);

  // Smooth tapered wrist + sleeve cuff extending toward -Y
  const wrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.28, 8, 16), skinMat);
  wrist.position.set(-0.04, -0.58, 0);
  root.add(wrist);

  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.28, 0.34, 18), cuffMat);
  cuff.position.set(-0.04, -0.84, 0);
  root.add(cuff);

  // Four tapered articulated fingers along +Y (Index on +X side next to thumb -> Pinky on -X)
  const fingerConfigs = [
    { x: 0.31, len: 0.84, r: 0.088 },  // Index (食指, +X)
    { x: 0.10, len: 0.94, r: 0.092 },  // Middle (中指)
    { x: -0.11, len: 0.86, r: 0.086 }, // Ring (無名指)
    { x: -0.32, len: 0.68, r: 0.074 }, // Pinky (小指, -X)
  ];

  for (const fc of fingerConfigs) {
    // Knuckle base sphere
    const knuckle = new THREE.Mesh(new THREE.SphereGeometry(fc.r * 1.06, 12, 12), jointMat);
    knuckle.position.set(fc.x, 0.44, 0);
    root.add(knuckle);

    // Smooth tapered finger via cylinder + rounded fingertip
    const fingerShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(fc.r * 0.78, fc.r, fc.len - fc.r, 14),
      skinMat
    );
    fingerShaft.position.set(fc.x, 0.44 + (fc.len - fc.r) / 2, 0);
    root.add(fingerShaft);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(fc.r * 0.78, 12, 12), skinMat);
    tip.position.set(fc.x, 0.44 + fc.len - fc.r, 0);
    root.add(tip);

    // Curved fingernail strictly on BACK of hand (-Z)
    const nail = new THREE.Mesh(new THREE.SphereGeometry(fc.r * 0.62, 10, 8), nailMat);
    nail.scale.set(0.95, 1.35, 0.28);
    nail.position.set(fc.x, 0.44 + fc.len - fc.r * 1.25, -fc.r * 0.72);
    root.add(nail);
  }

  // Sculpted Thumb extending strictly along +X (90° from fingers)
  const thumbJoint = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 12), jointMat);
  thumbJoint.position.set(0.45, -0.06, 0.02);
  root.add(thumbJoint);

  const thumbShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.11, 0.6, 14), skinMat);
  thumbShaft.rotation.z = -Math.PI / 2;
  thumbShaft.position.set(0.75, -0.06, 0.02);
  root.add(thumbShaft);

  const thumbTip = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 12), skinMat);
  thumbTip.position.set(1.05, -0.06, 0.02);
  root.add(thumbTip);

  const thumbNail = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), nailMat);
  thumbNail.scale.set(1.3, 0.9, 0.28);
  thumbNail.position.set(0.98, -0.06, -0.075);
  root.add(thumbNail);

  // Badges on Thumb (+X = I), Fingers (+Y = B), Palm (+Z = F)
  const thumbTag = makeTextSprite('拇指：I', {
    color: '#FBBF24',
    borderColor: '#F59E0B',
    scale: 0.36,
  });
  thumbTag.position.set(1.34, -0.06, 0.04);
  root.add(thumbTag);

  const fingersTag = makeTextSprite('四指：B', {
    color: '#38BDF8',
    borderColor: '#38BDF8',
    scale: 0.36,
  });
  fingersTag.position.set(0.04, 1.66, 0);
  root.add(fingersTag);

  // Palm push arrow pointing strictly along +Z
  const pushMat = new THREE.MeshStandardMaterial({
    color: PHYSICS_COLORS.forceHex,
    emissive: PHYSICS_COLORS.forceHex,
    emissiveIntensity: 0.45,
  });
  const pushShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.42, 12), pushMat);
  pushShaft.rotation.x = Math.PI / 2;
  pushShaft.position.set(0.0, 0.04, 0.34);
  const pushCone = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.23, 14), pushMat);
  pushCone.rotation.x = Math.PI / 2;
  pushCone.position.set(0.0, 0.04, 0.65);
  root.add(pushShaft, pushCone);

  const palmTag = makeTextSprite('掌心：F', {
    color: '#4ADE80',
    borderColor: '#22C55E',
    scale: 0.36,
  });
  palmTag.position.set(0.0, 0.04, 0.98);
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
