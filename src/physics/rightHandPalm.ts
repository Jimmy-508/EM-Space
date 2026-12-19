import {
  CardinalDir,
  CARDINAL_VECTORS,
  Vec3,
  angleBetweenDeg,
  cross,
  determinant3x3,
  dot,
  length,
  normalize,
  rotateAroundAxis,
  scale,
  vectorToCardinal,
} from './vec3';

/**
 * Right-Hand Open Palm Rule (Lorentz Magnetic Force on Current-Carrying Wire) — Unit 06
 *
 * Physics law:
 *   F = I * L * (u_I × B)
 *
 * Taiwanese 9th-grade Right-Hand Open Palm Rule:
 *   - Thumb (拇指)        -> Current direction I (u_I)
 *   - Four fingers (四指) -> Magnetic field direction B (u_B)
 *   - Palm push (掌心)    -> Force direction F (u_F = u_I × u_B)
 *
 * Right-handedness verification:
 *   Basis columns (u_I, u_B, u_F) satisfy det([u_I, u_B, u_F]) = +1 whenever u_I ⟂ u_B.
 */

export type MagnetOrientation = 'N_TOP_S_BOT' | 'S_TOP_N_BOT' | 'N_LEFT_S_RIGHT' | 'S_LEFT_N_RIGHT';

export interface PalmRuleState {
  switchClosed: boolean;
  /** Current polarity along the wire (+1 or -1) */
  currentSign: 1 | -1;
  /** Current magnitude (1 to 5) */
  currentAmp: number;
  /** U-magnet orientation: sets uniform B direction between poles (N -> S) */
  magnetOrientation: MagnetOrientation;
  /**
   * Wire angle in degrees relative to the magnetic field B (0° to 180°).
   * 90° => strictly perpendicular to B (maximum force, ideal for open-palm hand model).
   * 0° or 180° => parallel / antiparallel to B (force = 0).
   */
  wireAngleDeg: number;
}

export const DEFAULT_PALM_RULE_STATE: PalmRuleState = {
  switchClosed: true,
  currentSign: 1,
  currentAmp: 3,
  magnetOrientation: 'N_TOP_S_BOT',
  wireAngleDeg: 90,
};

export interface PalmRuleResult {
  /** Unit vector of magnetic field B (always N -> S between magnet poles) */
  bUnit: Vec3;
  /** Unit vector of wire axis (direction of +I) */
  wireAxisUnit: Vec3;
  /** Active current direction unit vector (zero when switch open) */
  iUnit: Vec3;
  /** Exact Lorentz force vector F = I * (iUnit × bUnit) */
  forceVec: Vec3;
  /** Unit direction of F (zero if force is zero) */
  fUnit: Vec3;
  /** Relative magnitude of force (0 when I=0 or parallel/antiparallel; max at 90°) */
  forceMagnitude: number;
  /** Normalized force ratio 0..1 relative to max at currentAmp */
  sinTheta: number;
  /** Angle between active current and B in degrees */
  angleIBDeg: number;
  /** True when I and B are nearly perpendicular and current is on (safe for 3D open-palm model) */
  isPerpendicularForHand: boolean;
  /** Orthonormal right-handed basis { thumb: u_I, fingers: u_B, palm: u_F } when perpendicular */
  handBasis: { thumb: Vec3; fingers: Vec3; palm: Vec3; determinant: number } | null;
  /** Cardinal directions (if aligned with principal axes) */
  cardinalI: CardinalDir | null;
  cardinalB: CardinalDir | null;
  cardinalF: CardinalDir | null;
}

export function getMagnetBUnit(orientation: MagnetOrientation): Vec3 {
  switch (orientation) {
    case 'N_TOP_S_BOT':
      return { x: 0, y: -1, z: 0 }; // N above, S below => B points DOWN (-Y)
    case 'S_TOP_N_BOT':
      return { x: 0, y: 1, z: 0 };  // S above, N below => B points UP (+Y)
    case 'N_LEFT_S_RIGHT':
      return { x: 1, y: 0, z: 0 };  // N left, S right => B points RIGHT (+X)
    case 'S_LEFT_N_RIGHT':
      return { x: -1, y: 0, z: 0 }; // S left, N right => B points LEFT (-X)
  }
}

/**
 * Computes wire unit vector and exact cross-product force for the U-magnet apparatus.
 *
 * Setup:
 * - When magnet poles are Top/Bottom (B along ±Y):
 *   At wireAngleDeg = 90°, wire lies along Z axis (+Z out of page when currentSign=+1),
 *   and rotating wireAngleDeg tilts the wire in the YZ plane so at 0° it aligns with +B and at 180° with -B!
 * - When magnet poles are Left/Right (B along ±X):
 *   At wireAngleDeg = 90°, wire lies along Z axis (+Z out of page when currentSign=+1),
 *   and rotating wireAngleDeg tilts the wire in the XZ plane so at 0° it aligns with +B and at 180° with -B!
 */
export function computePalmRule(state: PalmRuleState): PalmRuleResult {
  const bUnit = getMagnetBUnit(state.magnetOrientation);

  // Reference perpendicular axis when wireAngleDeg = 90° is +Z (out of screen toward viewer)
  const perpRef: Vec3 = { x: 0, y: 0, z: 1 };
  // Construct wire direction at angle `wireAngleDeg` from bUnit toward perpRef:
  // wireDir = cos(theta) * bUnit + sin(theta) * perpRef
  const rad = (state.wireAngleDeg * Math.PI) / 180;
  const rawWire = normalize({
    x: Math.cos(rad) * bUnit.x + Math.sin(rad) * perpRef.x,
    y: Math.cos(rad) * bUnit.y + Math.sin(rad) * perpRef.y,
    z: Math.cos(rad) * bUnit.z + Math.sin(rad) * perpRef.z,
  });

  const wireAxisUnit = state.currentSign === 1 ? rawWire : scale(rawWire, -1);

  if (!state.switchClosed || state.currentAmp <= 0) {
    return {
      bUnit,
      wireAxisUnit,
      iUnit: { x: 0, y: 0, z: 0 },
      forceVec: { x: 0, y: 0, z: 0 },
      fUnit: { x: 0, y: 0, z: 0 },
      forceMagnitude: 0,
      sinTheta: Math.abs(Math.sin(rad)),
      angleIBDeg: state.wireAngleDeg,
      isPerpendicularForHand: false,
      handBasis: null,
      cardinalI: null,
      cardinalB: vectorToCardinal(bUnit),
      cardinalF: null,
    };
  }

  const iUnit = wireAxisUnit;
  const iCrossB = cross(iUnit, bUnit);
  const sinTheta = length(iCrossB);
  const effectiveSin = sinTheta < 1e-4 ? 0 : sinTheta;
  const forceVec = effectiveSin === 0 ? { x: 0, y: 0, z: 0 } : scale(iCrossB, state.currentAmp);
  const fUnit = effectiveSin === 0 ? { x: 0, y: 0, z: 0 } : normalize(iCrossB);
  const angleIBDeg = angleBetweenDeg(iUnit, bUnit);

  const isPerpendicularForHand = effectiveSin >= 0.96;
  let handBasis: PalmRuleResult['handBasis'] = null;
  if (isPerpendicularForHand) {
    // Ensure strict orthonormal frame (thumb = iUnit, fingers = bUnit, palm = iUnit × bUnit)
    const uI = normalize(iUnit);
    const uF = normalize(cross(uI, bUnit));
    const uB = normalize(cross(uF, uI)); // strictly orthogonal to uI and uF
    handBasis = {
      thumb: uI,
      fingers: uB,
      palm: uF,
      determinant: determinant3x3(uI, uB, uF),
    };
  }

  return {
    bUnit,
    wireAxisUnit,
    iUnit,
    forceVec,
    fUnit,
    forceMagnitude: effectiveSin * state.currentAmp,
    sinTheta: effectiveSin,
    angleIBDeg,
    isPerpendicularForHand,
    handBasis,
    cardinalI: vectorToCardinal(iUnit),
    cardinalB: vectorToCardinal(bUnit),
    cardinalF: effectiveSin > 0 ? vectorToCardinal(fUnit) : null,
  };
}

/**
 * Direct vector cross product utility for any arbitrary I and B vectors.
 */
export function computeLorentzForce(iVec: Vec3, bVec: Vec3): Vec3 {
  return cross(iVec, bVec);
}

/**
 * 3-Direction Prediction Mode (mutually perpendicular, strictly unique answer).
 * Given any 2 mutually perpendicular cardinal directions among (I, B, F),
 * solves the unique 3rd cardinal direction satisfying F_hat = I_hat × B_hat.
 */
export type PalmTarget = 'F' | 'B' | 'I';

export interface PalmDrillQuestion {
  askFor: PalmTarget;
  dirI: CardinalDir;
  dirB: CardinalDir;
  dirF: CardinalDir;
  answer: CardinalDir;
  options: CardinalDir[];
}

const ALL_CARDINALS: CardinalDir[] = ['+x', '-x', '+y', '-y', '+z', '-z'];

export function solveUniquePerpendicularThird(
  known: { I?: CardinalDir; B?: CardinalDir; F?: CardinalDir }
): CardinalDir | null {
  if (known.I && known.B && !known.F) {
    const vI = CARDINAL_VECTORS[known.I];
    const vB = CARDINAL_VECTORS[known.B];
    if (Math.abs(dot(vI, vB)) > 0.01) return null;
    return vectorToCardinal(cross(vI, vB));
  }
  if (known.I && known.F && !known.B) {
    // Since I ⟂ B ⟂ F and F = I × B => B = F × I!
    const vI = CARDINAL_VECTORS[known.I];
    const vF = CARDINAL_VECTORS[known.F];
    if (Math.abs(dot(vI, vF)) > 0.01) return null;
    return vectorToCardinal(cross(vF, vI));
  }
  if (known.B && known.F && !known.I) {
    // Since F = I × B => I = B × F!
    const vB = CARDINAL_VECTORS[known.B];
    const vF = CARDINAL_VECTORS[known.F];
    if (Math.abs(dot(vB, vF)) > 0.01) return null;
    return vectorToCardinal(cross(vB, vF));
  }
  return null;
}

/** Returns all 24 valid mutually-perpendicular right-handed triples (I, B, F). */
export function getAllPerpendicularTriples(): {
  dirI: CardinalDir;
  dirB: CardinalDir;
  dirF: CardinalDir;
}[] {
  const triples: { dirI: CardinalDir; dirB: CardinalDir; dirF: CardinalDir }[] = [];
  for (const dirI of ALL_CARDINALS) {
    for (const dirB of ALL_CARDINALS) {
      const dirF = solveUniquePerpendicularThird({ I: dirI, B: dirB });
      if (dirF) {
        triples.push({ dirI, dirB, dirF });
      }
    }
  }
  return triples;
}

export function generatePalmDrill(askFor: PalmTarget, seedIndex: number): PalmDrillQuestion {
  const triples = getAllPerpendicularTriples();
  const triple = triples[((seedIndex % triples.length) + triples.length) % triples.length];
  const answer = askFor === 'F' ? triple.dirF : askFor === 'B' ? triple.dirB : triple.dirI;
  return {
    askFor,
    ...triple,
    answer,
    options: ALL_CARDINALS,
  };
}

/** Rotate vector helper re-export for 3D apparatus tilt */
export { rotateAroundAxis };
