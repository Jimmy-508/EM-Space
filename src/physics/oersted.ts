import { Vec3, add, cross, length, normalize } from './vec3';

/**
 * Oersted Experiment Physics Model
 * Coordinate system (right-handed, Three.js compatible):
 *   North (北) = -Z
 *   South (南) = +Z
 *   East  (東) = +X
 *   West  (西) = -X
 *   Up    (上) = +Y
 *   Down  (下) = -Y
 *
 * The long straight wire lies horizontally along the North-South axis (Z axis) at (x=0, y=0).
 */

export type WireCurrentDirNS = 'S_TO_N' | 'N_TO_S';
export type CompassVerticalPlacement = 'below' | 'above';

export interface OerstedState {
  switchClosed: boolean;
  /** Current direction along the N-S wire */
  currentDir: WireCurrentDirNS;
  /** Current magnitude in arbitrary lab units (0.5 to 5.0 A) */
  currentAmp: number;
  /** Compass placed directly below or above the wire */
  placement: CompassVerticalPlacement;
  /** Vertical distance between wire and compass needle in cm (1.0 to 6.0 cm) */
  distanceCm: number;
  /** Whether Earth's horizontal magnetic field (pointing North = -Z) is enabled */
  earthFieldEnabled: boolean;
}

export const DEFAULT_OERSTED_STATE: OerstedState = {
  switchClosed: false,
  currentDir: 'S_TO_N',
  currentAmp: 2.5,
  placement: 'below',
  distanceCm: 2.0,
  earthFieldEnabled: true,
};

export interface OerstedResult {
  /** Unit vector of current direction (zero if switch open) */
  currentVector: Vec3;
  /** Magnetic field vector produced by wire at compass location */
  wireField: Vec3;
  /** Earth's horizontal magnetic field vector (North = -Z) */
  earthField: Vec3;
  /** Net magnetic field at compass needle */
  netField: Vec3;
  /** Unit direction of compass N pole */
  needleDir: Vec3;
  /**
   * Deflection angle from geographic North (-Z) in degrees.
   * Positive = deflects East (+X); Negative = deflects West (-X); 0 = North (-Z).
   */
  deflectionFromNorthDeg: number;
  /** Qualitative deflection direction in Traditional Chinese */
  deflectionTextZh: string;
}

const EARTH_FIELD_MAG = 1.0;
// Calibrated so at I=2.5A, d=2.0cm, wireField ≈ 1.44 * earthField => ~55° deflection (clear visual response)
const WIRE_FIELD_K = 1.15;

export function computeOersted(state: OerstedState): OerstedResult {
  const earthField: Vec3 = state.earthFieldEnabled
    ? { x: 0, y: 0, z: -EARTH_FIELD_MAG }
    : { x: 0, y: 0, z: 0 };

  const currentUnit: Vec3 =
    state.currentDir === 'S_TO_N' ? { x: 0, y: 0, z: -1 } : { x: 0, y: 0, z: 1 };

  const activeCurrent = state.switchClosed ? state.currentAmp : 0;
  const currentVector: Vec3 = state.switchClosed
    ? currentUnit
    : { x: 0, y: 0, z: 0 };

  // Vector from wire to compass: below => -Y, above => +Y
  const rUnit: Vec3 =
    state.placement === 'below' ? { x: 0, y: -1, z: 0 } : { x: 0, y: 1, z: 0 };

  const dist = Math.max(0.5, state.distanceCm);
  const bWireMag = (WIRE_FIELD_K * activeCurrent) / dist;
  // Ampère's right-hand rule: B direction = I_hat × r_hat
  const bWireDir = cross(currentUnit, rUnit);
  const wireField: Vec3 = {
    x: bWireDir.x * bWireMag,
    y: bWireDir.y * bWireMag,
    z: bWireDir.z * bWireMag,
  };

  const netField = add(earthField, wireField);

  let needleDir: Vec3;
  if (length(netField) < 1e-6) {
    // No field at all (switch open + earth field disabled): stays pointing North
    needleDir = { x: 0, y: 0, z: -1 };
  } else {
    needleDir = normalize(netField);
  }

  // Angle measured from North (-Z) toward East (+X): atan2(x, -z)
  const deflectionFromNorthDeg =
    (Math.atan2(needleDir.x, -needleDir.z) * 180) / Math.PI;

  let deflectionTextZh = '指向正北（未偏轉）';
  if (Math.abs(deflectionFromNorthDeg) >= 1) {
    const absDeg = Math.round(Math.abs(deflectionFromNorthDeg));
    if (deflectionFromNorthDeg > 0) {
      deflectionTextZh = state.earthFieldEnabled
        ? `向東偏轉約 ${absDeg}°`
        : '指向正東（僅導線磁場）';
    } else {
      deflectionTextZh = state.earthFieldEnabled
        ? `向西偏轉約 ${absDeg}°`
        : '指向正西（僅導線磁場）';
    }
  } else if (!state.switchClosed && !state.earthFieldEnabled) {
    deflectionTextZh = '無磁場作用';
  }

  return {
    currentVector,
    wireField,
    earthField,
    netField,
    needleDir,
    deflectionFromNorthDeg,
    deflectionTextZh,
  };
}
