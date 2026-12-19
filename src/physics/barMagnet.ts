import { Vec3, add, sub, scale, length, normalize, rotateAroundAxis } from './vec3';

export interface BarMagnetConfig {
  /** Half-length of bar magnet along its local X axis */
  halfLength: number;
  /** Half-width / half-height of bar magnet */
  halfWidth: number;
  /** Orientation angle around Y axis (yaw) in radians; 0 => N at +X, S at -X */
  yawRad: number;
  /** Orientation angle around Z axis (pitch) in radians */
  pitchRad: number;
  /** Polarity: +1 => N at +localX, -1 => N at -localX */
  polarity: 1 | -1;
}

export const DEFAULT_BAR_MAGNET: BarMagnetConfig = {
  halfLength: 1.8,
  halfWidth: 0.42,
  yawRad: 0,
  pitchRad: 0,
  polarity: 1,
};

/** Transform world point into magnet local frame */
export function worldToMagnetLocal(p: Vec3, cfg: BarMagnetConfig): Vec3 {
  let v = rotateAroundAxis(p, { x: 0, y: 1, z: 0 }, -cfg.yawRad);
  v = rotateAroundAxis(v, { x: 0, y: 0, z: 1 }, -cfg.pitchRad);
  return v;
}

/** Transform vector from magnet local frame to world frame */
export function magnetLocalToWorld(v: Vec3, cfg: BarMagnetConfig): Vec3 {
  let w = rotateAroundAxis(v, { x: 0, y: 0, z: 1 }, cfg.pitchRad);
  w = rotateAroundAxis(w, { x: 0, y: 1, z: 0 }, cfg.yawRad);
  return w;
}

/**
 * Computes magnetic field B at world point p for a finite bar magnet.
 * - Outside magnet: N pole acts as source (+q), S pole acts as sink (-q), so field goes N -> S.
 * - Inside magnet: field smoothly points S -> N so field lines form continuous closed loops.
 */
export function barMagnetFieldAt(p: Vec3, cfg: BarMagnetConfig = DEFAULT_BAR_MAGNET): Vec3 {
  const local = worldToMagnetLocal(p, cfg);
  const poleX = cfg.halfLength * 0.84 * cfg.polarity;
  const nPole: Vec3 = { x: poleX, y: 0, z: 0 };
  const sPole: Vec3 = { x: -poleX, y: 0, z: 0 };

  const insideX = Math.abs(local.x) <= cfg.halfLength * 0.96;
  const insideYZ =
    Math.abs(local.y) <= cfg.halfWidth * 0.95 &&
    Math.abs(local.z) <= cfg.halfWidth * 0.95;

  if (insideX && insideYZ) {
    // Inside magnet: magnetic field B goes from S -> N (+polarity along X)
    return magnetLocalToWorld({ x: 3.5 * cfg.polarity, y: 0, z: 0 }, cfg);
  }

  const soft = 0.22;
  const rN = sub(local, nPole);
  const dN = Math.sqrt(rN.x * rN.x + rN.y * rN.y + rN.z * rN.z + soft * soft);
  const rS = sub(local, sPole);
  const dS = Math.sqrt(rS.x * rS.x + rS.y * rS.y + rS.z * rS.z + soft * soft);

  // External dipole-like field from N (+1) to S (-1)
  const bN = scale(rN, 1 / (dN * dN * dN));
  const bS = scale(rS, -1 / (dS * dS * dS));
  const localB = add(bN, bS);

  return magnetLocalToWorld(localB, cfg);
}

export interface ClosedFieldLoop {
  points: Vec3[];
  /** Index along loop where arrow cones look cleanest (both exterior & interior) */
  exteriorArrowIdx: number;
  interiorArrowIdx: number;
}

/**
 * Generates closed 3D magnetic field loops around the bar magnet.
 * Each loop goes smoothly from S -> N inside the magnet, exits N, arcs outside to S, and re-enters S.
 */
export function generateBarMagnetFieldLines(
  cfg: BarMagnetConfig = DEFAULT_BAR_MAGNET,
  radialRings: number[] = [0.62, 1.15, 1.85],
  azimuthCount = 6
): ClosedFieldLoop[] {
  const loops: ClosedFieldLoop[] = [];
  const L = cfg.halfLength;
  const W = cfg.halfWidth;
  const dir = cfg.polarity; // +1 means N at +X

  for (let rIdx = 0; rIdx < radialRings.length; rIdx++) {
    const bulge = radialRings[rIdx];
    const innerOffset = (rIdx + 1) * (W * 0.24);
    const aCount = rIdx === 0 ? Math.max(4, azimuthCount - 2) : azimuthCount;

    for (let k = 0; k < aCount; k++) {
      const phi = (k / aCount) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      const ptsLocal: Vec3[] = [];
      const extSteps = 36;
      const intSteps = 12;

      // Exterior arc: from N pole (+dir * L) arcing outward to S pole (-dir * L)
      for (let i = 0; i <= extSteps; i++) {
        const t = i / extSteps; // 0 at N, 1 at S
        const theta = t * Math.PI; // 0 -> pi
        const endExtend = 0.28 + bulge * 0.35;
        const x = dir * (L + endExtend * Math.sin(theta * 2) * 0.35) * Math.cos(theta);
        // Smooth radial expansion peaking at x = 0
        const radial = innerOffset + bulge * Math.pow(Math.sin(theta), 0.85) * 1.45;
        ptsLocal.push({
          x,
          y: radial * cosP,
          z: radial * sinP,
        });
      }

      // Interior return: from S pole (-dir * L) straight/gently curved back to N pole (+dir * L)
      for (let i = 1; i < intSteps; i++) {
        const t = i / intSteps;
        const x = dir * (-L + 2 * L * t);
        ptsLocal.push({
          x,
          y: innerOffset * cosP,
          z: innerOffset * sinP,
        });
      }

      const worldPts = ptsLocal.map((pt) => magnetLocalToWorld(pt, cfg));
      loops.push({
        points: worldPts,
        exteriorArrowIdx: Math.floor(extSteps / 2),
        interiorArrowIdx: extSteps + Math.floor(intSteps / 2),
      });
    }
  }

  return loops;
}

export interface IronFiling {
  position: Vec3;
  /** Unit axis (undirected: +dir and -dir are visually symmetric) */
  axis: Vec3;
  strength: number;
}

/** Deterministic PRNG for repeatable iron filing scatter */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateIronFilings(
  cfg: BarMagnetConfig = DEFAULT_BAR_MAGNET,
  count = 220,
  planeY = 0
): IronFiling[] {
  const rand = mulberry32(202609);
  const filings: IronFiling[] = [];
  let attempts = 0;

  while (filings.length < count && attempts < count * 6) {
    attempts++;
    const x = (rand() * 2 - 1) * 4.4;
    const z = (rand() * 2 - 1) * 3.2;
    const p: Vec3 = { x, y: planeY, z };
    const local = worldToMagnetLocal(p, cfg);

    // Exclude magnet footprint
    if (
      Math.abs(local.x) < cfg.halfLength + 0.16 &&
      Math.abs(local.z) < cfg.halfWidth + 0.16 &&
      Math.abs(local.y) < cfg.halfWidth + 0.16
    ) {
      continue;
    }

    const b = barMagnetFieldAt(p, cfg);
    // Project onto horizontal observation plane (y = planeY) for filings on paper
    const bPlane = { x: b.x, y: 0, z: b.z };
    const mag = length(bPlane);
    if (mag < 1e-4) continue;

    filings.push({
      position: p,
      axis: normalize(bPlane),
      strength: Math.min(1, mag * 2.5),
    });
  }

  return filings;
}

export interface CompassReading {
  direction: Vec3;
  /** Angle in degrees in XZ plane relative to +X */
  angleXZDeg: number;
  /** Angle in degrees in XY plane relative to +X */
  angleXYDeg: number;
  relativeStrength: number;
}

export function getCompassReadingAt(
  p: Vec3,
  cfg: BarMagnetConfig = DEFAULT_BAR_MAGNET
): CompassReading {
  const b = barMagnetFieldAt(p, cfg);
  const dir = normalize(b);
  return {
    direction: dir,
    angleXZDeg: (Math.atan2(dir.z, dir.x) * 180) / Math.PI,
    angleXYDeg: (Math.atan2(dir.y, dir.x) * 180) / Math.PI,
    relativeStrength: Math.min(1, length(b) * 1.4),
  };
}
