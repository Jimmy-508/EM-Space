/**
 * 2-4 Electromagnetic Induction & Simple AC Generator Physics Engine (Unit 08)
 *
 * Strictly decoupled from React and Three.js.
 * Shared by 3D views, 2D views, controlled-variable comparisons, and Unit 09 Quiz Generator.
 */

export interface InductionLabState {
  /** Bar magnet center X position (range -4.5 to +4.5; coil normally near 0) */
  magnetX: number;
  /** Coil center X position (range -3.0 to +3.0; normally 0 unless moving coil) */
  coilX: number;
  /** Which object the user is dragging/moving */
  moveTarget: 'magnet' | 'coil';
  /** Magnet polarity: +1 => N pole on RIGHT (+X), S on LEFT (-X); -1 => S on RIGHT, N on LEFT */
  magnetPolarity: 1 | -1;
  /** Magnet relative strength (1 = weak, 2 = medium, 3 = strong) */
  magnetStrength: number;
  /** Coil turns within fixed coil length (10 to 60) */
  turns: number;
  /** Circuit closed (true) or open switch (false) */
  switchClosed: boolean;
  /** Speed multiplier for automated push/pull demo (1 to 4) */
  autoSpeed: number;
}

export const DEFAULT_INDUCTION_LAB_STATE: InductionLabState = {
  magnetX: -3.2,
  coilX: 0,
  moveTarget: 'magnet',
  magnetPolarity: 1,
  magnetStrength: 2,
  turns: 30,
  switchClosed: true,
  autoSpeed: 2,
};

const MAGNET_HALF_LEN = 1.15;
const COIL_EFF_RADIUS = 0.88;

/**
 * Analytical axial magnetic flux Φ(d) threading a coil from a finite bar magnet,
 * where `d = magnetX - coilX` is the relative position of magnet center to coil center.
 *
 * Properties:
 * - Symmetric peak at d = 0 (magnet centered inside coil), decaying smoothly as |d| grows.
 * - Proportional to magnetPolarity, magnetStrength, and coil turns N.
 * - Depends ONLY on relative position (magnetX - coilX), guaranteeing exact equivalence
 *   between moving the magnet and moving the coil!
 */
export function computeAxialMagneticFlux(
  magnetX: number,
  coilX: number,
  magnetPolarity: 1 | -1,
  magnetStrength: number,
  turns: number
): number {
  const d = magnetX - coilX;
  const r2 = COIL_EFF_RADIUS * COIL_EFF_RADIUS;
  const term1 = (d + MAGNET_HALF_LEN) / Math.sqrt((d + MAGNET_HALF_LEN) * (d + MAGNET_HALF_LEN) + r2);
  const term2 = (d - MAGNET_HALF_LEN) / Math.sqrt((d - MAGNET_HALF_LEN) * (d - MAGNET_HALF_LEN) + r2);
  const normalizedTurns = turns / 30;
  return magnetPolarity * magnetStrength * normalizedTurns * (term1 - term2);
}

/**
 * Analytical spatial derivative dΦ/dd of axial magnetic flux with respect to relative position d.
 */
export function computeFluxSpatialDerivative(
  magnetX: number,
  coilX: number,
  magnetPolarity: 1 | -1,
  magnetStrength: number,
  turns: number
): number {
  const d = magnetX - coilX;
  const r2 = COIL_EFF_RADIUS * COIL_EFF_RADIUS;
  const u1 = d + MAGNET_HALF_LEN;
  const u2 = d - MAGNET_HALF_LEN;
  const d1 = r2 / Math.pow(u1 * u1 + r2, 1.5);
  const d2 = r2 / Math.pow(u2 * u2 + r2, 1.5);
  const normalizedTurns = turns / 30;
  return magnetPolarity * magnetStrength * normalizedTurns * (d1 - d2);
}

export interface InductionReading {
  /** Magnetic flux through coil along +X (arbitrary teaching units) */
  flux: number;
  /** Rate of change of magnetic flux dΦ/dt */
  dFluxDt: number;
  /**
   * Signed relative induced current (-100 to +100 simulated scale; 0 when open circuit or zero flux change).
   * Sign convention matches the physical right-handed coil winding (front UP => B_ind along -X / Left end = N):
   * - `> 0`: Front wire current UP (left lead UP -> front UP -> back DOWN -> right lead DOWN -> G deflects right '+')
   * - `< 0`: Front wire current DOWN (right lead UP -> back UP -> front DOWN -> left lead DOWN -> G deflects left '−')
   */
  inducedCurrent: number;
  /** Authoritative front-of-coil induced current direction shared by 2D and 3D renderers */
  frontCurrentDir: 'up' | 'down' | 'none';
  /** Induced magnetic pole at the left end of the coil per Lenz's Law */
  coilLeftPole: 'N' | 'S' | 'none';
  /** Galvanometer needle deflection angle in degrees (-54° to +54°) */
  galvoAngleDeg: number;
  /** Qualitative direction text in Traditional Chinese */
  directionLabelZh: string;
}

/**
 * Computes instantaneous induced current from relative velocity `vRel = vMagnet - vCoil`
 * using Faraday-Lenz's law when the circuit is closed:
 * - Φ(d) is axial flux pointing RIGHT (+X).
 * - Induced field opposes flux change: B_ind,x ∝ -dΦ/dt.
 * - For our right-handed solenoid (left lead -> UP front -> DOWN back -> right lead),
 *   front current UP produces B_ind along -X (Left end = N pole).
 * - Therefore front-UP current is proportional to -B_ind,x ∝ +dΦ/dt.
 */
export function computeInductionFromVelocity(
  state: InductionLabState,
  vMagnet: number,
  vCoil = 0
): InductionReading {
  const flux = computeAxialMagneticFlux(
    state.magnetX,
    state.coilX,
    state.magnetPolarity,
    state.magnetStrength,
    state.turns
  );
  const vRel = vMagnet - vCoil;
  const dPhiDd = computeFluxSpatialDerivative(
    state.magnetX,
    state.coilX,
    state.magnetPolarity,
    state.magnetStrength,
    state.turns
  );
  const dFluxDt = dPhiDd * vRel;

  if (!state.switchClosed || Math.abs(dFluxDt) < 1e-4) {
    return {
      flux,
      dFluxDt: state.switchClosed ? 0 : dFluxDt,
      inducedCurrent: 0,
      frontCurrentDir: 'none',
      coilLeftPole: 'none',
      galvoAngleDeg: 0,
      directionLabelZh: !state.switchClosed
        ? '電路斷開：無感應電流（歸零）'
        : '磁場無變化：無感應電流（指針歸零）',
    };
  }

  // Lenz's law + right-hand coil chirality:
  // Increasing +X flux (dΦ/dt > 0) => B_ind along -X (Left end = N) => front wire current UP (+inducedCurrent).
  const rawCurrent = dFluxDt * 18.5;
  const inducedCurrent = Math.max(-100, Math.min(100, rawCurrent));
  const galvoAngleDeg = Math.max(-54, Math.min(54, (inducedCurrent / 100) * 54));
  const frontCurrentDir: 'up' | 'down' | 'none' =
    Math.abs(inducedCurrent) < 1.2 ? 'none' : inducedCurrent > 0 ? 'up' : 'down';
  const coilLeftPole: 'N' | 'S' | 'none' =
    frontCurrentDir === 'up' ? 'N' : frontCurrentDir === 'down' ? 'S' : 'none';

  const dirText =
    frontCurrentDir === 'none'
      ? '磁場變化極微：指針接近零'
      : frontCurrentDir === 'up'
        ? '檢流計向右偏轉（正面電流向上）'
        : '檢流計向左偏轉（正面電流向下）';

  return {
    flux,
    dFluxDt,
    inducedCurrent,
    frontCurrentDir,
    coilLeftPole,
    galvoAngleDeg,
    directionLabelZh: dirText,
  };
}

/**
 * Computes instantaneous induced current from actual finite position change over `dtSec`.
 * Guarantees real drag-driven response without canned animations!
 */
export function computeInductionFromStep(
  prevState: Pick<InductionLabState, 'magnetX' | 'coilX'>,
  currState: InductionLabState,
  dtSec: number
): InductionReading {
  const dt = Math.max(0.004, dtSec);
  const vMagnet = (currState.magnetX - prevState.magnetX) / dt;
  const vCoil = (currState.coilX - prevState.coilX) / dt;
  return computeInductionFromVelocity(currState, vMagnet, vCoil);
}

/* ===========================
 * B. Controlled-Variable Comparison Presets
 * =========================== */

export type InductionCompareId = 'speed' | 'turns' | 'strength';

export interface InductionCompareSide {
  label: string;
  speed: number;      // units/s
  turns: number;      // turns on same coil length
  strength: number;   // 1..3
}

export interface InductionComparePreset {
  id: InductionCompareId;
  title: string;
  controlledNote: string;
  left: InductionCompareSide;
  right: InductionCompareSide;
}

export const INDUCTION_COMPARISONS: InductionComparePreset[] = [
  {
    id: 'speed',
    title: '比較移動速度快慢',
    controlledNote: '控制變因：相同線圈匝數（30匝）、相同磁鐵強弱（中）',
    left: { label: 'A 組（慢速移入）', speed: 1.4, turns: 30, strength: 2 },
    right: { label: 'B 組（快速移入）', speed: 3.6, turns: 30, strength: 2 },
  },
  {
    id: 'turns',
    title: '比較線圈匝數多寡',
    controlledNote: '控制變因：相同移動速度、相同線圈長度與磁鐵強弱',
    left: { label: 'A 組（20 匝）', speed: 2.5, turns: 20, strength: 2 },
    right: { label: 'B 組（50 匝）', speed: 2.5, turns: 50, strength: 2 },
  },
  {
    id: 'strength',
    title: '比較磁鐵磁性強弱',
    controlledNote: '控制變因：相同移動速度、相同線圈匝數（30匝）',
    left: { label: 'A 組（較弱磁鐵）', speed: 2.5, turns: 30, strength: 1 },
    right: { label: 'B 組（較強磁鐵）', speed: 2.5, turns: 30, strength: 3 },
  },
];

/** Evaluates peak simulated relative current when magnet enters the coil edge (d = -1.15) */
export function evaluateComparePeak(side: InductionCompareSide): {
  peakCurrent: number;
  peakGalvoDeg: number;
} {
  const reading = computeInductionFromVelocity(
    {
      ...DEFAULT_INDUCTION_LAB_STATE,
      magnetX: -MAGNET_HALF_LEN,
      coilX: 0,
      magnetPolarity: 1,
      magnetStrength: side.strength,
      turns: side.turns,
      switchClosed: true,
    },
    side.speed,
    0
  );
  return {
    peakCurrent: Math.round(Math.abs(reading.inducedCurrent)),
    peakGalvoDeg: Math.round(Math.abs(reading.galvoAngleDeg)),
  };
}

/* ===========================
 * C. Simple AC Generator Physics Model (Two Complete Slip Rings)
 * =========================== */

export interface ACGeneratorState {
  running: boolean;
  /** +1 => CCW looking from front (+Z); -1 => CW */
  rotationDir: 1 | -1;
  /** Speed setting (1 = slow ~35°/s, 2 = medium ~70°/s, 3 = fast ~115°/s) */
  speedLevel: number;
  /** Slow-motion multiplier (1.0 normal, 0.3 slow) */
  slowMotion: boolean;
  /** Coil rotation angle in degrees [0, 360) */
  thetaDeg: number;
}

export const DEFAULT_AC_GENERATOR_STATE: ACGeneratorState = {
  running: true,
  rotationDir: 1,
  speedLevel: 2,
  slowMotion: false,
  thetaDeg: 0,
};

export interface ACGeneratorFrame {
  thetaDeg: number;
  /** Effective angular speed in deg/s (0 if stopped) */
  angularSpeedDegPerSec: number;
  /** Relative magnetic flux through coil (sin(theta)) */
  fluxNormalized: number;
  /** Signed relative AC induced current (-100..+100): proportional to omega * cos(theta) */
  inducedCurrent: number;
  /** Galvanometer needle angle (-54°..+54°) */
  galvoAngleDeg: number;
  /** Current direction in Arm A (+1 out of screen +Z, -1 into screen -Z, 0 zero) */
  armACurrentSign: 1 | -1 | 0;
  /** Current direction in Arm B (opposite to Arm A) */
  armBCurrentSign: 1 | -1 | 0;
  /** Phase description in Traditional Chinese */
  phaseLabelZh: string;
}

export function normalizeGenAngle(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function getGeneratorAngularSpeed(state: ACGeneratorState): number {
  if (!state.running) return 0;
  const baseDegPerSec = state.speedLevel === 1 ? 38 : state.speedLevel === 3 ? 112 : 70;
  const scale = state.slowMotion ? 0.32 : 1.0;
  return state.rotationDir * baseDegPerSec * scale;
}

/**
 * Evaluates instantaneous AC generator output at angle `thetaDeg` and angular velocity `omegaDegPerSec`.
 * - At θ = 0° / 180° (coil plane parallel to B): coil arms cut B lines perpendicularly => MAX |I|!
 * - At θ = 90° / 270° (coil plane perpendicular to B): dΦ/dt = 0 => I = 0 and current reverses!
 * - When shaft stops (omega = 0): I = 0!
 */
export function evaluateACGenerator(
  thetaDegInput: number,
  omegaDegPerSec: number
): ACGeneratorFrame {
  const thetaDeg = normalizeGenAngle(thetaDegInput);
  const rad = (thetaDeg * Math.PI) / 180;
  const fluxNormalized = Math.sin(rad);
  const cutFactor = Math.cos(rad);

  const rawI = (omegaDegPerSec / 112) * cutFactor * 100;
  const inducedCurrent = Math.abs(rawI) < 1.2 ? 0 : Math.max(-100, Math.min(100, rawI));
  const galvoAngleDeg = (inducedCurrent / 100) * 54;

  const armACurrentSign: 1 | -1 | 0 =
    inducedCurrent === 0 ? 0 : inducedCurrent > 0 ? 1 : -1;
  const armBCurrentSign: 1 | -1 | 0 =
    armACurrentSign === 0 ? 0 : armACurrentSign === 1 ? -1 : 1;

  let phaseLabelZh = '線圈靜止：穿過線圈的磁場不變，無感應電流';
  if (Math.abs(omegaDegPerSec) > 0.5) {
    if (inducedCurrent === 0) {
      phaseLabelZh = '線圈垂直磁場（90°／270°）：此瞬間電流為零並即將反轉方向';
    } else if (Math.abs(cutFactor) > 0.85) {
      phaseLabelZh = `線圈平行磁場切割最劇烈：感應電流達最大（${inducedCurrent > 0 ? '正向' : '反向'}）`;
    } else {
      phaseLabelZh = `雙集電環持續輸出交流電：目前為${inducedCurrent > 0 ? '正向' : '反向'}感應電流`;
    }
  }

  return {
    thetaDeg,
    angularSpeedDegPerSec: omegaDegPerSec,
    fluxNormalized,
    inducedCurrent,
    galvoAngleDeg,
    armACurrentSign,
    armBCurrentSign,
    phaseLabelZh,
  };
}

export function stepACGenerator(state: ACGeneratorState, dtSec: number): ACGeneratorState {
  if (!state.running) return state;
  const dt = Math.min(0.05, Math.max(0.001, dtSec));
  const omega = getGeneratorAngularSpeed(state);
  return {
    ...state,
    thetaDeg: normalizeGenAngle(state.thetaDeg + omega * dt),
  };
}
