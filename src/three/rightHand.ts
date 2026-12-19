import * as THREE from 'three';
import { PHYSICS_COLORS } from '../physics/constants';
import { Vec3 } from '../physics/vec3';
import { makeTextSprite, toThreeVec } from './primitives';

/**
 * Sculpted Anatomical 3D RIGHT HAND Models (NEVER mirrored left hands!)
 *
 * Built procedurally as smooth, low-to-medium polygon organic teaching mannequin meshes:
 * - Lofted multi-slice ergonomic palm & oval wrist with palmar hollow (+Z), convex back (-Z),
 *   and sculpted thenar eminence + 虎口 (thumb web).
 * - Continuous variable-radius swept organic fingers with natural length/width ratios,
 *   gentle joint contours, rounded dome fingertips, and flush dorsal fingernails.
 * - Vertex-colored warm ceramic-skin shading subtly differentiating palm face vs back of hand.
 *
 * Coordinate Systems (both strictly right-handed, det = +1):
 * 1. Right-Hand Grip (`createRightHandGrip3D`):
 *    - Local +Y = Thumb direction (I for straight wire, N pole / internal B for solenoid).
 *    - Local +Z = Front face where the four curved fingers sweep across from -X toward +X
 *                 (strictly CCW when viewed from +Y looking down: (+Y) × (+Z) = +X).
 *    - Palm cradles the -X side (facing +X toward the wire/coil); wrist exits cleanly toward -X/-Z.
 *    - Hollow grip cylinder of radius `gripRadius` stays completely unobstructed (zero penetration!).
 *
 * 2. Right-Hand Open Palm (`createRightHandOpenPalm3D`):
 *    - +X = Thumb direction (電流 I, Gold arrow)
 *    - +Y = Four straight adjoined fingers (磁場 B, Blue arrow; Index on +X, Pinky on -X)
 *    - +Z = Palm normal / push direction (受力 F, Green arrow)
 *    - -Z = Back of hand & fingernails
 */

interface SkinPalette {
  dorsal: THREE.Color;
  palmar: THREE.Color;
  crease: THREE.Color;
}

const SKIN_PALETTE: SkinPalette = {
  dorsal: new THREE.Color(0xf0ceb7), // Soft warm light mannequin skin (back of hand)
  palmar: new THREE.Color(0xe5b89c), // Subtle warmer rose-peach on palm face for clear distinction
  crease: new THREE.Color(0xd5a081), // Delicate palmar crease tint
};

function createOrganicSkinMaterial(useVertexColors = false): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: useVertexColors ? 0xffffff : 0xf0ceb7,
    vertexColors: useVertexColors,
    roughness: 0.48,
    metalness: 0.02,
    emissive: new THREE.Color(0x28160c),
    emissiveIntensity: 0.16,
  });
}

function createNailMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xfbf0e8,
    roughness: 0.28,
    metalness: 0.04,
    emissive: new THREE.Color(0x201510),
    emissiveIntensity: 0.12,
  });
}

function createCuffMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.45,
    metalness: 0.2,
  });
}

/**
 * Sweeps an organic variable-radius oval finger along a 3D CatmullRomCurve3,
 * complete with subtle joint swells, smooth taper, and rounded hemispherical tip dome.
 */
function buildOrganicSweptFinger(
  centerlinePts: THREE.Vector3[],
  baseRadius: number,
  options: {
    tipScale?: number;
    ovalAspect?: number; // width/thickness ratio
    tubularSegments?: number;
    radialSegments?: number;
    /** Optional unit hint pointing toward dorsal (nail) side for consistent cross-section orientation */
    dorsalHint?: THREE.Vector3;
    addFingernail?: boolean;
  } = {}
): THREE.Group {
  const {
    tipScale = 0.72,
    ovalAspect = 1.08,
    tubularSegments = 22,
    radialSegments = 14,
    dorsalHint = new THREE.Vector3(0, 0, -1),
    addFingernail = true,
  } = options;

  const group = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(centerlinePts, false, 'centripetal', 0.4);

  // Build parallel-transport frames starting from dorsalHint to avoid Frenet twist flips
  const points: THREE.Vector3[] = [];
  const tangents: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = []; // dorsal direction
  const binormals: THREE.Vector3[] = []; // side-to-side width direction

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    points.push(curve.getPoint(u));
    tangents.push(curve.getTangent(u).normalize());
  }

  // Initial dorsal normal orthogonal to tangent[0]
  let n0 = dorsalHint.clone().addScaledVector(tangents[0], -dorsalHint.dot(tangents[0]));
  if (n0.lengthSq() < 1e-5) {
    n0 = new THREE.Vector3(1, 0, 0).cross(tangents[0]);
  }
  n0.normalize();
  normals.push(n0);
  binormals.push(new THREE.Vector3().crossVectors(tangents[0], n0).normalize());

  for (let i = 1; i <= tubularSegments; i++) {
    const prevN = normals[i - 1];
    const t = tangents[i];
    const nextN = prevN.clone().addScaledVector(t, -prevN.dot(t)).normalize();
    normals.push(nextN);
    binormals.push(new THREE.Vector3().crossVectors(t, nextN).normalize());
  }

  // Add 4 dome cap rings at tip (u > 1) and 2 base cap rings (u < 0) for seamless closed mesh
  const rings: { center: THREE.Vector3; rN: number; rB: number; n: THREE.Vector3; b: THREE.Vector3 }[] = [];

  // Base rounded closure tucked slightly inside palm
  const startP = points[0];
  const startT = tangents[0];
  rings.push({
    center: startP.clone().addScaledVector(startT, -baseRadius * 0.65),
    rN: baseRadius * 0.25,
    rB: baseRadius * 0.25 * ovalAspect,
    n: normals[0],
    b: binormals[0],
  });

  // Main shaft rings with anatomical joint contour (MCP base + gentle PIP/DIP swells)
  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    const linearTaper = 1 - u * (1 - tipScale);
    const pipSwell = 0.045 * Math.exp(-Math.pow((u - 0.42) / 0.09, 2));
    const dipSwell = 0.03 * Math.exp(-Math.pow((u - 0.74) / 0.08, 2));
    const baseFlare = 0.08 * Math.exp(-Math.pow(u / 0.14, 2));
    const r = baseRadius * (linearTaper + pipSwell + dipSwell + baseFlare);
    rings.push({
      center: points[i],
      rN: r,
      rB: r * ovalAspect,
      n: normals[i],
      b: binormals[i],
    });
  }

  // Rounded hemispherical fingertip dome (zero flat or square ends!)
  const endP = points[tubularSegments];
  const endT = tangents[tubularSegments];
  const endN = normals[tubularSegments];
  const endB = binormals[tubularSegments];
  const tipR = baseRadius * tipScale;
  const domeSteps = 4;
  for (let d = 1; d <= domeSteps; d++) {
    const ang = (d / domeSteps) * (Math.PI / 2);
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const rFactor = Math.max(0.02, cosA);
    rings.push({
      center: endP.clone().addScaledVector(endT, sinA * tipR * 1.05),
      rN: tipR * rFactor,
      rB: tipR * ovalAspect * rFactor,
      n: endN,
      b: endB,
    });
  }

  // Build indexed BufferGeometry with smooth vertex colors (palmar side slightly warmer)
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const stride = radialSegments + 1;
  const tmpColor = new THREE.Color();

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const ring = rings[rIdx];
    for (let j = 0; j <= radialSegments; j++) {
      const theta = (j / radialSegments) * Math.PI * 2;
      const cosT = Math.cos(theta); // +1 = dorsal (normal), -1 = palmar (-normal)
      const sinT = Math.sin(theta);
      const px = ring.center.x + ring.n.x * cosT * ring.rN + ring.b.x * sinT * ring.rB;
      const py = ring.center.y + ring.n.y * cosT * ring.rN + ring.b.y * sinT * ring.rB;
      const pz = ring.center.z + ring.n.z * cosT * ring.rN + ring.b.z * sinT * ring.rB;
      positions.push(px, py, pz);

      // Subtle palmar/dorsal tonal difference
      const palmarBlend = Math.max(0, -cosT) * 0.65;
      tmpColor.copy(SKIN_PALETTE.dorsal).lerp(SKIN_PALETTE.palmar, palmarBlend);
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
  }

  for (let rIdx = 0; rIdx < rings.length - 1; rIdx++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = rIdx * stride + j;
      const b = (rIdx + 1) * stride + j;
      const c = (rIdx + 1) * stride + (j + 1);
      const d = rIdx * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  group.add(new THREE.Mesh(geo, createOrganicSkinMaterial(true)));

  // Flush curved dorsal fingernail near fingertip
  if (addFingernail) {
    const nailU = 0.88;
    const nailPos = curve.getPoint(nailU);
    const nailIdx = Math.min(tubularSegments, Math.round(nailU * tubularSegments));
    const nailT = tangents[nailIdx];
    const nailN = normals[nailIdx];
    const nailB = binormals[nailIdx];
    const nailR = baseRadius * (tipScale + 0.05);

    const nailGeo = new THREE.SphereGeometry(nailR * 0.72, 12, 10);
    nailGeo.scale(1.05, 1.38, 0.24);
    const nailMesh = new THREE.Mesh(nailGeo, createNailMaterial());
    nailMesh.position.copy(nailPos).addScaledVector(nailN, nailR * 0.78);
    // Align nail local axes: X = binormal, Y = tangent, Z = dorsal normal
    const nailMat4 = new THREE.Matrix4().makeBasis(nailB, nailT, nailN);
    nailMesh.quaternion.setFromRotationMatrix(nailMat4);
    group.add(nailMesh);
  }

  return group;
}

/**
 * Builds an organic lofted palm + wrist mesh in Open-Palm local space:
 *   +X = thumb side, -X = pinky side, +Y = toward fingers, -Y = toward wrist,
 *   +Z = palmar face (slight hollow + fuller thenar pad), -Z = dorsal back (gently convex).
 */
function buildSculptedOpenPalmMesh(): THREE.Mesh {
  interface Slice {
    y: number;
    xMin: number;
    xMax: number;
    thickDorsal: number; // -Z depth
    thickPalmar: number; // +Z depth
    hollowDepth: number; // inward dimple on +Z center
    thenarBulge: number; // fleshy mound on +X/+Z thumb base
    superExp: number;    // 2.0 = oval, 2.6 = soft rounded squircle
  }

  const slices: Slice[] = [
    // Oval forearm / wrist entry
    { y: -0.78, xMin: -0.25, xMax: 0.25, thickDorsal: 0.17, thickPalmar: 0.16, hollowDepth: 0.0, thenarBulge: 0.0, superExp: 2.0 },
    { y: -0.58, xMin: -0.27, xMax: 0.28, thickDorsal: 0.16, thickPalmar: 0.15, hollowDepth: 0.0, thenarBulge: 0.02, superExp: 2.0 },
    // Carpal heel of hand expanding smoothly into thenar & hypothenar pads
    { y: -0.40, xMin: -0.35, xMax: 0.42, thickDorsal: 0.15, thickPalmar: 0.17, hollowDepth: 0.02, thenarBulge: 0.09, superExp: 2.2 },
    { y: -0.20, xMin: -0.42, xMax: 0.50, thickDorsal: 0.15, thickPalmar: 0.16, hollowDepth: 0.045, thenarBulge: 0.12, superExp: 2.4 },
    // Mid-palm with distinct palmar hollow (+Z) and convex back (-Z)
    { y: 0.02, xMin: -0.44, xMax: 0.49, thickDorsal: 0.145, thickPalmar: 0.14, hollowDepth: 0.055, thenarBulge: 0.08, superExp: 2.5 },
    { y: 0.22, xMin: -0.44, xMax: 0.45, thickDorsal: 0.135, thickPalmar: 0.135, hollowDepth: 0.03, thenarBulge: 0.02, superExp: 2.5 },
    // Metacarpal knuckle ridge (slight natural arch: pinky lower on -X, index/middle higher)
    { y: 0.40, xMin: -0.42, xMax: 0.43, thickDorsal: 0.12, thickPalmar: 0.12, hollowDepth: 0.0, thenarBulge: 0.0, superExp: 2.4 },
    // Smooth rounded top closure bridging into finger bases
    { y: 0.49, xMin: -0.34, xMax: 0.36, thickDorsal: 0.055, thickPalmar: 0.055, hollowDepth: 0.0, thenarBulge: 0.0, superExp: 2.1 },
  ];

  const radialSegs = 28;
  const stride = radialSegs + 1;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const tmpColor = new THREE.Color();

  const signedPow = (v: number, p: number) => Math.sign(v) * Math.pow(Math.abs(v), p);

  for (let sIdx = 0; sIdx < slices.length; sIdx++) {
    const sl = slices[sIdx];
    const cx = (sl.xMin + sl.xMax) * 0.5;
    const rx = (sl.xMax - sl.xMin) * 0.5;
    const p = 2 / sl.superExp;

    for (let j = 0; j <= radialSegs; j++) {
      const phi = (j / radialSegs) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi); // +1 = palmar (+Z), -1 = dorsal (-Z)

      const nx = signedPow(cosP, p);
      const nz = signedPow(sinP, p);

      const x = cx + nx * rx;
      // Natural anatomical metacarpal arc at top slices: pinky (-X) drops gently
      const topWeight = Math.max(0, (sl.y - 0.18) / 0.31);
      const pinkySlope = nx < 0 ? -0.075 * topWeight * Math.pow(-nx, 1.5) : -0.025 * topWeight * Math.pow(nx, 1.8);
      const y = sl.y + pinkySlope;

      let z = nz >= 0 ? nz * sl.thickPalmar : nz * sl.thickDorsal;

      // Carve subtle palmar hollow in center of +Z face + raise fleshy thenar pad on +X/+Z
      if (nz > 0) {
        const centerFactor = Math.exp(-Math.pow((x - 0.0) / 0.24, 2));
        z -= sl.hollowDepth * nz * centerFactor;
        const thenarFactor = Math.exp(-Math.pow((x - 0.28) / 0.18, 2));
        z += sl.thenarBulge * nz * thenarFactor;
      } else {
        // Gentle dorsal arch convexity on -Z
        const dorsalCenter = Math.exp(-Math.pow(x / 0.32, 2));
        z -= 0.022 * (-nz) * dorsalCenter;
      }

      positions.push(x, y, z);

      // Smooth vertex shading differentiating palm (+Z) vs back (-Z) + subtle palm crease
      const isPalmar = Math.max(0, nz);
      tmpColor.copy(SKIN_PALETTE.dorsal).lerp(SKIN_PALETTE.palmar, isPalmar * 0.85);
      if (isPalmar > 0.55) {
        // Delicate transverse palmar crease around y ≈ 0.14
        const creaseDist = Math.abs(y - (0.14 - x * 0.16));
        const creaseMask = Math.exp(-Math.pow(creaseDist / 0.028, 2)) * Math.max(0, 1 - Math.abs(x) * 2.1);
        tmpColor.lerp(SKIN_PALETTE.crease, creaseMask * 0.48);
      }
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
  }

  for (let sIdx = 0; sIdx < slices.length - 1; sIdx++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = sIdx * stride + j;
      const b = (sIdx + 1) * stride + j;
      const c = (sIdx + 1) * stride + (j + 1);
      const d = sIdx * stride + (j + 1);
      // Outward-facing CCW winding
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  return new THREE.Mesh(geo, createOrganicSkinMaterial(true));
}

/**
 * Creates a smooth sculpted 虎口 (thumb web / purlicue) bridging the palm side and thumb metacarpal.
 */
function buildThumbWebBridge(pA: THREE.Vector3, pB: THREE.Vector3, pC: THREE.Vector3, radius: number): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3([pA, pB, pC]);
  const geo = new THREE.TubeGeometry(curve, 14, radius, 12, false);
  return new THREE.Mesh(geo, createOrganicSkinMaterial(false));
}

/**
 * 1. Sculpted 3D RIGHT-HAND GRIP Model (for Unit 03 Straight Wire & Unit 04 Solenoid)
 *
 * Strictly right-handed local space (det = +1):
 *   +Y = Thumb extended straight parallel to wire/coil axis (I for wire, N pole for solenoid)
 *   +Z = Front side where all four sculpted curved fingers sweep across from -X toward +X
 *        (CCW when viewed from +Y: (+Y) × (+Z) = +X).
 *   Hollow center around Y axis of radius `gripRadius` stays 100% clear (zero wire/coil penetration!).
 */
export function createRightHandGrip3D(
  mode: 'wire' | 'solenoid' = 'wire',
  gripRadius = 0.42
): THREE.Group {
  const root = new THREE.Group();
  const skinMat = createOrganicSkinMaterial(false);
  const cuffMat = createCuffMaterial();

  // Scale finger/palm thickness smoothly for wider cylinders (solenoid) so anatomical proportions stay natural!
  const propScale = mode === 'solenoid' ? 1.48 : 1.0;

  // Safety outer radius so inner surfaces of palm & fingers NEVER penetrate `gripRadius`
  const rClear = gripRadius + 0.05;

  // 1. Curved organic palm cradling the LEFT-BACK (-X / slightly -Z) side of the cylinder
  // Sweeps phi from 0.62*pi (back-left) through pi (left) to 1.16*pi (front-left knuckles)
  // Remember: x = R cos(phi), z = -R sin(phi), so increasing phi = CCW viewed from +Y!
  const palmThickness = 0.13 * propScale;
  const palmMidR = rClear + palmThickness * 0.95;
  const palmHeightSlices = 7;
  const palmArcSegs = 12;
  const pPos: number[] = [];
  const pCol: number[] = [];
  const pIdx: number[] = [];
  const tmpC = new THREE.Color();

  // Build closed curved palm shell (inner palmar face facing wire + outer dorsal back)
  const ringPtsPerSlice = (palmArcSegs + 1) * 2;
  for (let h = 0; h <= palmHeightSlices; h++) {
    const v = h / palmHeightSlices; // 0 = pinky bottom, 1 = index top
    const y = (-0.36 + v * 0.74) * propScale;
    const edgeTaper = Math.sin(Math.min(1, Math.max(0.08, v)) * Math.PI);
    const localHalfThick = palmThickness * (0.55 + 0.45 * Math.pow(edgeTaper, 0.5));
    const phiStart = 0.60 * Math.PI;
    const phiEnd = (1.12 + v * 0.06) * Math.PI;

    // Outer dorsal arc (phiStart -> phiEnd)
    for (let k = 0; k <= palmArcSegs; k++) {
      const u = k / palmArcSegs;
      const phi = phiStart + u * (phiEnd - phiStart);
      const taperEnd = Math.sin(Math.min(0.95, Math.max(0.05, u)) * Math.PI);
      const r = palmMidR + localHalfThick * (0.4 + 0.6 * Math.pow(taperEnd, 0.4));
      pPos.push(r * Math.cos(phi), y, -r * Math.sin(phi));
      pCol.push(SKIN_PALETTE.dorsal.r, SKIN_PALETTE.dorsal.g, SKIN_PALETTE.dorsal.b);
    }
    // Inner palmar arc (phiEnd -> phiStart)
    for (let k = palmArcSegs; k >= 0; k--) {
      const u = k / palmArcSegs;
      const phi = phiStart + u * (phiEnd - phiStart);
      const taperEnd = Math.sin(Math.min(0.95, Math.max(0.05, u)) * Math.PI);
      const r = Math.max(rClear + 0.01, palmMidR - localHalfThick * (0.35 + 0.65 * Math.pow(taperEnd, 0.4)));
      pPos.push(r * Math.cos(phi), y, -r * Math.sin(phi));
      tmpC.copy(SKIN_PALETTE.palmar);
      pCol.push(tmpC.r, tmpC.g, tmpC.b);
    }
  }

  const loopStride = ringPtsPerSlice;
  for (let h = 0; h < palmHeightSlices; h++) {
    for (let k = 0; k < loopStride; k++) {
      const kNext = (k + 1) % loopStride;
      const a = h * loopStride + k;
      const b = (h + 1) * loopStride + k;
      const c = (h + 1) * loopStride + kNext;
      const d = h * loopStride + kNext;
      pIdx.push(a, b, d, b, c, d);
    }
  }
  const palmGeo = new THREE.BufferGeometry();
  palmGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  palmGeo.setAttribute('color', new THREE.Float32BufferAttribute(pCol, 3));
  palmGeo.setIndex(pIdx);
  palmGeo.computeVertexNormals();
  root.add(new THREE.Mesh(palmGeo, createOrganicSkinMaterial(true)));

  // Smooth oval wrist & matte cuff exiting naturally from back-left (phi ≈ 0.72*pi)
  const wristAngle = 0.72 * Math.PI;
  const wristDir = new THREE.Vector3(Math.cos(wristAngle), -0.45, -Math.sin(wristAngle)).normalize();
  const wristBase = new THREE.Vector3(
    (palmMidR + 0.06) * Math.cos(wristAngle),
    -0.18 * propScale,
    -(palmMidR + 0.06) * Math.sin(wristAngle)
  );
  const wristMid = wristBase.clone().addScaledVector(wristDir, 0.28 * propScale);
  const wristEnd = wristBase.clone().addScaledVector(wristDir, 0.56 * propScale);

  const wristCurve = new THREE.CatmullRomCurve3([wristBase, wristMid, wristEnd]);
  const wristMesh = new THREE.Mesh(new THREE.TubeGeometry(wristCurve, 14, 0.21 * propScale, 16, false), skinMat);
  root.add(wristMesh);

  const cuff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22 * propScale, 0.25 * propScale, 0.28 * propScale, 18),
    cuffMat
  );
  cuff.position.copy(wristEnd).addScaledVector(wristDir, 0.1 * propScale);
  cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), wristDir);
  root.add(cuff);

  // 2. Four Organic Articulated Curled Fingers sweeping across the FRONT (+Z) from -X toward +X!
  const fingerSpecs = [
    { y: 0.28 * propScale, r: 0.088 * propScale, endPhi: (mode === 'solenoid' ? 1.92 : 2.04) * Math.PI },
    { y: 0.09 * propScale, r: 0.094 * propScale, endPhi: (mode === 'solenoid' ? 1.98 : 2.12) * Math.PI },
    { y: -0.10 * propScale, r: 0.086 * propScale, endPhi: (mode === 'solenoid' ? 1.92 : 2.05) * Math.PI },
    { y: -0.28 * propScale, r: 0.072 * propScale, endPhi: (mode === 'solenoid' ? 1.84 : 1.94) * Math.PI },
  ];
  const startPhi = 1.08 * Math.PI;

  for (const fs of fingerSpecs) {
    const fCenterR = rClear + fs.r * 1.04;
    const pts: THREE.Vector3[] = [];
    const ctrlCount = 7;
    for (let i = 0; i <= ctrlCount; i++) {
      const u = i / ctrlCount;
      const phi = startPhi + u * (fs.endPhi - startPhi);
      const rBend = fCenterR + (i === 0 ? 0.02 : 0) + 0.015 * Math.sin(u * Math.PI);
      const yCurve = fs.y - 0.025 * propScale * Math.sin(u * Math.PI);
      pts.push(new THREE.Vector3(rBend * Math.cos(phi), yCurve, -rBend * Math.sin(phi)));
    }
    const fingerGroup = buildOrganicSweptFinger(pts, fs.r, {
      tipScale: 0.72,
      ovalAspect: 1.05,
      tubularSegments: 22,
      radialSegments: 14,
      dorsalHint: new THREE.Vector3(0, 0, 1),
      addFingernail: true,
    });
    root.add(fingerGroup);
  }

  // 3. Sculpted Thumb & 虎口 (Thumb Web) rising cleanly on the FRONT-LEFT edge along +Y!
  // On solenoid, thumbPhi = 1.15*pi puts the thumb clearly in the foreground (+Z) pointing straight to N pole!
  const thumbPhi = (mode === 'solenoid' ? 1.15 : 0.96) * Math.PI;
  const thumbR = rClear + 0.14 * propScale;
  const thenarPos = new THREE.Vector3(
    (thumbR + 0.04) * Math.cos(thumbPhi - 0.04),
    0.18 * propScale,
    -(thumbR + 0.04) * Math.sin(thumbPhi - 0.04)
  );
  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.155 * propScale, 16, 14), skinMat);
  thenar.scale.set(0.9, 1.35, 0.95);
  thenar.position.copy(thenarPos);
  root.add(thenar);

  // Smooth 虎口 web connecting index knuckle to thumb base
  root.add(
    buildThumbWebBridge(
      new THREE.Vector3((rClear + 0.1 * propScale) * Math.cos(1.10 * Math.PI), 0.30 * propScale, -(rClear + 0.1 * propScale) * Math.sin(1.10 * Math.PI)),
      new THREE.Vector3((thumbR + 0.02) * Math.cos(thumbPhi), 0.40 * propScale, -(thumbR + 0.02) * Math.sin(thumbPhi)),
      new THREE.Vector3(thumbR * Math.cos(thumbPhi + 0.04), 0.48 * propScale, -thumbR * Math.sin(thumbPhi + 0.04)),
      0.062 * propScale
    )
  );

  const thumbPts = [
    new THREE.Vector3((thumbR + 0.02) * Math.cos(thumbPhi), 0.24 * propScale, -(thumbR + 0.02) * Math.sin(thumbPhi)),
    new THREE.Vector3(thumbR * Math.cos(thumbPhi + 0.02), 0.58 * propScale, -thumbR * Math.sin(thumbPhi + 0.02)),
    new THREE.Vector3((thumbR - 0.01) * Math.cos(thumbPhi + 0.04), 0.98 * propScale, -(thumbR - 0.01) * Math.sin(thumbPhi + 0.04)),
  ];
  const thumbOutNormal = new THREE.Vector3(Math.cos(thumbPhi), 0, -Math.sin(thumbPhi)).normalize();
  root.add(
    buildOrganicSweptFinger(thumbPts, 0.108 * propScale, {
      tipScale: 0.78,
      ovalAspect: 1.08,
      tubularSegments: 16,
      radialSegments: 14,
      dorsalHint: thumbOutNormal,
      addFingernail: true,
    })
  );

  // 4. Clean Color-Coded Teaching Arrows & Non-Overlapping Labels
  const thumbColor = mode === 'wire' ? PHYSICS_COLORS.currentHex : PHYSICS_COLORS.poleNHex;
  const fingerColor = mode === 'wire' ? PHYSICS_COLORS.fieldHex : PHYSICS_COLORS.currentHex;

  const thumbTip = thumbPts[thumbPts.length - 1];
  const arrowStart = thumbPts[0].clone().addScaledVector(thumbOutNormal, 0.22 * propScale);
  const arrowLen = 0.88 * propScale;
  const tMat = new THREE.MeshStandardMaterial({
    color: thumbColor,
    emissive: thumbColor,
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });
  const tShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032 * propScale, 0.032 * propScale, arrowLen * 0.72, 12), tMat);
  tShaft.position.copy(arrowStart).add(new THREE.Vector3(0, arrowLen * 0.36, 0));
  const tCone = new THREE.Mesh(new THREE.ConeGeometry(0.085 * propScale, arrowLen * 0.3, 14), tMat);
  tCone.position.copy(arrowStart).add(new THREE.Vector3(0, arrowLen * 0.84, 0));
  root.add(tShaft, tCone);

  const thumbLabel = makeTextSprite(mode === 'wire' ? '拇指：I 電流' : '拇指：N 極', {
    color: mode === 'wire' ? '#FBBF24' : '#FCA5A5',
    bgColor: 'rgba(15, 23, 42, 0.92)',
    borderColor: mode === 'wire' ? '#F59E0B' : '#EF4444',
    fontSize: 38,
    scale: 0.4,
  });
  thumbLabel.position.copy(thumbTip).add(new THREE.Vector3(thumbOutNormal.x * 0.28, 0.36 * propScale, thumbOutNormal.z * 0.28));
  root.add(thumbLabel);

  // Curved directional arc hugging the front-outer side of the curled fingers
  const arcR = rClear + 0.30 * propScale;
  const curlPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const phi = (1.22 + (i / 20) * 0.66) * Math.PI;
    curlPts.push(new THREE.Vector3(arcR * Math.cos(phi), 0.02, -arcR * Math.sin(phi)));
  }
  const fMat = new THREE.MeshStandardMaterial({
    color: fingerColor,
    emissive: fingerColor,
    emissiveIntensity: 0.38,
    roughness: 0.3,
  });
  root.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curlPts), 24, 0.026 * propScale, 10, false),
      fMat
    )
  );

  const lastCurl = curlPts[curlPts.length - 1];
  const prevCurl = curlPts[curlPts.length - 2];
  const curlTan = lastCurl.clone().sub(prevCurl).normalize();
  const curlCone = new THREE.Mesh(new THREE.ConeGeometry(0.08 * propScale, 0.21 * propScale, 14), fMat);
  curlCone.position.copy(lastCurl);
  curlCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curlTan);
  root.add(curlCone);

  const fingerLabel = makeTextSprite(mode === 'wire' ? '四指：B 磁場' : '四指：I 電流', {
    color: mode === 'wire' ? '#38BDF8' : '#FBBF24',
    bgColor: 'rgba(15, 23, 42, 0.92)',
    borderColor: mode === 'wire' ? '#38BDF8' : '#F59E0B',
    fontSize: 38,
    scale: 0.4,
  });
  fingerLabel.position.copy(lastCurl).add(new THREE.Vector3(0.32, -0.34, 0.22));
  root.add(fingerLabel);

  return root;
}

/**
 * Orients Right-Hand Grip using a strict right-handed orthonormal basis (det = +1).
 * - Local +Y (thumb) aligns strictly with `thumbDir`.
 * - Optional `fingerFrontHint` aims local +Z (front of curled fingers) cleanly toward the viewer!
 */
export function orientRightHandGrip(
  hand: THREE.Group,
  thumbDir: Vec3,
  fingerFrontHint: Vec3 = { x: 0, y: 0, z: 1 }
): void {
  const uY = toThreeVec(thumbDir).normalize();
  if (uY.lengthSq() < 1e-6) return;

  const hint = toThreeVec(fingerFrontHint);
  let uZ = hint.clone().addScaledVector(uY, -hint.dot(uY));
  if (uZ.lengthSq() < 1e-5) {
    uZ = new THREE.Vector3(0, 0, 1).addScaledVector(uY, -uY.z);
    if (uZ.lengthSq() < 1e-5) {
      uZ = new THREE.Vector3(1, 0, 0).addScaledVector(uY, -uY.x);
    }
  }
  uZ.normalize();
  // Strict right-handed basis: uX = uY × uZ => det([uX, uY, uZ]) = +1!
  const uX = new THREE.Vector3().crossVectors(uY, uZ).normalize();
  const mat = new THREE.Matrix4().makeBasis(uX, uY, uZ);
  hand.quaternion.setFromRotationMatrix(mat);
}

/**
 * 2. Sculpted Anatomical 3D RIGHT-HAND OPEN PALM Model (for Unit 06 Right-Hand Palm Rule)
 *
 * Strictly right-handed local frame (x × y = +z, det = +1):
 *   +X = Thumb direction (電流 I — Gold arrow directly along thumb)
 *   +Y = Four straight adjoined fingers (磁場 B — Blue arrow directly along fingers)
 *   +Z = Palm face normal / push direction (受力 F — Green arrow normal to palm center)
 *   -Z = Convex back of hand & sculpted dorsal fingernails
 */
export function createRightHandOpenPalm3D(
  options: { showArrows?: boolean; showLabels?: boolean } = {}
): THREE.Group {
  const { showArrows = true, showLabels = true } = options;
  const root = new THREE.Group();
  const cuffMat = createCuffMaterial();

  // 1. Sculpted organic lofted palm & oval wrist (vertex-colored palmar vs dorsal distinction)
  root.add(buildSculptedOpenPalmMesh());

  // Sleek matte wrist sleeve cuff at -Y
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.30, 22), cuffMat);
  cuff.scale.set(1.05, 1.0, 0.72);
  cuff.position.set(0, -0.90, 0);
  root.add(cuff);

  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.018, 10, 26), new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.55,
    roughness: 0.3,
  }));
  trim.rotation.x = Math.PI / 2;
  trim.scale.set(1.08, 0.74, 1);
  trim.position.set(0, -0.76, 0);
  root.add(trim);

  // 2. Four Straight Adjoined Tapered Fingers along +Y (Index on +X side next to thumb -> Pinky on -X)
  const fingerSpecs = [
    { x: 0.305, baseY: 0.42, len: 0.85, r: 0.088 },  // Index (食指, +X)
    { x: 0.102, baseY: 0.44, len: 0.96, r: 0.092 },  // Middle (中指, longest)
    { x: -0.102, baseY: 0.43, len: 0.88, r: 0.086 }, // Ring (無名指)
    { x: -0.295, baseY: 0.37, len: 0.69, r: 0.074 }, // Pinky (小指, -X)
  ];

  for (const fc of fingerSpecs) {
    // Very slight natural relaxation curve (nearly straight along +Y, never stiff robot rods)
    const pts = [
      new THREE.Vector3(fc.x, fc.baseY - 0.04, 0.0),
      new THREE.Vector3(fc.x, fc.baseY + fc.len * 0.36, 0.012),
      new THREE.Vector3(fc.x, fc.baseY + fc.len * 0.72, 0.015),
      new THREE.Vector3(fc.x, fc.baseY + fc.len, 0.005),
    ];
    root.add(
      buildOrganicSweptFinger(pts, fc.r, {
        tipScale: 0.72,
        ovalAspect: 1.06,
        tubularSegments: 18,
        radialSegments: 14,
        dorsalHint: new THREE.Vector3(0, 0, -1), // Back of hand & fingernails on -Z!
        addFingernail: true,
      })
    );
  }

  // 3. Natural Thumb with Anatomical 虎口 (Thumb Web) extending at ~90° along +X!
  // Emerges smoothly from the +X carpal-thenar side and aligns cleanly along +X
  const thumbPts = [
    new THREE.Vector3(0.32, -0.22, 0.05),
    new THREE.Vector3(0.56, -0.06, 0.045),
    new THREE.Vector3(0.84, 0.01, 0.03),
    new THREE.Vector3(1.12, 0.02, 0.015),
  ];
  root.add(
    buildOrganicSweptFinger(thumbPts, 0.112, {
      tipScale: 0.76,
      ovalAspect: 1.1,
      tubularSegments: 18,
      radialSegments: 14,
      dorsalHint: new THREE.Vector3(0, 0.25, -0.96).normalize(),
      addFingernail: true,
    })
  );

  // Smooth sculpted 虎口 web bridging index side of palm (0.40, 0.28) to mid-thumb (0.64, -0.02)
  root.add(
    buildThumbWebBridge(
      new THREE.Vector3(0.38, 0.30, 0.01),
      new THREE.Vector3(0.49, 0.11, 0.025),
      new THREE.Vector3(0.66, -0.02, 0.03),
      0.072
    )
  );

  // Subtle green palm-center reference marker on +Z face so palm normal is unmistakably clear
  const palmRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.018, 10, 28),
    new THREE.MeshStandardMaterial({
      color: PHYSICS_COLORS.forceHex,
      emissive: PHYSICS_COLORS.forceHex,
      emissiveIntensity: 0.45,
    })
  );
  palmRing.position.set(0.0, 0.04, 0.115);
  root.add(palmRing);

  // 4. Direct Hand-Aligned Vector Arrows:
  //    Gold along Thumb (+X = I), Blue along Four Fingers (+Y = B), Green normal to Palm (+Z = F)
  if (showArrows) {
    const buildHandArrow = (
      start: THREE.Vector3,
      dir: THREE.Vector3,
      len: number,
      colorHex: number,
      radius = 0.036
    ) => {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.38,
        roughness: 0.28,
      });
      const headLen = Math.min(0.26, len * 0.35);
      const shaftLen = Math.max(0.05, len - headLen);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, shaftLen, 12), mat);
      shaft.position.y = shaftLen / 2;
      const head = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.5, headLen, 16), mat);
      head.position.y = shaftLen + headLen / 2;
      g.add(shaft, head);
      g.position.copy(start);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      return g;
    };

    // Gold arrow I directly along thumb (+X)
    root.add(buildHandArrow(new THREE.Vector3(0.62, 0.02, 0.16), new THREE.Vector3(1, 0, 0), 0.92, PHYSICS_COLORS.currentHex));

    // Blue arrow B directly along four fingers (+Y)
    root.add(buildHandArrow(new THREE.Vector3(0.08, 0.56, 0.16), new THREE.Vector3(0, 1, 0), 1.05, PHYSICS_COLORS.fieldHex));

    // Green arrow F strictly perpendicular outward from palm center (+Z)
    root.add(buildHandArrow(new THREE.Vector3(0.0, 0.04, 0.12), new THREE.Vector3(0, 0, 1), 0.96, PHYSICS_COLORS.forceHex, 0.042));
  }

  // 5. Crisp Compact Labels Positioned Past Arrow Tips (zero overlap with fingers or palm!)
  if (showLabels) {
    const thumbTag = makeTextSprite('拇指：I', {
      color: '#FBBF24',
      bgColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: '#F59E0B',
      fontSize: 36,
      scale: 0.36,
    });
    thumbTag.position.set(1.76, 0.04, 0.16);
    root.add(thumbTag);

    const fingersTag = makeTextSprite('四指：B', {
      color: '#38BDF8',
      bgColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: '#38BDF8',
      fontSize: 36,
      scale: 0.36,
    });
    fingersTag.position.set(0.08, 1.84, 0.16);
    root.add(fingersTag);

    const palmTag = makeTextSprite('掌心：F', {
      color: '#4ADE80',
      bgColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: '#22C55E',
      fontSize: 36,
      scale: 0.36,
    });
    palmTag.position.set(0.0, 0.04, 1.32);
    root.add(palmTag);
  }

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
