import { Vec3, cross, normalize, scale } from './vec3';

/**
 * Simple Split-Ring Commutator DC Motor Physics Model (Unit 07)
 *
 * Coordinate system (right-handed):
 *   - Permanent magnets: N pole on Left (-X), S pole on Right (+X) => B points toward +X (1, 0, 0).
 *   - Rotation shaft axis: Z axis (front commutator at +Z, back of coil at -Z).
 *   - Coil angle `thetaDeg`:
 *       theta = 0°:   Arm A is at Left (-X, near N pole), Arm B is at Right (+X, near S pole).
 *       theta = 90°:  Arm A is at Top (+Y), Arm B is at Bottom (-Y) => commutator insulating gap!
 *       theta = 180°: Arm A is at Right (+X, near S pole), Arm B is at Left (-X, near N pole).
 *       theta = 270°: Arm A is at Bottom (-Y), Arm B is at Top (+Y) => commutator insulating gap!
 *   - Positive theta rotates the coil clockwise or counter-clockwise around +Z:
 *       Position of Arm A: (-R * cos(theta), +R * sin(theta), 0)
 *       Position of Arm B: (+R * cos(theta), -R * sin(theta), 0)
 *       Wait: check d(ArmA)/d(theta) at theta=0: (0, +R, 0) => Arm A moves UP (+Y)!
 *       And Arm B at (+R, 0, 0) moves DOWN (-Y)!
 *       So increasing theta corresponds to CLOCKWISE rotation when viewed from the front (+Z)!
 *
 * Commutator & Brushes:
 *   - Stationary Left brush sits at -X, Right brush sits at +X.
 *   - When `batteryPolarity === 1`: Left brush is '+', Right brush is '-'.
 *     - Whichever split-ring half touches the Left brush (-X) receives current flowing INTO the coil (-Z)!
 *     - Let's verify force with Right-Hand Open Palm (F = I × B):
 *       Left arm carries current INTO page (-Z = (0, 0, -1)).
 *       Magnetic field B points RIGHT (+X = (1, 0, 0)).
 *       F_left = I × B = (0, 0, -1) × (1, 0, 0) = (0, -1, 0) => DOWNWARD (-Y)!
 *       Right arm carries current OUT of page (+Z = (0, 0, +1)).
 *       F_right = I × B = (0, 0, +1) × (1, 0, 0) = (0, +1, 0) => UPWARD (+Y)!
 *       Left arm pushed DOWN, Right arm pushed UP => COUNTER-CLOCKWISE rotation (theta decreasing)!
 *     - Now let's check after a 180° turn (Arm A is now on the Right, Arm B on the Left):
 *       Now Arm B's half-ring touches the Left '+' brush, so Arm B carries -Z and gets pushed DOWN!
 *       Arm A's half-ring touches the Right '-' brush, so Arm A carries +Z and gets pushed UP!
 *       Torque continues in the EXACT SAME direction (CCW)!
 *     - When `batteryPolarity === -1`: Left brush is '-', Right brush is '+':
 *       Left arm carries +Z => F_left = (0,0,1) × (1,0,0) = +Y (UPWARD)!
 *       Right arm carries -Z => F_right = (0,0,-1) × (1,0,0) = -Y (DOWNWARD)!
 *       Motor rotates CLOCKWISE (theta increasing)!
 *     - Near theta = 90° and 270° (within ±GAP_HALF_DEG of vertical):
 *       Brushes align with the insulating gap between the two split-ring halves =>
 *       Circuit is briefly OPEN (I = 0, F = 0), and inertia carries the coil smoothly past vertical!
 */

export interface DCMotorState {
  running: boolean;
  /** +1: Left brush '+' / Right brush '-' (CCW); -1: Left brush '-' / Right brush '+' (CW) */
  batteryPolarity: 1 | -1;
  /** Coil angle in degrees [0, 360) */
  thetaDeg: number;
  /** Angular velocity in deg/s (positive = CW in front view, negative = CCW) */
  angularVelocityDegPerSec: number;
  /** Slow-motion multiplier (1.0 normal, 0.25 slow) */
  speedScale: number;
}

export const DEFAULT_DC_MOTOR_STATE: DCMotorState = {
  running: true,
  batteryPolarity: 1,
  thetaDeg: 20,
  angularVelocityDegPerSec: -140,
  speedScale: 1.0,
};

export const COMMUTATOR_GAP_HALF_DEG = 8;

export interface DCMotorFrame {
  thetaDeg: number;
  bUnit: Vec3;
  /** True when the brushes sit over the insulating split-ring gap */
  inCommutatorGap: boolean;
  /** Position unit vectors of Arm A (red-marked) and Arm B (teal-marked) in XY plane */
  armAPos: Vec3;
  armBPos: Vec3;
  /** Current direction vector in Arm A and Arm B (zero during gap or when power off) */
  armACurrent: Vec3;
  armBCurrent: Vec3;
  /** Lorentz force vector on Arm A and Arm B */
  armAForce: Vec3;
  armBForce: Vec3;
  /** Signed rotational torque in theta-increasing (CW) sense: >0 CW, <0 CCW, 0 in gap */
  torqueCW: number;
  /** Which brush Arm A's commutator half is currently contacting */
  armABrushContact: 'left' | 'right' | 'gap';
  /** Human-readable phase description in Traditional Chinese */
  phaseLabelZh: string;
  /** Expected steady rotation direction */
  rotationDirZh: '逆時針旋轉' | '順時針旋轉';
}

export function normalizeAngle360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function evaluateDCMotor(
  thetaDegInput: number,
  batteryPolarity: 1 | -1,
  powerOn = true
): DCMotorFrame {
  const thetaDeg = normalizeAngle360(thetaDegInput);
  const rad = (thetaDeg * Math.PI) / 180;
  const bUnit: Vec3 = { x: 1, y: 0, z: 0 };

  // Arm A starts on Left (-X) at theta=0, rises to +Y at theta=90, Right (+X) at 180, Bottom (-Y) at 270
  const armAPos: Vec3 = { x: -Math.cos(rad), y: Math.sin(rad), z: 0 };
  const armBPos: Vec3 = { x: Math.cos(rad), y: -Math.sin(rad), z: 0 };

  const distTo90 = Math.abs(thetaDeg - 90);
  const distTo270 = Math.abs(thetaDeg - 270);
  const inCommutatorGap =
    distTo90 <= COMMUTATOR_GAP_HALF_DEG || distTo270 <= COMMUTATOR_GAP_HALF_DEG;

  const armAOnLeft = Math.cos(rad) > 0;
  const armABrushContact: 'left' | 'right' | 'gap' = inCommutatorGap
    ? 'gap'
    : armAOnLeft
      ? 'left'
      : 'right';

  const rotationDirZh: '逆時針旋轉' | '順時針旋轉' =
    batteryPolarity === 1 ? '逆時針旋轉' : '順時針旋轉';

  if (!powerOn || inCommutatorGap) {
    return {
      thetaDeg,
      bUnit,
      inCommutatorGap,
      armAPos,
      armBPos,
      armACurrent: { x: 0, y: 0, z: 0 },
      armBCurrent: { x: 0, y: 0, z: 0 },
      armAForce: { x: 0, y: 0, z: 0 },
      armBForce: { x: 0, y: 0, z: 0 },
      torqueCW: 0,
      armABrushContact,
      phaseLabelZh: !powerOn
        ? '電源已關閉（無電流）'
        : '換向器縫隙：短暫斷路，靠慣性越過平衡位置',
      rotationDirZh,
    };
  }

  // Whichever arm is currently on the LEFT (-X) connects to Left brush:
  // batteryPolarity = +1 => Left brush is '+' => current flows INTO screen (-Z) on Left arm!
  // batteryPolarity = -1 => Left brush is '-' => current flows OUT of screen (+Z) on Left arm!
  const leftSideCurrentZ = -batteryPolarity; // -1 for polarity +1, +1 for polarity -1
  const armACurrentZ = armAOnLeft ? leftSideCurrentZ : -leftSideCurrentZ;
  const armBCurrentZ = -armACurrentZ;

  const armACurrent: Vec3 = { x: 0, y: 0, z: armACurrentZ };
  const armBCurrent: Vec3 = { x: 0, y: 0, z: armBCurrentZ };

  // Exact Lorentz force F = I × B
  const armAForce = cross(armACurrent, bUnit);
  const armBForce = cross(armBCurrent, bUnit);

  // Tangent unit vector in +theta (CW) direction at Arm A: d(-cos, sin)/dtheta = (sin, cos, 0)
  const tangentA: Vec3 = normalize({ x: Math.sin(rad), y: Math.cos(rad), z: 0 });
  const tangentB: Vec3 = scale(tangentA, -1);

  const torqueA = armAForce.x * tangentA.x + armAForce.y * tangentA.y;
  const torqueB = armBForce.x * tangentB.x + armBForce.y * tangentB.y;
  const torqueCW = torqueA + torqueB; // = -2 * batteryPolarity * |cos(theta)|

  const phaseLabelZh = armAOnLeft
    ? `線圈紅邊在左側（靠 N 極），受力${armAForce.y > 0 ? '向上' : '向下'}`
    : `換向完成！線圈紅邊轉至右側（靠 S 極），電流反向、受力${armAForce.y > 0 ? '向上' : '向下'}`;

  return {
    thetaDeg,
    bUnit,
    inCommutatorGap,
    armAPos,
    armBPos,
    armACurrent,
    armBCurrent,
    armAForce,
    armBForce,
    torqueCW,
    armABrushContact,
    phaseLabelZh,
    rotationDirZh,
  };
}

/**
 * Advances DC motor angle with realistic rotational inertia so it coasts smoothly
 * through the commutator gap (90° and 270°) and responds naturally when battery reverses!
 */
export function stepDCMotor(state: DCMotorState, dtSec: number): DCMotorState {
  if (!state.running) return state;

  const dt = Math.min(0.05, Math.max(0.001, dtSec)) * state.speedScale;
  const frame = evaluateDCMotor(state.thetaDeg, state.batteryPolarity, true);

  // Torque drives angular acceleration; light damping sets steady speed (~160 deg/s)
  const torqueGain = 260;
  const damping = 2.1;
  // Minimum slight magnetic-kick nudge only if completely stalled inside the exact dead zone
  let alpha = frame.torqueCW * torqueGain - damping * state.angularVelocityDegPerSec;
  if (frame.inCommutatorGap && Math.abs(state.angularVelocityDegPerSec) < 25) {
    alpha += -state.batteryPolarity * 110;
  }

  let nextVel = state.angularVelocityDegPerSec + alpha * dt;
  nextVel = Math.max(-220, Math.min(220, nextVel));
  const nextTheta = normalizeAngle360(state.thetaDeg + nextVel * dt);

  return {
    ...state,
    thetaDeg: nextTheta,
    angularVelocityDegPerSec: nextVel,
  };
}
