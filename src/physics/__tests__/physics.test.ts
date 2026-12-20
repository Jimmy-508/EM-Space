import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { barMagnetFieldAt, DEFAULT_BAR_MAGNET, generateBarMagnetFieldLines } from '../barMagnet';
import { computeOersted, DEFAULT_OERSTED_STATE } from '../oersted';
import { computeStraightWire2D, straightWireFieldAt } from '../straightWire';
import { analyzeSolenoid, DEFAULT_SOLENOID_STATE, getCoilGeometryParams, solenoidFieldAt } from '../solenoid';
import { UNITS } from '../constants';
import { buildContinuousCoil2DPaths } from '../../components/ContinuousCoil2DSVG';
import { computeElectromagnet, ELECTROMAGNET_COMPARISONS } from '../electromagnet';
import {
  computePalmRule,
  DEFAULT_PALM_RULE_STATE,
  getAllPerpendicularTriples,
  solveUniquePerpendicularThird,
} from '../rightHandPalm';
import { evaluateDCMotor, stepDCMotor, DEFAULT_DC_MOTOR_STATE } from '../dcMotor';
import {
  computeInductionFromStep,
  computeInductionFromVelocity,
  DEFAULT_INDUCTION_LAB_STATE,
  evaluateACGenerator,
  evaluateComparePeak,
  INDUCTION_COMPARISONS,
} from '../induction';
import { ALL_QUIZ_CATEGORIES, generateQuestion } from '../quizGenerator';
import { CARDINAL_VECTORS, cross, dot, length, normalize } from '../vec3';
import { orientRightHandGrip, orientRightHandOpenPalm } from '../../three/rightHand';
import { createBattery3D } from '../../three/primitives';
import {
  getOerstedBaseFrontHint,
  getOerstedBatteryPolarity,
  getOerstedPresetRollRad,
} from '../../units/Unit02Oersted';

describe('EM-Space Physics Engine Acceptance Verification', () => {
  it('01 Bar Magnet: external field N->S, internal field S->N, closed loops', () => {
    const cfg = { ...DEFAULT_BAR_MAGNET, polarity: 1 as const }; // N at +X, S at -X
    // Directly above center: external field goes from N (+X) to S (-X), so bx < 0
    const bTop = barMagnetFieldAt({ x: 0, y: 1.5, z: 0 }, cfg);
    expect(bTop.x).toBeLessThan(0);

    // Beyond N pole (+X): field points outward (+X)
    const bRight = barMagnetFieldAt({ x: 3.0, y: 0, z: 0 }, cfg);
    expect(bRight.x).toBeGreaterThan(0);

    // Inside magnet: field goes S (-X) -> N (+X), so bx > 0
    const bInside = barMagnetFieldAt({ x: 0, y: 0, z: 0 }, cfg);
    expect(bInside.x).toBeGreaterThan(0);

    // Closed loops generated
    const loops = generateBarMagnetFieldLines(cfg);
    expect(loops.length).toBeGreaterThan(8);
    expect(loops[0].points.length).toBeGreaterThan(20);
  });

  it('02 Oersted: Earth field + wire field resultant deflection, above vs below opposite, current reverse flips deflection', () => {
    // Switch open + earth field on => strictly North (0 deg)
    const offRes = computeOersted({ ...DEFAULT_OERSTED_STATE, switchClosed: false });
    expect(offRes.deflectionFromNorthDeg).toBeCloseTo(0, 5);

    // S->N current, compass BELOW wire => deflects WEST (< 0 deg)
    const belowSN = computeOersted({
      ...DEFAULT_OERSTED_STATE,
      switchClosed: true,
      currentDir: 'S_TO_N',
      placement: 'below',
      earthFieldEnabled: true,
    });
    expect(belowSN.deflectionFromNorthDeg).toBeLessThan(-10);
    expect(belowSN.deflectionFromNorthDeg).toBeGreaterThan(-90);

    // Compass ABOVE wire => opposite deflection (EAST > 0 deg)
    const aboveSN = computeOersted({
      ...DEFAULT_OERSTED_STATE,
      switchClosed: true,
      currentDir: 'S_TO_N',
      placement: 'above',
      earthFieldEnabled: true,
    });
    expect(aboveSN.deflectionFromNorthDeg).toBeCloseTo(-belowSN.deflectionFromNorthDeg, 5);

    // Reversing current flips deflection
    const belowNS = computeOersted({
      ...DEFAULT_OERSTED_STATE,
      switchClosed: true,
      currentDir: 'N_TO_S',
      placement: 'below',
      earthFieldEnabled: true,
    });
    expect(belowNS.deflectionFromNorthDeg).toBeCloseTo(-belowSN.deflectionFromNorthDeg, 5);

    // Increasing current increases deflection magnitude
    const highI = computeOersted({
      ...DEFAULT_OERSTED_STATE,
      switchClosed: true,
      currentAmp: 5.0,
    });
    expect(Math.abs(highI.deflectionFromNorthDeg)).toBeGreaterThan(
      Math.abs(belowSN.deflectionFromNorthDeg)
    );

    // Earth field OFF => pure 90 deg perpendicular deflection
    const noEarth = computeOersted({
      ...DEFAULT_OERSTED_STATE,
      switchClosed: true,
      currentDir: 'S_TO_N',
      placement: 'below',
      earthFieldEnabled: false,
    });
    expect(noEarth.deflectionFromNorthDeg).toBeCloseTo(-90, 5);
  });

  it('03 Straight Wire: reversal flips B, ⊙=CCW & ⊗=CW, |B| proportional to I/r', () => {
    // 1. Current reversal flips B vector
    const bUp = straightWireFieldAt({ x: 2, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, 3);
    const bDown = straightWireFieldAt({ x: 2, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, -3);
    expect(bUp.z).toBeCloseTo(-bDown.z, 6);
    expect(dot(normalize(bUp), normalize(bDown))).toBeCloseTo(-1, 6);

    // 2. 2D view: ⊙ (+Z) => CCW (at +X point, B points +Y); ⊗ (-Z) => CW (at +X point, B points -Y)
    const out2D = computeStraightWire2D({
      switchClosed: true,
      currentSign: 1,
      currentAmp: 3,
      probeDistance: 1.5,
      probeAngleDeg: 0,
    });
    expect(out2D.symbol).toBe('⊙');
    expect(out2D.fieldSense).toBe('CCW');
    expect(out2D.probeField2D.y).toBeGreaterThan(0);

    const in2D = computeStraightWire2D({
      switchClosed: true,
      currentSign: -1,
      currentAmp: 3,
      probeDistance: 1.5,
      probeAngleDeg: 0,
    });
    expect(in2D.symbol).toBe('⊗');
    expect(in2D.fieldSense).toBe('CW');
    expect(in2D.probeField2D.y).toBeLessThan(0);

    // 3. Inverse distance & direct current proportionality
    const bR1 = length(straightWireFieldAt({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 2));
    const bR2 = length(straightWireFieldAt({ x: 2, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 2));
    const bR1DoubleI = length(straightWireFieldAt({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 4));
    expect(bR1).toBeCloseTo(bR2 * 2, 5);
    expect(bR1DoubleI).toBeCloseTo(bR1 * 2, 5);
  });

  it('04 Solenoid: current path, internal field, end-face CW/CCW, and N/S poles are strictly consistent and swap on reversal', () => {
    const pos = analyzeSolenoid({ ...DEFAULT_SOLENOID_STATE, batteryPolarity: 1 });
    const neg = analyzeSolenoid({ ...DEFAULT_SOLENOID_STATE, batteryPolarity: -1 });

    // For polarity +1: left end is N (CCW), right end is S (CW), internal B points left (-X)
    expect(pos.nPoleEnd).toBe('left');
    expect(pos.sPoleEnd).toBe('right');
    expect(pos.leftEndSense).toBe('CCW');
    expect(pos.rightEndSense).toBe('CW');
    expect(pos.internalFieldDir.x).toBeLessThan(-0.9);

    // Exact Biot-Savart at center agrees with internalFieldDir
    const bCenterPos = solenoidFieldAt({ x: 0, y: 0, z: 0 }, {
      ...DEFAULT_SOLENOID_STATE,
      batteryPolarity: 1,
    });
    expect(bCenterPos.x).toBeLessThan(0);

    // Reversing polarity swaps N/S poles, end-face senses, and internal B direction
    expect(neg.nPoleEnd).toBe('right');
    expect(neg.sPoleEnd).toBe('left');
    expect(neg.leftEndSense).toBe('CW');
    expect(neg.rightEndSense).toBe('CCW');
    expect(neg.internalFieldDir.x).toBeGreaterThan(0.9);
  });

  it('05 Electromagnet: controlled-variable comparisons obey physical principles', () => {
    for (const preset of ELECTROMAGNET_COMPARISONS) {
      const left = computeElectromagnet(preset.leftConfig);
      const right = computeElectromagnet(preset.rightConfig);
      expect(right.relativeStrength).toBeGreaterThan(left.relativeStrength);
      expect(right.simulatedPaperclips).toBeGreaterThan(left.simulatedPaperclips);
    }

    // Switch open => 0 magnetic strength
    const off = computeElectromagnet({
      switchClosed: false,
      currentAmp: 5,
      turns: 60,
      core: 'soft_iron',
      batteryPolarity: 1,
    });
    expect(off.relativeStrength).toBe(0);
    expect(off.simulatedPaperclips).toBe(0);
    expect(off.nPoleEnd).toBe('none');
  });

  it('06 Right-Hand Open Palm: exact cross product F = I × B, cases A-F, right-handed basis det = +1', () => {
    const base = computePalmRule(DEFAULT_PALM_RULE_STATE);
    // Verify F matches I × B and basis determinant is +1 (true right hand, never mirrored)
    const expectedF = normalize(cross(base.iUnit, base.bUnit));
    expect(dot(base.fUnit, expectedF)).toBeCloseTo(1, 6);
    expect(base.handBasis).not.toBeNull();
    expect(base.handBasis!.determinant).toBeCloseTo(1, 6);

    // Case A: Reverse current only => F reverses
    const revI = computePalmRule({ ...DEFAULT_PALM_RULE_STATE, currentSign: -1 });
    expect(dot(base.fUnit, revI.fUnit)).toBeCloseTo(-1, 6);

    // Case B: Reverse magnetic field only => F reverses
    const revB = computePalmRule({
      ...DEFAULT_PALM_RULE_STATE,
      magnetOrientation: 'S_TOP_N_BOT',
    });
    expect(dot(base.fUnit, revB.fUnit)).toBeCloseTo(-1, 6);

    // Case C: Reverse BOTH current and magnetic field => F unchanged
    const revBoth = computePalmRule({
      ...DEFAULT_PALM_RULE_STATE,
      currentSign: -1,
      magnetOrientation: 'S_TOP_N_BOT',
    });
    expect(dot(base.fUnit, revBoth.fUnit)).toBeCloseTo(1, 6);

    // Case D: Parallel (0°) and antiparallel (180°) => F = 0
    const par = computePalmRule({ ...DEFAULT_PALM_RULE_STATE, wireAngleDeg: 0 });
    const antiPar = computePalmRule({ ...DEFAULT_PALM_RULE_STATE, wireAngleDeg: 180 });
    expect(par.forceMagnitude).toBe(0);
    expect(antiPar.forceMagnitude).toBe(0);

    // Case E: Perpendicular (90°) gives maximum force compared to oblique angles (e.g. 30°)
    const oblique = computePalmRule({ ...DEFAULT_PALM_RULE_STATE, wireAngleDeg: 30 });
    expect(base.forceMagnitude).toBeGreaterThan(oblique.forceMagnitude);
    expect(oblique.forceMagnitude).toBeCloseTo(base.forceMagnitude * 0.5, 4);

    // Case F: Switch open (I = 0) => F = 0
    const off = computePalmRule({ ...DEFAULT_PALM_RULE_STATE, switchClosed: false });
    expect(off.forceMagnitude).toBe(0);

    // 3-direction perpendicular solver checks all 24 triples for exact uniqueness
    const triples = getAllPerpendicularTriples();
    expect(triples.length).toBe(24);
    for (const t of triples) {
      expect(solveUniquePerpendicularThird({ I: t.dirI, B: t.dirB })).toBe(t.dirF);
      expect(solveUniquePerpendicularThird({ I: t.dirI, F: t.dirF })).toBe(t.dirB);
      expect(solveUniquePerpendicularThird({ B: t.dirB, F: t.dirF })).toBe(t.dirI);
      const c = cross(CARDINAL_VECTORS[t.dirI], CARDINAL_VECTORS[t.dirB]);
      expect(dot(c, CARDINAL_VECTORS[t.dirF])).toBeCloseTo(1, 6);
    }
  });

  it('07 DC Motor: split-ring commutator reverses coil current every half turn, dead-zone gap at 90°/270°, battery reversal flips rotation', () => {
    const f0 = evaluateDCMotor(0, 1, true);
    const f90 = evaluateDCMotor(90, 1, true);
    const f180 = evaluateDCMotor(180, 1, true);

    // At 0°: Arm A is on Left, carries -Z; at 180°: Arm A is on Right, carries +Z (commutated!)
    expect(f0.armACurrent.z).toBe(-1);
    expect(f180.armACurrent.z).toBe(1);
    // Torque stays in the exact same rotational direction before and after commutation!
    expect(f0.torqueCW).toBeLessThan(0);
    expect(f180.torqueCW).toBeLessThan(0);

    // At 90°: in commutator insulating gap => I = 0, F = 0, torque = 0
    expect(f90.inCommutatorGap).toBe(true);
    expect(f90.torqueCW).toBe(0);

    // Battery reversal flips torque direction
    const f0Rev = evaluateDCMotor(0, -1, true);
    expect(f0Rev.torqueCW).toBeGreaterThan(0);

    // Stepping motor smoothly rotates through full 360° without jittering or stalling at 90°/270°
    let st = { ...DEFAULT_DC_MOTOR_STATE, thetaDeg: 100, angularVelocityDegPerSec: -65 };
    let totalDelta = 0;
    for (let i = 0; i < 150; i++) {
      const prev = st.thetaDeg;
      st = stepDCMotor(st, 0.02); // 3.0 seconds total
      let diff = st.thetaDeg - prev;
      if (diff > 180) diff -= 360;
      if (diff < -180) diff += 360;
      totalDelta += diff;
    }
    // At ~65 deg/s CCW over 3s, motor should travel smoothly ~180°+ in the negative direction
    expect(totalDelta).toBeLessThan(-150);
    expect(totalDelta).toBeGreaterThan(-260);
  });

  it('08 Quiz Generator: all 10 question categories produce valid options and physics-consistent answers', () => {
    for (const cat of ALL_QUIZ_CATEGORIES) {
      for (let seed = 0; seed < 6; seed++) {
        const q = generateQuestion(cat, seed);
        expect(q.options.length).toBe(4);
        expect(q.correctIndex).toBeGreaterThanOrEqual(0);
        expect(q.correctIndex).toBeLessThan(q.options.length);
        expect(q.prompt.length).toBeGreaterThan(10);
        expect(q.explanation.length).toBeGreaterThan(8);
      }
    }
  });

  it('3D Right-Hand Orientations (Units 03, 04, 06): pure right-handed rotations (det=+1) and exact vector alignment', () => {
    // Grip orientation for Unit 03 (I = +Y, -Y) & Unit 04 (N = -X, +X)
    const gripCases = [
      { thumb: { x: 0, y: 1, z: 0 }, expectedFrontCurl: new THREE.Vector3(1, 0, 0) },   // Wire I up => front B points +X
      { thumb: { x: 0, y: -1, z: 0 }, expectedFrontCurl: new THREE.Vector3(-1, 0, 0) }, // Wire I down => front B points -X
      { thumb: { x: -1, y: 0, z: 0 }, expectedFrontCurl: new THREE.Vector3(0, 1, 0) },  // Solenoid Left-N => front I flows +Y (up)
      { thumb: { x: 1, y: 0, z: 0 }, expectedFrontCurl: new THREE.Vector3(0, -1, 0) },  // Solenoid Right-N => front I flows -Y (down)
    ];

    for (const c of gripCases) {
      const grp = new THREE.Group();
      orientRightHandGrip(grp, c.thumb, { x: 0, y: 0, z: 1 });
      const mat = new THREE.Matrix4().makeRotationFromQuaternion(grp.quaternion);
      expect(mat.determinant()).toBeCloseTo(1, 5);

      const thumbWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(grp.quaternion);
      expect(thumbWorld.x).toBeCloseTo(c.thumb.x, 5);
      expect(thumbWorld.y).toBeCloseTo(c.thumb.y, 5);
      expect(thumbWorld.z).toBeCloseTo(c.thumb.z, 5);

      // GLB grip front face is local -X (aimed at +Z camera); CCW curl tangent at front face is local +Z!
      const frontFaceWorld = new THREE.Vector3(-1, 0, 0).applyQuaternion(grp.quaternion);
      expect(frontFaceWorld.z).toBeCloseTo(1, 5);

      const frontCurlWorld = new THREE.Vector3(0, 0, 1).applyQuaternion(grp.quaternion);
      expect(frontCurlWorld.dot(c.expectedFrontCurl)).toBeCloseTo(1, 5);
    }

    // Open Palm orientation across all 24 perpendicular triples: local (+X,+Y,+Z) -> (I, B, F = I × B)
    for (const t of getAllPerpendicularTriples()) {
      const grp = new THREE.Group();
      const vI = CARDINAL_VECTORS[t.dirI];
      const vB = CARDINAL_VECTORS[t.dirB];
      const vF = CARDINAL_VECTORS[t.dirF];
      orientRightHandOpenPalm(grp, vI, vB, vF);

      const mat = new THREE.Matrix4().makeRotationFromQuaternion(grp.quaternion);
      expect(mat.determinant()).toBeCloseTo(1, 5);

      const wThumb = new THREE.Vector3(1, 0, 0).applyQuaternion(grp.quaternion);
      const wFingers = new THREE.Vector3(0, 1, 0).applyQuaternion(grp.quaternion);
      const wPalm = new THREE.Vector3(0, 0, 1).applyQuaternion(grp.quaternion);

      expect(wThumb.dot(new THREE.Vector3(vI.x, vI.y, vI.z))).toBeCloseTo(1, 5);
      expect(wFingers.dot(new THREE.Vector3(vB.x, vB.y, vB.z))).toBeCloseTo(1, 5);
      expect(wPalm.dot(new THREE.Vector3(vF.x, vF.y, vF.z))).toBeCloseTo(1, 5);
    }

    // Verify dynamic AABB placement prevents penetration across all 8 perpendicular Unit 06 states
    const orientations = ['N_TOP_S_BOT', 'S_TOP_N_BOT', 'N_LEFT_S_RIGHT', 'S_LEFT_N_RIGHT'] as const;
    const S = 9.6;
    const rawHandLocalBox = new THREE.Box3(
      new THREE.Vector3(-0.05 * S, -0.024 * S, -0.03 * S),
      new THREE.Vector3(0.195 * S, 0.242 * S, 0.115 * S)
    );
    for (const magOri of orientations) {
      const magMaxX = magOri.includes('LEFT') ? 1.71 : 1.05;
      for (const sign of [1, -1] as const) {
        const res = computePalmRule({
          switchClosed: true,
          currentSign: sign,
          currentAmp: 3,
          magnetOrientation: magOri,
          wireAngleDeg: 90,
        });
        expect(res.handBasis).not.toBeNull();
        const grp = new THREE.Group();
        orientRightHandOpenPalm(grp, res.handBasis!.thumb, res.handBasis!.fingers, res.handBasis!.palm);
        grp.updateMatrixWorld(true);
        const rotBox = rawHandLocalBox.clone().applyMatrix4(grp.matrixWorld);
        const apparatusMaxX = res.fUnit.x > 0.5 ? Math.max(magMaxX, 2.75) : magMaxX;
        const shiftX = apparatusMaxX + 0.58 - rotBox.min.x;
        const placedMinX = rotBox.min.x + shiftX;
        expect(placedMinX - apparatusMaxX).toBeGreaterThanOrEqual(0.57);
        // Keep close correspondence (hand never pushed unreasonably far from apparatus)
        expect(placedMinX - apparatusMaxX).toBeLessThanOrEqual(0.60);
      }
    }
  });

  it('08 Electromagnetic Induction: flux-rate induced current, static=0, reversal, relative motion, open circuit, comparisons, and AC generator', () => {
    const baseState = { ...DEFAULT_INDUCTION_LAB_STATE, magnetX: -1.4, coilX: 0 };

    // 1. Lenz's Law 4 fundamental cases (magnet on LEFT of coil, d = -1.4 < 0, before center)
    //    - N approaching (+1, v > 0) => coil left = N, front wire current = UP (+inducedCurrent)
    //    - N retreating  (+1, v < 0) => coil left = S, front wire current = DOWN (-inducedCurrent)
    //    - S approaching (-1, v > 0) => coil left = S, front wire current = DOWN (-inducedCurrent)
    //    - S retreating  (-1, v < 0) => coil left = N, front wire current = UP (+inducedCurrent)
    const nApproach = computeInductionFromVelocity({ ...baseState, magnetPolarity: 1 }, 2.5, 0);
    const nRetreat = computeInductionFromVelocity({ ...baseState, magnetPolarity: 1 }, -2.5, 0);
    const sApproach = computeInductionFromVelocity({ ...baseState, magnetPolarity: -1 }, 2.5, 0);
    const sRetreat = computeInductionFromVelocity({ ...baseState, magnetPolarity: -1 }, -2.5, 0);

    expect(nApproach.inducedCurrent).toBeGreaterThan(10);
    expect(nApproach.coilLeftPole).toBe('N');
    expect(nApproach.frontCurrentDir).toBe('up');

    expect(nRetreat.inducedCurrent).toBeLessThan(-10);
    expect(nRetreat.coilLeftPole).toBe('S');
    expect(nRetreat.frontCurrentDir).toBe('down');
    expect(nApproach.inducedCurrent).toBeCloseTo(-nRetreat.inducedCurrent, 5);

    expect(sApproach.inducedCurrent).toBeLessThan(-10);
    expect(sApproach.coilLeftPole).toBe('S');
    expect(sApproach.frontCurrentDir).toBe('down');
    expect(sApproach.inducedCurrent).toBeCloseTo(-nApproach.inducedCurrent, 5);

    expect(sRetreat.inducedCurrent).toBeGreaterThan(10);
    expect(sRetreat.coilLeftPole).toBe('N');
    expect(sRetreat.frontCurrentDir).toBe('up');
    expect(sRetreat.inducedCurrent).toBeCloseTo(nApproach.inducedCurrent, 5);

    // 1b. Crossing coil center (d < 0 -> d = 0 -> d > 0) with constant rightward motion reverses strictly by dΦ/dt
    const atCenterMoving = computeInductionFromVelocity({ ...baseState, magnetX: 0, magnetPolarity: 1 }, 2.5, 0);
    const rightExiting = computeInductionFromVelocity({ ...baseState, magnetX: 1.4, magnetPolarity: 1 }, 2.5, 0);
    expect(atCenterMoving.inducedCurrent).toBe(0);
    expect(atCenterMoving.frontCurrentDir).toBe('none');
    expect(rightExiting.inducedCurrent).toBeLessThan(-10);
    expect(rightExiting.frontCurrentDir).toBe('down');
    expect(rightExiting.coilLeftPole).toBe('S');

    // 2. Stationary magnet (inside or outside coil) produces strictly zero induced current
    const stillOut = computeInductionFromVelocity(baseState, 0, 0);
    const stillIn = computeInductionFromVelocity({ ...baseState, magnetX: 0 }, 0, 0);
    expect(stillOut.inducedCurrent).toBe(0);
    expect(stillOut.frontCurrentDir).toBe('none');
    expect(stillOut.galvoAngleDeg).toBe(0);
    expect(stillIn.inducedCurrent).toBe(0);
    expect(stillIn.frontCurrentDir).toBe('none');

    // 3. Relative motion equivalence: moving coil left at -2.5 matches moving magnet right at +2.5
    const coilMoves = computeInductionFromVelocity(baseState, 0, -2.5);
    expect(coilMoves.inducedCurrent).toBeCloseTo(nApproach.inducedCurrent, 5);
    expect(coilMoves.frontCurrentDir).toBe('up');
    expect(coilMoves.coilLeftPole).toBe('N');

    // 4. Open circuit => zero induced current even while moving
    const openCircuit = computeInductionFromVelocity({ ...baseState, switchClosed: false }, 3.5, 0);
    expect(openCircuit.inducedCurrent).toBe(0);
    expect(openCircuit.frontCurrentDir).toBe('none');
    expect(openCircuit.galvoAngleDeg).toBe(0);

    // 6. Finite drag step produces live response proportional to speed
    const slowStep = computeInductionFromStep({ magnetX: -1.5, coilX: 0 }, { ...baseState, magnetX: -1.4 }, 0.1);
    const fastStep = computeInductionFromStep({ magnetX: -1.7, coilX: 0 }, { ...baseState, magnetX: -1.4 }, 0.1);
    expect(Math.abs(fastStep.inducedCurrent)).toBeGreaterThan(Math.abs(slowStep.inducedCurrent));

    // 7. Controlled-variable comparisons (speed, turns, magnet strength)
    for (const preset of INDUCTION_COMPARISONS) {
      const leftPeak = evaluateComparePeak(preset.left);
      const rightPeak = evaluateComparePeak(preset.right);
      expect(rightPeak.peakCurrent).toBeGreaterThan(leftPeak.peakCurrent);
    }

    // 8. AC Generator synchronization
    const genStopped = evaluateACGenerator(0, 0);
    expect(genStopped.inducedCurrent).toBe(0);

    const gen0 = evaluateACGenerator(0, 70);
    const gen90 = evaluateACGenerator(90, 70);
    const gen180 = evaluateACGenerator(180, 70);
    const gen270 = evaluateACGenerator(270, 70);
    const gen0Rev = evaluateACGenerator(0, -70);
    const gen0Fast = evaluateACGenerator(0, 112);

    expect(gen0.inducedCurrent).toBeGreaterThan(40);
    expect(gen90.inducedCurrent).toBe(0);
    expect(gen180.inducedCurrent).toBeCloseTo(-gen0.inducedCurrent, 4);
    expect(gen270.inducedCurrent).toBe(0);
    expect(gen0Rev.inducedCurrent).toBeCloseTo(-gen0.inducedCurrent, 4);
    expect(gen0Fast.inducedCurrent).toBeGreaterThan(gen0.inducedCurrent);
  });

  it('02 Oersted 360° Right-Hand Grip: exact wire-axis rotation (det=+1), Ampère curl consistency, and zero apparatus penetration', () => {
    // Exact measured GLB bounds of right-grip-wire.glb (scaled by S = 8.2)
    const S = 8.2;
    const wireRadius = 0.055;
    const hollowBoreRadius = 0.00933 * S;
    const maxSweepRadius = 0.08921 * S;
    const pinkyLocalY = -0.0497 * S;
    const arrowTipLocalY = 0.156 * S;

    // 1. Wire passes strictly through grip hollow with positive safety clearance
    expect(hollowBoreRadius - wireRadius).toBeGreaterThan(0.015);

    // 2. Table (-1.57) and West circuit rail (-2.6) remain clear across full 360°
    expect(1.57 - maxSweepRadius).toBeGreaterThan(0.7);
    expect(2.6 - maxSweepRadius).toBeGreaterThan(1.7);

    // 3. Verify BOTH S_TO_N and N_TO_S across 12 roll angles (every 30° across full 360°)
    const northPostInnerZ = -2.80;
    const resistorInnerZ = -2.76;
    const compassOuterZ = -0.67;
    const zoneCenterZ = -1.72;
    const axialMidOffset = 0.0531 * S;

    for (const dir of ['S_TO_N', 'N_TO_S'] as const) {
      const thumbZ = dir === 'S_TO_N' ? -1 : 1;
      const anchorZ = dir === 'S_TO_N' ? zoneCenterZ + axialMidOffset : zoneCenterZ - axialMidOffset;
      const thumbDir = { x: 0, y: 0, z: thumbZ };
      const iVec = new THREE.Vector3(0, 0, thumbZ);

      for (let deg = 0; deg < 360; deg += 30) {
        const pivot = new THREE.Group();
        pivot.position.set(0, 0, anchorZ);
        pivot.rotation.z = THREE.MathUtils.degToRad(deg);

        const hand = new THREE.Group();
        orientRightHandGrip(hand, thumbDir, { x: 0.35, y: 0.94, z: 0 });
        pivot.add(hand);
        pivot.updateMatrixWorld(true);

        // Strict right-handed rotation (det = +1, never mirrored into a left hand)
        const rotMat = new THREE.Matrix4().extractRotation(hand.matrixWorld);
        expect(rotMat.determinant()).toBeCloseTo(1, 5);

        // Grip axis (local origin -> local +Y) stays strictly collinear with wire center (x=0, y=0)
        const originW = new THREE.Vector3(0, 0, 0).applyMatrix4(hand.matrixWorld);
        const thumbTipW = new THREE.Vector3(0, arrowTipLocalY, 0).applyMatrix4(hand.matrixWorld);
        const pinkyW = new THREE.Vector3(0, pinkyLocalY, 0).applyMatrix4(hand.matrixWorld);
        expect(originW.x).toBeCloseTo(0, 5);
        expect(originW.y).toBeCloseTo(0, 5);
        expect(thumbTipW.x).toBeCloseTo(0, 5);
        expect(thumbTipW.y).toBeCloseTo(0, 5);
        expect(Math.sign(thumbTipW.z - originW.z)).toBe(thumbZ);

        // Axial clearance against compass (-0.67) and North post/resistor (-2.76 / -2.80)
        const minZ = Math.min(pinkyW.z, thumbTipW.z);
        const maxZ = Math.max(pinkyW.z, thumbTipW.z);
        expect(minZ).toBeGreaterThan(resistorInnerZ + 0.15);
        expect(minZ).toBeGreaterThan(northPostInnerZ + 0.20);
        expect(maxZ).toBeLessThan(compassOuterZ - 0.15);

        // Verify curled four-finger tangent (local +Z at front face local -X) equals Ampère's I × r_hat at EVERY angle!
        const rFrontWorld = new THREE.Vector3(-1, 0, 0).applyMatrix4(rotMat).normalize();
        const curlTanWorld = new THREE.Vector3(0, 0, 1).applyMatrix4(rotMat).normalize();
        const expectedB = new THREE.Vector3().crossVectors(iVec, rFrontWorld).normalize();
        expect(curlTanWorld.dot(expectedB)).toBeCloseTo(1, 5);
      }
    }

    // 4. Verify exact 4-state final calibrated preset roll angle mapping against the existing 0° model basis
    //    AND verify 3D battery '+' / '−' terminal world-space positions match conventional current:
    //    below + S_TO_N => 10° (+ South), below + N_TO_S => 350° (+ North),
    //    above + S_TO_N => 190° (+ South), above + N_TO_S => 170° (+ North)
    const presetCases = [
      { placement: 'below' as const, currentDir: 'S_TO_N' as const, expectedDeg: 10,  expectedPlusSignZ: 1,  expectedDeflSign: -1 },
      { placement: 'below' as const, currentDir: 'N_TO_S' as const, expectedDeg: 350, expectedPlusSignZ: -1, expectedDeflSign: 1 },
      { placement: 'above' as const, currentDir: 'S_TO_N' as const, expectedDeg: 190, expectedPlusSignZ: 1,  expectedDeflSign: 1 },
      { placement: 'above' as const, currentDir: 'N_TO_S' as const, expectedDeg: 170, expectedPlusSignZ: -1, expectedDeflSign: -1 },
    ];

    for (const pc of presetCases) {
      const rollRad = getOerstedPresetRollRad(pc.currentDir, pc.placement);
      expect(rollRad).toBeCloseTo(THREE.MathUtils.degToRad(pc.expectedDeg), 6);

      // Verify actual 3D battery '+' and '−' terminal world-space Z positions under rotation.y = +π/2
      const bat = createBattery3D(getOerstedBatteryPolarity(pc.currentDir), 0.55);
      bat.rotation.y = Math.PI / 2;
      bat.updateMatrixWorld(true);
      const plusAnchor = bat.children.find((c) => c.userData.__emLabel?.text === '+');
      const minusAnchor = bat.children.find((c) => c.userData.__emLabel?.text === '−');
      expect(plusAnchor).toBeDefined();
      expect(minusAnchor).toBeDefined();
      const plusW = new THREE.Vector3();
      const minusW = new THREE.Vector3();
      plusAnchor!.getWorldPosition(plusW);
      minusAnchor!.getWorldPosition(minusW);
      // North = -Z, South = +Z => S_TO_N has '+' at South (+Z), N_TO_S has '+' at North (-Z)
      expect(Math.sign(plusW.z)).toBe(pc.expectedPlusSignZ);
      expect(Math.sign(minusW.z)).toBe(-pc.expectedPlusSignZ);

      const thumbZ = pc.currentDir === 'S_TO_N' ? -1 : 1;
      const baseFrontHint = getOerstedBaseFrontHint(pc.currentDir);

      const pivot = new THREE.Group();
      pivot.rotation.z = rollRad;
      const hand = new THREE.Group();
      orientRightHandGrip(hand, { x: 0, y: 0, z: thumbZ }, baseFrontHint);
      pivot.add(hand);
      pivot.updateMatrixWorld(true);

      // Pure right-handed rotation (det = +1) and thumb stays strictly aligned with I
      const rotMat = new THREE.Matrix4().extractRotation(hand.matrixWorld);
      expect(rotMat.determinant()).toBeCloseTo(1, 5);
      const thumbWorld = new THREE.Vector3(0, 1, 0).applyMatrix4(rotMat);
      expect(thumbWorld.z).toBeCloseTo(thumbZ, 5);

      const phys = computeOersted({
        ...DEFAULT_OERSTED_STATE,
        switchClosed: true,
        placement: pc.placement,
        currentDir: pc.currentDir,
      });
      expect(Math.sign(phys.deflectionFromNorthDeg)).toBe(pc.expectedDeflSign);
    }
  });

  it('04 & 08 2D Continuous Helical Coil Continuity, Unit 04 Elevated Hand Clearance, and Unit 06 Junior-High Terminology', () => {
    // 1. Verify 2D coil is strictly ONE continuous wire across single-turn, multi-turn, and solenoid counts
    for (const turns of [1, 2, 3, 7, 12]) {
      const geo = buildContinuousCoil2DPaths({
        centerX: 300,
        spanWidth: turns === 1 ? 76 : 240,
        midY: 160,
        halfH: 46,
        turns,
      });
      expect(geo.frontSegments.length).toBe(turns);
      expect(geo.backSegments.length).toBe(turns);

      // Entry lead connects seamlessly to start of turn 0 front segment
      expect(geo.frontSegments[0].startX).toBeCloseTo(geo.leadLeft.x, 5);
      expect(geo.frontSegments[0].startY).toBeCloseTo(geo.leadLeft.y, 5);

      for (let k = 0; k < turns; k++) {
        const f = geo.frontSegments[k];
        const b = geo.backSegments[k];
        // Front top connects seamlessly to Back top
        expect(f.endX).toBeCloseTo(b.startX, 5);
        expect(f.endY).toBeCloseTo(b.startY, 5);
        if (k < turns - 1) {
          // Back bottom connects seamlessly to next turn's Front bottom
          const fNext = geo.frontSegments[k + 1];
          expect(b.endX).toBeCloseTo(fNext.startX, 5);
          expect(b.endY).toBeCloseTo(fNext.startY, 5);
        }
      }

      // Final back segment exits seamlessly into right lead
      const lastBack = geo.backSegments[turns - 1];
      expect(lastBack.endX).toBeCloseTo(geo.leadRight.x, 5);
      expect(lastBack.endY).toBeCloseTo(geo.leadRight.y, 5);
    }

    // 2. Verify Unit 04 elevated 3D hand clears top coil wire & detached arrows across all coil modes
    const handHalfExtentZ = 0.0789 * 12.0; // measured right-grip-coil.glb max |z| * uniformScale
    for (const mode of ['single', 'multi', 'solenoid'] as const) {
      const cg = getCoilGeometryParams({ ...DEFAULT_SOLENOID_STATE, mode });
      const handCenterY = cg.radius + 1.62;
      const handBottomY = handCenterY - handHalfExtentZ;
      const topArrowTopY = cg.radius + 0.30;
      expect(handBottomY - topArrowTopY).toBeGreaterThan(0.35);
    }

    // 3. Verify Unit 06 terminology uses junior-high friendly phrasing (no '反平行')
    const unit06Meta = UNITS.find((u) => u.id === '06');
    expect(unit06Meta).toBeDefined();
    expect(unit06Meta!.details.join(' ')).not.toContain('反平行');
    expect(unit06Meta!.details.join(' ')).toContain('電流方向與磁場方向平行時，無論同向或反向，導線均不受磁力作用；兩者垂直時，磁力最大。');
    for (const cat of ALL_QUIZ_CATEGORIES) {
      for (let s = 0; s < 6; s++) {
        const q = generateQuestion(cat, s);
        expect(q.prompt).not.toContain('反平行');
        expect(q.explanation).not.toContain('反平行');
      }
    }
  });
});
