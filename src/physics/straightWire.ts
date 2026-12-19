import { Vec3, cross, dot, length, normalize, scale, sub } from './vec3';

/**
 * Long Straight Current-Carrying Wire Physics Model
 *
 * Biot-Savart / Ampère's Right-Hand Grip Rule:
 *   B(r) = k * (I / r_perp) * normalize(u_I × r_perp)
 *
 * 2D Exam View check (wire along Z axis):
 *   - Current ⊙ (+Z, out of page): at (x, y), u_I × r = (0,0,1) × (x,y,0) = (-y, x, 0) => Counter-Clockwise (逆時針)!
 *   - Current ⊗ (-Z, into page):   at (x, y), u_I × r = (0,0,-1) × (x,y,0) = (y, -x, 0) => Clockwise (順時針)!
 */

export interface StraightWireState {
  switchClosed: boolean;
  /** +1 => upward (+Y) in 3D / out-of-page (⊙) in 2D; -1 => downward (-Y) in 3D / into-page (⊗) in 2D */
  currentSign: 1 | -1;
  /** Current magnitude (1 to 5) */
  currentAmp: number;
  /** Observation probe distance from wire (0.7 to 3.2 units) */
  probeDistance: number;
  /** Observation probe azimuth angle around wire in degrees (0 to 360) */
  probeAngleDeg: number;
}

export const DEFAULT_STRAIGHT_WIRE_STATE: StraightWireState = {
  switchClosed: true,
  currentSign: 1,
  currentAmp: 3,
  probeDistance: 1.5,
  probeAngleDeg: 0,
};

/**
 * Computes relative magnetic field B at point `point` due to an infinite straight wire
 * passing through the origin along `wireAxisUnit` with signed current `signedCurrent`.
 * Magnitude strictly follows |B| = k * |I| / r_perp.
 */
export function straightWireFieldAt(
  point: Vec3,
  wireAxisUnit: Vec3,
  signedCurrent: number,
  k = 1.0
): Vec3 {
  if (Math.abs(signedCurrent) < 1e-9) return { x: 0, y: 0, z: 0 };

  const u = normalize(wireAxisUnit);
  const parallel = scale(u, dot(point, u));
  const rPerp = sub(point, parallel);
  const rLen = length(rPerp);
  if (rLen < 1e-4) return { x: 0, y: 0, z: 0 };

  // I vector = signedCurrent * u
  // (I × r_perp) / r_perp^2 has direction of (u * sign) × r_perp and magnitude |I| / r_perp
  const tangent = cross(scale(u, signedCurrent), rPerp);
  return scale(tangent, k / (rLen * rLen));
}

export interface StraightWire2DSummary {
  symbol: '⊙' | '⊗' | '○';
  symbolMeaningZh: string;
  fieldSense: 'CCW' | 'CW' | 'NONE';
  fieldSenseZh: string;
  probePos2D: { x: number; y: number };
  probeField2D: { x: number; y: number };
  relativeStrength: number;
}

/**
 * Evaluates the 2D exam view (wire perpendicular to page, along Z axis).
 * Standard math XY plane: +X right, +Y up, +Z out of page toward viewer (⊙).
 */
export function computeStraightWire2D(state: StraightWireState): StraightWire2DSummary {
  const rad = (state.probeAngleDeg * Math.PI) / 180;
  const r = Math.max(0.4, state.probeDistance);
  const px = r * Math.cos(rad);
  const py = r * Math.sin(rad);

  if (!state.switchClosed || state.currentAmp <= 0) {
    return {
      symbol: '○',
      symbolMeaningZh: '未通電（無電流）',
      fieldSense: 'NONE',
      fieldSenseZh: '無磁場',
      probePos2D: { x: px, y: py },
      probeField2D: { x: 0, y: 0 },
      relativeStrength: 0,
    };
  }

  const signedI = state.currentSign * state.currentAmp;
  const b = straightWireFieldAt({ x: px, y: py, z: 0 }, { x: 0, y: 0, z: 1 }, signedI);
  const mag = length(b);

  if (state.currentSign === 1) {
    return {
      symbol: '⊙',
      symbolMeaningZh: '射出紙面（朝向觀察者）',
      fieldSense: 'CCW',
      fieldSenseZh: '逆時針方向',
      probePos2D: { x: px, y: py },
      probeField2D: { x: b.x, y: b.y },
      relativeStrength: mag,
    };
  }

  return {
    symbol: '⊗',
    symbolMeaningZh: '射入紙面（遠離觀察者）',
    fieldSense: 'CW',
    fieldSenseZh: '順時針方向',
    probePos2D: { x: px, y: py },
    probeField2D: { x: b.x, y: b.y },
    relativeStrength: mag,
  };
}

/**
 * Evaluates the 3D vertical-wire view (wire along Y axis; +Y up, -Y down).
 * Probe sits in the horizontal XZ plane at distance `probeDistance` and angle `probeAngleDeg`.
 */
export function computeStraightWire3DProbe(state: StraightWireState): {
  probePos3D: Vec3;
  field3D: Vec3;
  fieldDir3D: Vec3;
  relativeStrength: number;
} {
  const rad = (state.probeAngleDeg * Math.PI) / 180;
  const r = Math.max(0.4, state.probeDistance);
  // Looking from +Y down onto XZ plane: +X is right, -Z is up (CCW is angle increasing in x = r cos, z = -r sin)
  const probePos3D: Vec3 = {
    x: r * Math.cos(rad),
    y: 0,
    z: -r * Math.sin(rad),
  };

  const signedI = state.switchClosed ? state.currentSign * state.currentAmp : 0;
  const field3D = straightWireFieldAt(probePos3D, { x: 0, y: 1, z: 0 }, signedI);
  return {
    probePos3D,
    field3D,
    fieldDir3D: normalize(field3D),
    relativeStrength: length(field3D),
  };
}
