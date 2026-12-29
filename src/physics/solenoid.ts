import { Vec3, add, cross, length, normalize, scale, sub } from './vec3';

/**
 * Solenoid & Circular Coil Physics Model (Unit 04)
 *
 * The coil axis lies along the X axis (left end = -X, right end = +X).
 * Front of coil (facing viewer in default side view) is +Z; top is +Y; back is -Z; bottom is -Y.
 *
 * Winding geometry:
 *   We explicitly construct the 3D wire helix from Left (-L/2) to Right (+L/2):
 *   - For `windingStyle = 'over-front'`: moving from left to right, the wire goes UP the front (+Z)
 *     and DOWN the back (-Z) — Wait! Let's verify exact right-handed coordinates:
 *     In standard Three.js space (+X right, +Y up, +Z toward viewer):
 *     Parametrize a helix from x = -L/2 to +L/2 by angle phi in [0, turns * 2*pi]:
 *       x(phi) = -L/2 + (phi / (turns * 2*pi)) * L
 *       y(phi) = R * sin(phi)
 *       z(phi) = R * cos(phi)
 *     Let's check the tangent d(pos)/d(phi) at phi = 0 (front, z = +R, y = 0):
 *       dx > 0, dy = +R*cos(0) = +R (UP on the front face!), dz = 0.
 *     Now look from the LEFT end (-X) toward the coil (+X):
 *       In your view from -X looking toward +X: +Y is UP, +Z is to your RIGHT, -Z is to your LEFT!
 *       At front (+Z, right side of view), current moves UP (+Y).
 *       At top (+Y), current moves toward -Z (left side of view).
 *       That's COUNTER-CLOCKWISE (逆時針) when viewed from the LEFT end (-X)!
 *       By the right-hand rule: curl right fingers in the direction of increasing phi (front UP, back DOWN) ->
 *       RIGHT THUMB points to the LEFT (-X)!
 *     Let's verify mathematically with the magnetic dipole moment m = (1/2) * sum(r × dl):
 *       At phi = 0: r = (0, 0, R), dl = (0, +R dphi, 0).
 *       r × dl = (0, 0, R) × (0, R dphi, 0) = (-R^2 dphi, 0, 0) => strictly -X!
 *     AND let's check viewing from the RIGHT end (+X) looking toward -X:
 *       +Y is UP, +Z is to your LEFT, -Z is to your RIGHT!
 *       At front (+Z, left side of view), current moves UP (+Y) -> CLOCKWISE (順時針)!
 *       So when current flows Left-to-Right along this helix (`batteryPolarity === 1`):
 *         - Front wires carry current UPWARD (+Y)
 *         - Left end (-X) view: Counter-Clockwise (逆時針) => Left end is N pole!
 *         - Right end (+X) view: Clockwise (順時針) => Right end is S pole!
 *         - Internal B field points from S (+X) to N (-X), i.e. toward -X!
 *       And when `batteryPolarity === -1` (battery reversed, current flows Right-to-Left):
 *         - Front wires carry current DOWNWARD (-Y)
 *         - Right end (+X) view: Counter-Clockwise (逆時針) => Right end is N pole!
 *         - Left end (-X) view: Clockwise (順時針) => Left end is S pole!
 *         - Internal B field points from S (-X) to N (+X), i.e. toward +X!
 *
 * Every visual wire, battery terminal, current arrow, Biot-Savart magnetic field calculation,
 * compass needle, and N/S label is derived directly from this exact directed point array!
 */

export type CoilMode = 'single' | 'multi' | 'solenoid';

export interface SolenoidState {
  mode: CoilMode;
  switchClosed: boolean;
  /**
   * +1: Battery '+' connected to LEFT lead (current enters left, flows front-UP, exits right to '-')
   * -1: Battery '+' connected to RIGHT lead (current enters right, flows front-DOWN, exits left to '-')
   */
  batteryPolarity: 1 | -1;
  /** Number of turns (effective in multi / solenoid modes; single mode uses 1) */
  turns: number;
  currentAmp: number;
}

export const DEFAULT_SOLENOID_STATE: SolenoidState = {
  mode: 'solenoid',
  switchClosed: true,
  batteryPolarity: 1,
  turns: 7,
  currentAmp: 3,
};

export interface CoilGeometryParams {
  effectiveTurns: number;
  radius: number;
  length: number;
}

export function getCoilGeometryParams(state: SolenoidState): CoilGeometryParams {
  if (state.mode === 'single') {
    return { effectiveTurns: 1, radius: 1.25, length: 0.14 };
  }
  if (state.mode === 'multi') {
    const t = Math.max(2, Math.min(5, Math.round(state.turns)));
    return { effectiveTurns: t, radius: 1.15, length: 1.1 };
  }
  const t = Math.max(4, Math.min(12, Math.round(state.turns)));
  return { effectiveTurns: t, radius: 0.92, length: 3.0 };
}

/**
 * Generates ordered 3D points along the coil helix from Left lead to Right lead (in geometric order).
 * When `directed = true`, reverses the point order if `batteryPolarity === -1` so the array always
 * runs strictly from current entry (+) to current exit (-).
 */
export function generateCoilHelixPoints(
  state: SolenoidState,
  samplesPerTurn = 28,
  directed = true
): Vec3[] {
  const { effectiveTurns, radius, length: coilLen } = getCoilGeometryParams(state);
  const totalSamples = Math.max(24, effectiveTurns * samplesPerTurn);
  const pts: Vec3[] = [];

  for (let i = 0; i <= totalSamples; i++) {
    const u = i / totalSamples; // 0 -> 1
    // Start at bottom (-pi/2) so leads drop cleanly down to the battery below the coil!
    const phi = -Math.PI / 2 + u * effectiveTurns * Math.PI * 2;
    const x = -coilLen / 2 + u * coilLen;
    const y = radius * Math.sin(phi);
    const z = radius * Math.cos(phi);
    pts.push({ x, y, z });
  }

  if (directed && state.batteryPolarity === -1) {
    pts.reverse();
  }
  return pts;
}

/**
 * Generates the FULL closed circuit wire path (in current flow order from Battery '+' to Battery '-')
 * including leads connecting to the battery terminals at y = -2.2.
 */
export function generateFullCoilCircuitPath(state: SolenoidState): Vec3[] {
  const { radius, length: coilLen } = getCoilGeometryParams(state);
  const helix = generateCoilHelixPoints(state, 24, true);
  const leftX = -coilLen / 2;
  const rightX = coilLen / 2;
  const bottomY = -radius;
  const railY = -2.15;
  // Battery (createBattery3D, halfLen 0.55) physical reach from its centre:
  // the '+' nub spans 0.3975..0.5375 and the '-' body face sits at 0.39875.
  // Lead tips are embedded into the nub / body so the wire visibly plugs in
  // (both leads previously stopped at ±0.55, floating short of both ends).
  const batPlus = 0.5;
  const batMinus = 0.38;

  if (state.batteryPolarity === 1) {
    // Battery '+' on Left (-batPlus), '-' on Right (+batMinus)
    const leadIn: Vec3[] = [
      { x: -batPlus, y: railY, z: 0 },
      { x: leftX - 0.35, y: railY, z: 0 },
      { x: leftX - 0.35, y: bottomY - 0.25, z: 0 },
      { x: leftX, y: bottomY, z: 0 },
    ];
    const leadOut: Vec3[] = [
      { x: rightX, y: bottomY, z: 0 },
      { x: rightX + 0.35, y: bottomY - 0.25, z: 0 },
      { x: rightX + 0.35, y: railY, z: 0 },
      { x: batMinus, y: railY, z: 0 },
    ];
    return [...leadIn, ...helix, ...leadOut];
  } else {
    // Battery '+' on Right (+batPlus), '-' on Left (-batMinus)
    const leadIn: Vec3[] = [
      { x: batPlus, y: railY, z: 0 },
      { x: rightX + 0.35, y: railY, z: 0 },
      { x: rightX + 0.35, y: bottomY - 0.25, z: 0 },
      { x: rightX, y: bottomY, z: 0 },
    ];
    const leadOut: Vec3[] = [
      { x: leftX, y: bottomY, z: 0 },
      { x: leftX - 0.35, y: bottomY - 0.25, z: 0 },
      { x: leftX - 0.35, y: railY, z: 0 },
      { x: -batMinus, y: railY, z: 0 },
    ];
    return [...leadIn, ...helix, ...leadOut];
  }
}

/**
 * Computes exact Biot-Savart magnetic field at point `p` by summing directed coil segments.
 */
export function solenoidFieldAt(p: Vec3, state: SolenoidState): Vec3 {
  if (!state.switchClosed || state.currentAmp <= 0) {
    return { x: 0, y: 0, z: 0 };
  }

  const pts = generateCoilHelixPoints(state, 20, true);
  let bx = 0;
  let by = 0;
  let bz = 0;
  const softSq = 0.06;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const mid = {
      x: (a.x + b.x) * 0.5,
      y: (a.y + b.y) * 0.5,
      z: (a.z + b.z) * 0.5,
    };
    const dl = sub(b, a);
    const r = sub(p, mid);
    const r2 = r.x * r.x + r.y * r.y + r.z * r.z + softSq;
    const invR3 = 1 / (r2 * Math.sqrt(r2));
    const dlCrossR = cross(dl, r);
    bx += dlCrossR.x * invR3;
    by += dlCrossR.y * invR3;
    bz += dlCrossR.z * invR3;
  }

  const factor = state.currentAmp * 0.22;
  return { x: bx * factor, y: by * factor, z: bz * factor };
}

export interface SolenoidAnalysis {
  /** Unit vector of magnetic field inside coil center (points S -> N). Zero if off. */
  internalFieldDir: Vec3;
  /** Magnetic dipole moment computed directly from directed helix points */
  dipoleMoment: Vec3;
  /** Which end is N pole ('left' = -X, 'right' = +X, 'none' if off) */
  nPoleEnd: 'left' | 'right' | 'none';
  sPoleEnd: 'left' | 'right' | 'none';
  /** Current flow direction seen on the FRONT (+Z) side of the coil */
  frontCurrentDir: 'up' | 'down' | 'none';
  /** Current sense when viewing from LEFT (-X) end face toward coil */
  leftEndSense: 'CCW' | 'CW' | 'NONE';
  /** Current sense when viewing from RIGHT (+X) end face toward coil */
  rightEndSense: 'CCW' | 'CW' | 'NONE';
}

/**
 * Derives N/S poles, internal field direction, and end-face CW/CCW directly from the
 * actual 3D directed helix geometry (guaranteed 100% self-consistent).
 */
export function analyzeSolenoid(state: SolenoidState): SolenoidAnalysis {
  if (!state.switchClosed || state.currentAmp <= 0) {
    return {
      internalFieldDir: { x: 0, y: 0, z: 0 },
      dipoleMoment: { x: 0, y: 0, z: 0 },
      nPoleEnd: 'none',
      sPoleEnd: 'none',
      frontCurrentDir: 'none',
      leftEndSense: 'NONE',
      rightEndSense: 'NONE',
    };
  }

  const pts = generateCoilHelixPoints(state, 24, true);
  // Compute magnetic dipole moment m = (1/2) * I * sum(r_mid × dl)
  let m: Vec3 = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const mid = scale(add(a, b), 0.5);
    const dl = sub(b, a);
    m = add(m, cross(mid, dl));
  }
  m = scale(m, 0.5 * state.currentAmp);

  const centerB = solenoidFieldAt({ x: 0, y: 0, z: 0 }, state);
  const internalDir = normalize(centerB);

  // If internal B points toward -X, Left (-X) is N pole and Right (+X) is S pole.
  const nIsLeft = m.x < 0;

  return {
    internalFieldDir: internalDir,
    dipoleMoment: m,
    nPoleEnd: nIsLeft ? 'left' : 'right',
    sPoleEnd: nIsLeft ? 'right' : 'left',
    frontCurrentDir: nIsLeft ? 'up' : 'down',
    // Looking at an N pole end face, current MUST be CCW; looking at S pole, CW!
    leftEndSense: nIsLeft ? 'CCW' : 'CW',
    rightEndSense: nIsLeft ? 'CW' : 'CCW',
  };
}

/**
 * Generates closed 3D magnetic field loops for the coil/solenoid, strictly aligned with
 * the computed `internalFieldDir` (S -> N inside, N -> S outside).
 */
export function generateSolenoidFieldLoops(
  state: SolenoidState
): { points: Vec3[]; exteriorArrowIdx: number; interiorArrowIdx: number }[] {
  const analysis = analyzeSolenoid(state);
  if (analysis.nPoleEnd === 'none') return [];

  const { radius, length: coilLen } = getCoilGeometryParams(state);
  // dir = +1 if N is at +X, -1 if N is at -X
  const dir = analysis.nPoleEnd === 'right' ? 1 : -1;
  const halfL = Math.max(0.55, coilLen * 0.52);

  const loops: { points: Vec3[]; exteriorArrowIdx: number; interiorArrowIdx: number }[] = [];
  const rings =
    state.mode === 'single'
      ? [
          { innerR: radius * 0.25, bulge: 1.2 },
          { innerR: radius * 0.55, bulge: 1.85 },
        ]
      : [
          { innerR: radius * 0.24, bulge: 1.15 },
          { innerR: radius * 0.52, bulge: 1.9 },
        ];

  const azimuths = 6;
  for (const ring of rings) {
    for (let k = 0; k < azimuths; k++) {
      const phi = (k / azimuths) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      const pts: Vec3[] = [];
      const extSteps = 34;
      const intSteps = 14;

      // Exterior arc: exits N pole (+dir * halfL), loops outside to S pole (-dir * halfL)
      for (let i = 0; i <= extSteps; i++) {
        const t = i / extSteps;
        const theta = t * Math.PI;
        const x = dir * (halfL + 0.55 * Math.sin(theta * 2) * 0.35) * Math.cos(theta);
        const rOut = ring.innerR + ring.bulge * Math.pow(Math.sin(theta), 0.82) * 1.15;
        pts.push({
          x,
          y: rOut * cosP,
          z: rOut * sinP,
        });
      }

      // Interior straight return: S pole (-dir * halfL) -> N pole (+dir * halfL)
      for (let i = 1; i < intSteps; i++) {
        const t = i / intSteps;
        const x = dir * (-halfL + 2 * halfL * t);
        pts.push({
          x,
          y: ring.innerR * cosP,
          z: ring.innerR * sinP,
        });
      }

      loops.push({
        points: pts,
        exteriorArrowIdx: Math.floor(extSteps / 2),
        interiorArrowIdx: extSteps + Math.floor(intSteps / 2),
      });
    }
  }

  return loops;
}

export function solenoidCompassAt(
  p: Vec3,
  state: SolenoidState
): { dir: Vec3; strength: number } {
  const b = solenoidFieldAt(p, state);
  return {
    dir: normalize(b),
    strength: length(b),
  };
}
