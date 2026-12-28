import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  computeOersted,
  DEFAULT_OERSTED_STATE,
  OerstedState,
} from '../physics/oersted';
import { PHYSICS_COLORS } from '../physics/constants';
import { CameraPreset, ThreeViewport } from '../components/ThreeViewport';
import { PredictionOverlay } from '../components/PredictionOverlay';
import { StageQuickToggles } from '../components/StageQuickToggles';
import { CurrentTracer } from '../three/currentTracer';
import { UnitWorkspaceLayout } from '../components/UnitWorkspaceLayout';
import {
  createBattery3D,
  createCompass3D,
  createVectorArrow3D,
  getArrowColorHex,
  makeTextSprite,
} from '../three/primitives';
import {
  createRightHandGripGLB,
  isRightHandLoaded,
  orientRightHandGrip,
  preloadRightHandGLB,
} from '../three/rightHand';
import { clearGroup } from '../three/webgl';
import { UnitCommonProps } from '../types/app';

const CAM_PRESETS: Record<string, CameraPreset> = {
  iso: { position: [6.0, 4.9, 6.8], target: [-0.3, -0.3, -0.25] },
  top: { position: [-0.3, 9.0, -0.24], target: [-0.3, -0.3, -0.25] },
  south: { position: [-0.3, 1.6, 8.4], target: [-0.3, -0.3, -0.25] },
};

// Calibrated Oersted right-hand grip layout on the North segment of the N-S wire (x=0, y=0):
// - Scale 8.2 => grip hollow radius 0.0765 > 0.055 wire radius (+0.0215 safety gap)
// - Max 360° radial sweep 0.731 => clears table (-1.57) by 0.84 and west rail (-2.6) by 1.87
// - North post at z=-2.90, Compass max extent z=-0.67 => centered at z=-1.72 gives >= 0.20 clearance at both ends!
const OERSTED_NORTH_Z = -2.9;
const OERSTED_SOUTH_Z = 2.4;
const OERSTED_HAND_SCALE = 8.2;
const OERSTED_HAND_ZONE_CENTER_Z = -1.72;
const OERSTED_HAND_AXIAL_MID_OFFSET = 0.0531 * OERSTED_HAND_SCALE; // midpoint between pinky (-0.0497) and arrow tip (+0.156)

export function getOerstedHandAnchorZ(currentDir: OerstedState['currentDir']): number {
  return currentDir === 'S_TO_N'
    ? OERSTED_HAND_ZONE_CENTER_Z + OERSTED_HAND_AXIAL_MID_OFFSET
    : OERSTED_HAND_ZONE_CENTER_Z - OERSTED_HAND_AXIAL_MID_OFFSET;
}

/**
 * Base front-face direction (local -X of right-grip-wire.glb) for the `below` compass placement
 * so that the hand's wrist/palm (`u_wrist ≈ (+0.392, 0, +0.920)`) sits strictly ABOVE the wire (+Y)
 * and the four curled fingers wrap UNDER the wire toward the exact compass magnetic field direction.
 * Rotating `handPivot.rotation.z` by π flips cleanly to the `above` preset (palm strictly -Y,
 * fingers wrapping OVER the wire toward B_above).
 */
export function getOerstedBaseFrontHint(currentDir: OerstedState['currentDir']): {
  x: number;
  y: number;
  z: number;
} {
  // For placement='below': r_compass = (0,-1,0); B_below = I × r_compass = (+1,0,0) for N_TO_S, (-1,0,0) for S_TO_N
  const bBelowX = currentDir === 'N_TO_S' ? 1 : -1;
  return { x: 0.92 * bBelowX, y: -0.392, z: 0 };
}

/**
 * Battery polarity argument passed to `createBattery3D(polarity)` with `bat.rotation.y = +Math.PI / 2`:
 * Under rotation.y = +π/2, local -X maps to world +Z (South) and local +X maps to world -Z (North).
 * Because createBattery3D places the '+' terminal at local x = -polarity * L:
 * - S_TO_N => polarity = +1 => '+' at South (+Z), '−' at North (-Z) (conventional I flows + -> S -> N -> −)
 * - N_TO_S => polarity = -1 => '+' at North (-Z), '−' at South (+Z) (conventional I flows + -> N -> S -> −)
 */
export function getOerstedBatteryPolarity(currentDir: OerstedState['currentDir']): 1 | -1 {
  return currentDir === 'S_TO_N' ? 1 : -1;
}

/**
 * Preset wire-axis roll angle (radians) around world +Z for the Oersted right-hand grip,
 * using the existing 0° model basis (`getOerstedBaseFrontHint`):
 * - below + S_TO_N => 10°
 * - below + N_TO_S => 350°
 * - above + S_TO_N => 190°
 * - above + N_TO_S => 170°
 */
export function getOerstedPresetRollRad(
  currentDir: OerstedState['currentDir'],
  placement: OerstedState['placement']
): number {
  const deg =
    currentDir === 'S_TO_N'
      ? placement === 'below'
        ? 10
        : 190
      : placement === 'below'
        ? 350
        : 170;
  return THREE.MathUtils.degToRad(deg);
}

export const Unit02Oersted: React.FC<UnitCommonProps> = ({
  theme,
  paused,
  resetSignal,
  prediction,
  onRevealPrediction,
  onRequestReset,
}) => {
  const [state, setState] = useState<OerstedState>(DEFAULT_OERSTED_STATE);
  const [showField, setShowField] = useState(true);
  const [showRightHand, setShowRightHand] = useState(false);
  const [traceCurrent, setTraceCurrent] = useState(false);
  const [handReady, setHandReady] = useState<boolean>(() => isRightHandLoaded('wire'));
  const [camKey, setCamKey] = useState<string>('iso');
  const [camTrigger, setCamTrigger] = useState(0);

  useEffect(() => {
    let active = true;
    if (!handReady) {
      preloadRightHandGLB('wire')
        .then(() => {
          if (active) setHandReady(true);
        })
        .catch(() => {
          // graceful fallback if GLB fails
        });
    }
    return () => {
      active = false;
    };
  }, [handReady]);

  const initPresetRoll = getOerstedPresetRollRad(
    DEFAULT_OERSTED_STATE.currentDir,
    DEFAULT_OERSTED_STATE.placement
  );
  const radToNormalizedDeg = (rad: number) =>
    ((Math.round(THREE.MathUtils.radToDeg(rad)) % 360) + 360) % 360;
  const initPresetDeg = radToNormalizedDeg(initPresetRoll);

  const [handRollDeg, setHandRollDeg] = useState<number>(initPresetDeg);

  useEffect(() => {
    if (resetSignal === 0) return;
    setState(DEFAULT_OERSTED_STATE);
    setShowField(true);
    setShowRightHand(false);
    setTraceCurrent(false);
    const defaultRoll = getOerstedPresetRollRad(
      DEFAULT_OERSTED_STATE.currentDir,
      DEFAULT_OERSTED_STATE.placement
    );
    const defaultDeg = radToNormalizedDeg(defaultRoll);
    handRollAngleRef.current = defaultRoll;
    targetHandRollRef.current = defaultRoll;
    isAutoRotatingHandRef.current = false;
    lastSyncedRollDegRef.current = defaultDeg;
    setHandRollDeg(defaultDeg);
    setCamKey('iso');
    setCamTrigger((t) => t + 1);
  }, [resetSignal]);

  const hideResult = prediction.enabled && !prediction.revealed && prediction.hideField;
  const isHandDisplayed = showRightHand && state.switchClosed;
  const result = useMemo(() => computeOersted(state), [state]);

  const groupRef = useRef<THREE.Group | null>(null);
  const needleRef = useRef<THREE.Group | null>(null);
  const handPivotRef = useRef<THREE.Group | null>(null);
  const handHitTargetsRef = useRef<THREE.Object3D[]>([]);
  const handRollAngleRef = useRef<number>(initPresetRoll);
  const targetHandRollRef = useRef<number>(initPresetRoll);
  const lastSyncedRollDegRef = useRef<number>(initPresetDeg);
  const isAutoRotatingHandRef = useRef<boolean>(false);
  const prevShowRightHandRef = useRef<boolean>(false);
  const prevCurrentDirRef = useRef<OerstedState['currentDir']>(DEFAULT_OERSTED_STATE.currentDir);
  const isHandDisplayedRef = useRef<boolean>(isHandDisplayed);
  isHandDisplayedRef.current = isHandDisplayed;
  const switchClosedRef = useRef<boolean>(state.switchClosed);
  switchClosedRef.current = state.switchClosed;
  const pausedRef = useRef<boolean>(paused);
  pausedRef.current = paused;
  const endHandDragRef = useRef<(() => void) | null>(null);

  const syncHandRollDegFromRad = (rad: number) => {
    const deg = radToNormalizedDeg(rad);
    if (deg !== lastSyncedRollDegRef.current) {
      lastSyncedRollDegRef.current = deg;
      setHandRollDeg(deg);
    }
  };

  // Stop any active hand drag immediately if power is cut or right hand is hidden
  useEffect(() => {
    if (!isHandDisplayed) {
      endHandDragRef.current?.();
      if (isAutoRotatingHandRef.current) {
        handRollAngleRef.current = targetHandRollRef.current;
        isAutoRotatingHandRef.current = false;
        syncHandRollDegFromRad(targetHandRollRef.current);
      }
    }
  }, [isHandDisplayed]);

  // Automatically align right-hand preset angle ONLY when:
  // 1) Turning right-hand model ON or reversing currentDir (apply exact preset immediately),
  // 2) Switching compass placement (below <-> above) (smooth short roll animation around wire when powered).
  // Adjusting currentAmp, distanceCm, camera orbit, pause, or toggles NEVER overrides the user's manual roll angle.
  useEffect(() => {
    const presetRoll = getOerstedPresetRollRad(state.currentDir, state.placement);
    const wasShowing = prevShowRightHandRef.current;
    const prevDir = prevCurrentDirRef.current;
    prevShowRightHandRef.current = showRightHand;
    prevCurrentDirRef.current = state.currentDir;

    if (!showRightHand) {
      isAutoRotatingHandRef.current = false;
      handRollAngleRef.current = presetRoll;
      targetHandRollRef.current = presetRoll;
      syncHandRollDegFromRad(presetRoll);
      return;
    }

    if (!wasShowing || pausedRef.current || !switchClosedRef.current || prevDir !== state.currentDir) {
      handRollAngleRef.current = presetRoll;
      targetHandRollRef.current = presetRoll;
      isAutoRotatingHandRef.current = false;
      if (handPivotRef.current) {
        handPivotRef.current.rotation.z = presetRoll;
      }
      syncHandRollDegFromRad(presetRoll);
    } else {
      targetHandRollRef.current = presetRoll;
      isAutoRotatingHandRef.current = true;
    }
  }, [showRightHand, state.placement, state.currentDir]);
  const targetNeedleYawRef = useRef<number>(Math.PI / 2);
  const currentNeedleYawRef = useRef<number>(Math.PI / 2);
  const pulsesRef = useRef<THREE.Mesh[]>([]);
  const tracerRef = useRef<CurrentTracer | null>(null);
  const traceEnabledRef = useRef<boolean>(false);
  traceEnabledRef.current = traceCurrent && state.switchClosed;
  const pulseDirRef = useRef<number>(-1);
  const pulseActiveRef = useRef<boolean>(false);

  // Target needle yaw in Three.js: local +X rotated by angleY points to (cos(angleY), 0, -sin(angleY))
  // We want needle N (+X) to point along (needleDir.x, 0, needleDir.z):
  // cos(angleY) = needleDir.x, -sin(angleY) = needleDir.z => angleY = atan2(-needleDir.z, needleDir.x)
  useEffect(() => {
    targetNeedleYawRef.current = Math.atan2(-result.needleDir.z, result.needleDir.x);
    pulseDirRef.current = state.currentDir === 'S_TO_N' ? -1 : 1;
    pulseActiveRef.current = state.switchClosed;
  }, [result.needleDir, state.currentDir, state.switchClosed]);

  const rebuildScene = (group: THREE.Group) => {
    clearGroup(group);
    pulsesRef.current = [];
    tracerRef.current = null;
    needleRef.current = null;
    handPivotRef.current = null;
    handHitTargetsRef.current = [];

    // Lab table base with cardinal N/S/E/W markers (North = -Z, South = +Z, East = +X, West = -X)
    const tableGeo = new THREE.BoxGeometry(8.2, 0.16, 7.2);
    const tableMat = new THREE.MeshStandardMaterial({
      color: theme === 'light' ? 0xe2e8f0 : 0x0f172a,
      roughness: 0.7,
    });
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.position.set(0, -1.65, -0.25);
    group.add(table);

    const cardinals: [string, [number, number, number]][] = [
      ['北 N', [0, -1.45, -3.35]],
      ['南 S', [0, -1.45, 2.85]],
      ['東 E', [3.6, -1.45, -0.2]],
      ['西 W', [-3.6, -1.45, -0.2]],
    ];
    for (const [label, pos] of cardinals) {
      const sp = makeTextSprite(label, {
        color: label.startsWith('北') ? '#FCA5A5' : '#CBD5E1',
        scale: 0.46,
      });
      sp.position.set(...pos);
      group.add(sp);
    }

    // Two insulating support posts holding the straight N-S wire at y = 0
    const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5 });
    for (const zPos of [OERSTED_NORTH_Z, OERSTED_SOUTH_Z]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.65, 12), postMat);
      post.position.set(0, -0.82, zPos);
      group.add(post);
    }

    // Long straight copper wire along Z axis (x=0, y=0) spanning North (-2.9) to South (+2.4)
    const wireLen = OERSTED_SOUTH_Z - OERSTED_NORTH_Z + 0.1;
    const wireMidZ = (OERSTED_SOUTH_Z + OERSTED_NORTH_Z) / 2;
    const wireMat = new THREE.MeshStandardMaterial({
      color: state.switchClosed ? PHYSICS_COLORS.currentHex : PHYSICS_COLORS.copperHex,
      metalness: 0.55,
      roughness: 0.3,
      emissive: state.switchClosed ? PHYSICS_COLORS.currentHex : 0x000000,
      emissiveIntensity: state.switchClosed ? 0.25 : 0,
    });
    const mainWire = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, wireLen, 16), wireMat);
    mainWire.rotation.x = Math.PI / 2;
    mainWire.position.z = wireMidZ;
    group.add(mainWire);

    // Side circuit loop (Battery + Switch + Current-limiting Resistor) on the West (-X) side
    const circuitPts = [
      new THREE.Vector3(0, 0, OERSTED_SOUTH_Z),
      new THREE.Vector3(-2.6, 0, OERSTED_SOUTH_Z),
      new THREE.Vector3(-2.6, -1.35, OERSTED_SOUTH_Z),
      new THREE.Vector3(-2.6, -1.35, OERSTED_NORTH_Z),
      new THREE.Vector3(-2.6, 0, OERSTED_NORTH_Z),
      new THREE.Vector3(0, 0, OERSTED_NORTH_Z),
    ];
    const loopCurve = new THREE.CatmullRomCurve3(circuitPts, false, 'catmullrom', 0.05);
    const loopMesh = new THREE.Mesh(
      new THREE.TubeGeometry(loopCurve, 48, 0.036, 8, false),
      new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.4, roughness: 0.45 })
    );
    group.add(loopMesh);

    // Current-path tracer: battery '+' terminal -> west rail -> main wire -> back to '-'.
    // Battery sits at (-2.6, -1.35, -0.25); '+' nub tip is at z = -0.25 + 0.55 (S_TO_N)
    // or z = -0.25 - 0.55 (N_TO_S); flow order flips with the current direction.
    {
      const plusZ = state.currentDir === 'S_TO_N' ? 0.3 : -0.8;
      const minusZ = state.currentDir === 'S_TO_N' ? -0.8 : 0.3;
      const entryZ = state.currentDir === 'S_TO_N' ? OERSTED_SOUTH_Z : OERSTED_NORTH_Z;
      const exitZ = state.currentDir === 'S_TO_N' ? OERSTED_NORTH_Z : OERSTED_SOUTH_Z;
      const tracer = new CurrentTracer(getArrowColorHex('I', theme), 0.11);
      tracer.setPath(
        [
          new THREE.Vector3(-2.6, -1.35, plusZ),
          new THREE.Vector3(-2.6, -1.35, entryZ),
          new THREE.Vector3(-2.6, 0, entryZ),
          new THREE.Vector3(0, 0, entryZ),
          new THREE.Vector3(0, 0, exitZ),
          new THREE.Vector3(-2.6, 0, exitZ),
          new THREE.Vector3(-2.6, -1.35, exitZ),
          new THREE.Vector3(-2.6, -1.35, minusZ),
        ],
        0.05
      );
      group.add(tracer.mesh);
      tracerRef.current = tracer;
    }

    // Battery on West rail (-2.6, -1.35, -0.25) rotated along Z
    // S_TO_N => '+' on South (+Z), '−' on North (-Z); N_TO_S => '+' on North (-Z), '−' on South (+Z)
    const bat = createBattery3D(getOerstedBatteryPolarity(state.currentDir), 0.55);
    bat.rotation.y = Math.PI / 2;
    bat.position.set(-2.6, -1.35, -0.25);
    group.add(bat);

    // Current-limiting resistor (限流電阻) on -Z segment
    const resMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.72, 16),
      new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.5 })
    );
    resMesh.rotation.z = Math.PI / 2;
    resMesh.position.set(-1.3, 0, OERSTED_NORTH_Z);
    group.add(resMesh);
    const resLbl = makeTextSprite('限流電阻', { color: '#CBD5E1', scale: 0.34 });
    resLbl.position.set(-1.3, 0.42, OERSTED_NORTH_Z);
    group.add(resLbl);

    // Knife switch on +Z segment
    const switchBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 0.1, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x334155 })
    );
    switchBase.position.set(-1.3, -0.05, OERSTED_SOUTH_Z);
    group.add(switchBase);

    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.06, 0.08),
      new THREE.MeshStandardMaterial({
        color: state.switchClosed ? 0x22c55e : 0xf59e0b,
        metalness: 0.6,
        roughness: 0.25,
      })
    );
    blade.position.set(-1.3, state.switchClosed ? 0.05 : 0.26, OERSTED_SOUTH_Z);
    blade.rotation.z = state.switchClosed ? 0 : 0.65;
    group.add(blade);

    const swLbl = makeTextSprite(state.switchClosed ? '開關：閉合' : '開關：斷開', {
      color: state.switchClosed ? '#4ADE80' : '#FBBF24',
      scale: 0.35,
    });
    swLbl.position.set(-1.3, 0.52, OERSTED_SOUTH_Z);
    group.add(swLbl);

    // Current direction arrow (cleanly detached above wire near central-south zone) + sleek flow pulses
    if (state.switchClosed) {
      const iDir = new THREE.Vector3(0, 0, state.currentDir === 'S_TO_N' ? -1 : 1);
      const iHex = getArrowColorHex('I', theme);
      group.add(
        createVectorArrow3D(
          new THREE.Vector3(0, 0.32, 0.25 - iDir.z * 0.65),
          iDir,
          1.3,
          iHex,
          { label: 'I 電流', labelColor: '#FBBF24' }
        )
      );

      // Subtle small flow pulses (clearly distinct from the detached direction arrow)
      const pulseGeo = new THREE.SphereGeometry(0.048, 10, 10);
      const pulseMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: iHex,
        emissiveIntensity: 0.65,
      });
      for (let i = 0; i < 4; i++) {
        const p = new THREE.Mesh(pulseGeo, pulseMat);
        p.position.set(0, 0, -2.3 + i * 1.45);
        group.add(p);
        pulsesRef.current.push(p);
      }
    }

    // Concentric magnetic field rings around the straight wire
    if (showField && state.switchClosed && !hideResult) {
      const radii = [0.65, 1.15];
      const sense = state.currentDir === 'S_TO_N' ? 1 : -1;
      const bHex = getArrowColorHex('B', theme);
      for (const r of radii) {
        const ringGeo = new THREE.TorusGeometry(r, 0.02, 10, 48);
        const ringMat = new THREE.MeshStandardMaterial({
          color: bHex,
          transparent: true,
          opacity: 0.72,
          emissive: bHex,
          emissiveIntensity: 0.24,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(0, 0, 0.8);
        group.add(ring);

        const topCone = new THREE.Mesh(
          new THREE.ConeGeometry(0.075, 0.2, 14),
          new THREE.MeshStandardMaterial({ color: bHex, emissive: bHex, emissiveIntensity: 0.3 })
        );
        topCone.position.set(0, r, 0.8);
        topCone.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(sense, 0, 0)
        );
        group.add(topCone);

        const botCone = new THREE.Mesh(
          new THREE.ConeGeometry(0.075, 0.2, 14),
          new THREE.MeshStandardMaterial({ color: bHex, emissive: bHex, emissiveIntensity: 0.3 })
        );
        botCone.position.set(0, -r, 0.8);
        botCone.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(-sense, 0, 0)
        );
        group.add(botCone);
      }
    }

    // Compass placed strictly above (+Y) or below (-Y) the wire at scaled distance
    const dist3D = 0.45 + (state.distanceCm - 1.0) * 0.22;
    const compassY = state.placement === 'below' ? -dist3D : dist3D;

    const { root: compassRoot, needleGroup } = createCompass3D(0.58);
    compassRoot.position.set(0, compassY, 0);
    if (hideResult) {
      needleGroup.visible = false;
    } else {
      needleGroup.rotation.y = currentNeedleYawRef.current;
    }
    group.add(compassRoot);
    needleRef.current = needleGroup;

    // Optional Earth magnetic field reference arrow
    if (state.earthFieldEnabled) {
      group.add(
        createVectorArrow3D(
          new THREE.Vector3(2.4, -1.2, 0.8),
          new THREE.Vector3(0, 0, -1),
          1.4,
          0x64748b,
          { label: '地磁（向北）', labelColor: '#CBD5E1', labelScale: 0.36, shaftRadius: 0.03 }
        )
      );
    }

    // Interactive 360°-Rotatable Right-Hand Grip Model around the N-S wire center axis (x=0, y=0)
    // Shown ONLY when BOTH circuit is powered AND right-hand model toggle is enabled.
    if (isHandDisplayed && handReady) {
      const showHandGuides = !hideResult;
      const hand = createRightHandGripGLB('wire', {
        uniformScale: OERSTED_HAND_SCALE,
        theme,
        showGuides: showHandGuides,
        showLabels: showHandGuides,
      });
      if (hand) {
        const thumbDir =
          state.currentDir === 'S_TO_N'
            ? { x: 0, y: 0, z: -1 }
            : { x: 0, y: 0, z: 1 };
        // Strict right-handed orientation (det = +1, zero mirroring):
        // Base pose (roll=0) places wrist/palm strictly ABOVE wire (+Y) with fingers curling underneath toward B_below;
        // roll=π places wrist/palm strictly BELOW wire (-Y) with fingers curling over top toward B_above.
        orientRightHandGrip(hand, thumbDir, getOerstedBaseFrontHint(state.currentDir));

        // Pivot strictly centered on the straight wire center axis (0, 0, anchorZ)
        const pivot = new THREE.Group();
        pivot.position.set(0, 0, getOerstedHandAnchorZ(state.currentDir));
        pivot.rotation.z = handRollAngleRef.current;
        pivot.add(hand);

        // Slightly enlarged invisible hit collider around the hand grip for effortless desktop & touch grabbing
        const hitGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.52, 12);
        const hitMat = new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const hitMesh = new THREE.Mesh(hitGeo, hitMat);
        hitMesh.rotation.x = Math.PI / 2;
        hitMesh.position.z =
          state.currentDir === 'S_TO_N' ? -0.34 : 0.34;
        pivot.add(hitMesh);

        group.add(pivot);
        handPivotRef.current = pivot;
        handHitTargetsRef.current = [hand, hitMesh];
      }
    }
  };

  useEffect(() => {
    if (groupRef.current) {
      rebuildScene(groupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, showField, showRightHand, handReady, hideResult, theme]);

  // 2D fallback SVG for non-WebGL devices
  const render2DFallback = () => {
    const defl = hideResult ? 0 : result.deflectionFromNorthDeg;
    return (
      <div className="em-2d-viewport">
        <svg viewBox="0 0 420 360">
          <text x={210} y={28} textAnchor="middle" fill="#FCA5A5" fontWeight={700}>北 N</text>
          <text x={210} y={344} textAnchor="middle" fill="#CBD5E1" fontWeight={700}>南 S</text>
          <text x={375} y={185} textAnchor="middle" fill="#CBD5E1" fontWeight={700}>東 E</text>
          <text x={45} y={185} textAnchor="middle" fill="#CBD5E1" fontWeight={700}>西 W</text>
          <circle cx={210} cy={180} r={88} fill="#0f172a" stroke="#64748b" strokeWidth={3} />
          {!hideResult && (
            <g transform={`translate(210,180) rotate(${defl})`}>
              <polygon points="0,-68 10,0 -10,0" fill={PHYSICS_COLORS.poleN} />
              <polygon points="0,68 10,0 -10,0" fill="#e2e8f0" />
            </g>
          )}
          <line
            x1={210}
            y1={46}
            x2={210}
            y2={316}
            stroke={state.switchClosed ? PHYSICS_COLORS.current : '#94a3b8'}
            strokeWidth={6}
            strokeDasharray={state.placement === 'above' ? '8 6' : undefined}
          />
        </svg>
      </div>
    );
  };

  return (
    <UnitWorkspaceLayout
      controlsAriaLabel="厄斯特實驗操作區"
      stage={
        <>
        <div className="em-stage-top-left">
          <span className="em-legend-chip em-chip-i">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.current }} />I 電流
          </span>
          <span className="em-legend-chip em-chip-b">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.field }} />B 磁場
          </span>
          <span className="em-legend-chip em-chip-n">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.poleN }} />磁針 N 極
          </span>
        </div>

        <div className="em-stage-top-right">
          {(
            [
              ['iso', '立體'],
              ['top', '俯視'],
              ['south', '南端視角'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`em-cam-btn ${camKey === k ? 'is-active' : ''}`}
              onClick={() => {
                setCamKey(k);
                setCamTrigger((t) => t + 1);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <ThreeViewport
          theme={theme}
          paused={paused}
          cameraPreset={CAM_PRESETS[camKey]}
          cameraTrigger={camTrigger}
          onDoubleReset={onRequestReset}
          fallback2D={render2DFallback()}
          onInit={({ scene, camera, controls, renderer }) => {
            const grp = new THREE.Group();
            scene.add(grp);
            groupRef.current = grp;
            rebuildScene(grp);

            // Direct 360° drag rotation of right-hand grip strictly around the N-S wire center axis (Z axis)
            const raycaster = new THREE.Raycaster();
            const ndc = new THREE.Vector2();
            const wirePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
            const hitPt = new THREE.Vector3();
            const camDir = new THREE.Vector3();
            const p0 = new THREE.Vector3();
            const p1 = new THREE.Vector3();
            const dom = renderer.domElement;

            let draggingHand = false;
            let dragPointerId: number | null = null;
            let usePolarMode = true;
            let prevPolarAngle = 0;
            let prevClientX = 0;
            let prevClientY = 0;

            const toNDC = (e: PointerEvent) => {
              const rect = dom.getBoundingClientRect();
              ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
              ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
            };

            const onDown = (e: PointerEvent) => {
              if (draggingHand) return;
              if (!isHandDisplayedRef.current || !handPivotRef.current) return;
              if (e.pointerType === 'mouse' && e.button !== 0) return;

              toNDC(e);
              raycaster.setFromCamera(ndc, camera);
              const hits = raycaster.intersectObjects(handHitTargetsRef.current, true);
              if (hits.length === 0) return;

              draggingHand = true;
              dragPointerId = e.pointerId;
              isAutoRotatingHandRef.current = false;
              controls.enabled = false;
              dom.style.cursor = 'grabbing';
              try {
                dom.setPointerCapture(e.pointerId);
              } catch {
                // ignore unsupported pointer capture
              }

              // Choose exact polar ray-plane cranking when viewing angled/along wire,
              // or camera-projected perpendicular tangent drag when viewing nearly perpendicular (e.g. Top view)
              camera.getWorldDirection(camDir);
              usePolarMode = Math.abs(camDir.z) >= 0.28;
              prevClientX = e.clientX;
              prevClientY = e.clientY;

              if (usePolarMode) {
                wirePlane.setFromNormalAndCoplanarPoint(
                  new THREE.Vector3(0, 0, 1),
                  handPivotRef.current.position
                );
                if (raycaster.ray.intersectPlane(wirePlane, hitPt)) {
                  prevPolarAngle = Math.atan2(hitPt.y, hitPt.x);
                } else {
                  usePolarMode = false;
                }
              }
            };

            const onMove = (e: PointerEvent) => {
              if (!draggingHand) {
                // Desktop hover cursor affordance over draggable hand model
                if (
                  e.pointerType === 'mouse' &&
                  e.buttons === 0 &&
                  isHandDisplayedRef.current &&
                  handHitTargetsRef.current.length > 0
                ) {
                  const rect = dom.getBoundingClientRect();
                  if (
                    e.clientX >= rect.left &&
                    e.clientX <= rect.right &&
                    e.clientY >= rect.top &&
                    e.clientY <= rect.bottom
                  ) {
                    toNDC(e);
                    raycaster.setFromCamera(ndc, camera);
                    const over = raycaster.intersectObjects(handHitTargetsRef.current, true).length > 0;
                    dom.style.cursor = over ? 'grab' : '';
                  }
                }
                return;
              }
              if (dragPointerId !== null && e.pointerId !== dragPointerId) return;
              if (!handPivotRef.current) return;

              if (usePolarMode) {
                toNDC(e);
                raycaster.setFromCamera(ndc, camera);
                if (raycaster.ray.intersectPlane(wirePlane, hitPt)) {
                  const currAngle = Math.atan2(hitPt.y, hitPt.x);
                  let dAngle = currAngle - prevPolarAngle;
                  while (dAngle > Math.PI) dAngle -= Math.PI * 2;
                  while (dAngle < -Math.PI) dAngle += Math.PI * 2;
                  prevPolarAngle = currAngle;
                  handRollAngleRef.current += dAngle;
                  handPivotRef.current.rotation.z = handRollAngleRef.current;
                  syncHandRollDegFromRad(handRollAngleRef.current);
                }
              } else {
                const dx = e.clientX - prevClientX;
                const dy = e.clientY - prevClientY;
                prevClientX = e.clientX;
                prevClientY = e.clientY;

                // Project +Z roll tangent at the camera-facing side of the wire onto screen space
                const radX = camera.position.x;
                const radY = camera.position.y;
                const radLen = Math.hypot(radX, radY) || 1;
                // worldTan = (+Z) × radialTowardCam = (-radY / radLen, radX / radLen, 0)
                const tanX = -radY / radLen;
                const tanY = radX / radLen;

                const zAnchor = handPivotRef.current.position.z;
                p0.set((radX / radLen) * 0.6, (radY / radLen) * 0.6, zAnchor).project(camera);
                p1.set(
                  (radX / radLen) * 0.6 + tanX * 0.4,
                  (radY / radLen) * 0.6 + tanY * 0.4,
                  zAnchor
                ).project(camera);

                const rect = dom.getBoundingClientRect();
                const sx = (p1.x - p0.x) * (rect.width * 0.5);
                const sy = -(p1.y - p0.y) * (rect.height * 0.5);
                const sLen = Math.hypot(sx, sy);
                if (sLen > 1e-3) {
                  const projPx = (dx * sx + dy * sy) / sLen;
                  handRollAngleRef.current += projPx * 0.014;
                  handPivotRef.current.rotation.z = handRollAngleRef.current;
                  syncHandRollDegFromRad(handRollAngleRef.current);
                }
              }
            };

            const endHandDrag = () => {
              if (!draggingHand) return;
              if (dragPointerId !== null) {
                try {
                  if (dom.hasPointerCapture(dragPointerId)) {
                    dom.releasePointerCapture(dragPointerId);
                  }
                } catch {
                  // ignore
                }
              }
              draggingHand = false;
              dragPointerId = null;
              controls.enabled = true;
              dom.style.cursor = '';
            };
            endHandDragRef.current = endHandDrag;

            const onUp = (e: PointerEvent) => {
              if (dragPointerId !== null && e.pointerId !== dragPointerId) return;
              endHandDrag();
            };

            dom.addEventListener('pointerdown', onDown, true);
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
            window.addEventListener('blur', endHandDrag);

            return {
              onFrame: (dt) => {
                // Smoothly animate compass needle toward exact physical resultant direction
                if (needleRef.current) {
                  let diff = targetNeedleYawRef.current - currentNeedleYawRef.current;
                  while (diff > Math.PI) diff -= Math.PI * 2;
                  while (diff < -Math.PI) diff += Math.PI * 2;
                  currentNeedleYawRef.current += diff * Math.min(1, dt * 8.5);
                  needleRef.current.rotation.y = currentNeedleYawRef.current;
                }
                // Smoothly animate hand roll toward world-space preset posture when triggered by toggle/placement/current flip
                if (isAutoRotatingHandRef.current && handPivotRef.current) {
                  let diff = targetHandRollRef.current - handRollAngleRef.current;
                  while (diff > Math.PI) diff -= Math.PI * 2;
                  while (diff < -Math.PI) diff += Math.PI * 2;
                  if (Math.abs(diff) < 0.003) {
                    handRollAngleRef.current = targetHandRollRef.current;
                    isAutoRotatingHandRef.current = false;
                  } else {
                    handRollAngleRef.current += diff * Math.min(1, dt * 11);
                  }
                  handPivotRef.current.rotation.z = handRollAngleRef.current;
                  syncHandRollDegFromRad(handRollAngleRef.current);
                }
                tracerRef.current?.tick(dt, traceEnabledRef.current);
                // Animate current charge pulses along wire
                if (pulseActiveRef.current) {
                  const speed = 1.6 * pulseDirRef.current;
                  for (const m of pulsesRef.current) {
                    m.position.z += speed * dt;
                    if (m.position.z < OERSTED_NORTH_Z + 0.1) m.position.z = OERSTED_SOUTH_Z - 0.1;
                    if (m.position.z > OERSTED_SOUTH_Z - 0.1) m.position.z = OERSTED_NORTH_Z + 0.1;
                  }
                }
              },
              onCleanup: () => {
                endHandDrag();
                endHandDragRef.current = null;
                dom.removeEventListener('pointerdown', onDown, true);
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
                window.removeEventListener('blur', endHandDrag);
                groupRef.current = null;
                needleRef.current = null;
                handPivotRef.current = null;
                handHitTargetsRef.current = [];
                pulsesRef.current = [];
              },
            };
          }}
        />

        <div className="em-stage-bottom-left">
          <span className="em-status-pill">
            {hideResult ? '磁針偏轉已隱藏（請先預測）' : `磁針 N 極：${result.deflectionTextZh}`}
          </span>
          {isHandDisplayed && (
            <span className="em-status-pill em-chip-b">拖曳手勢繞導線旋轉</span>
          )}
        </div>

        <StageQuickToggles
          handActive={showRightHand}
          onToggleHand={() => setShowRightHand((v) => !v)}
          handLabel="右手握拳模型"
          powerActive={state.switchClosed}
          onTogglePower={() => setState((s) => ({ ...s, switchClosed: !s.switchClosed }))}
        />

        <PredictionOverlay
          prediction={prediction}
          label="磁針偏轉與磁場"
          onReveal={onRevealPrediction}
        />
        </>
      }
      controls={
        <>
        <div className="em-ctrl-group">
          <div className="em-ctrl-label">電源開關</div>
          <div className="em-btn-row">
            <button
              type="button"
              className={`em-btn ${state.switchClosed ? 'is-on' : 'is-primary'}`}
              onClick={() => setState((s) => ({ ...s, switchClosed: !s.switchClosed }))}
            >
              {state.switchClosed ? '切斷電路（斷電）' : '接通電路（通電）'}
            </button>
          </div>
          <div className="em-btn-row">
            <button
              type="button"
              className={`em-btn ${traceCurrent ? 'is-on' : ''}`}
              onClick={() => setTraceCurrent((v) => !v)}
            >
              {traceCurrent ? '停止追蹤電流' : '追蹤電流路徑（+ → −）'}
            </button>
          </div>
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">電流方向（導線沿南北放置）</div>
          <div className="em-seg">
            <button
              type="button"
              className={`em-seg-btn ${state.currentDir === 'S_TO_N' ? 'is-active' : ''}`}
              onClick={() => setState((s) => ({ ...s, currentDir: 'S_TO_N' }))}
            >
              南 → 北
            </button>
            <button
              type="button"
              className={`em-seg-btn ${state.currentDir === 'N_TO_S' ? 'is-active' : ''}`}
              onClick={() => setState((s) => ({ ...s, currentDir: 'N_TO_S' }))}
            >
              北 → 南
            </button>
          </div>
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">
            <span>電流大小</span>
            <span className="em-ctrl-val">{state.currentAmp.toFixed(1)} A（相對值）</span>
          </div>
          <input
            type="range"
            className="em-range"
            min={0.5}
            max={5.0}
            step={0.5}
            value={state.currentAmp}
            onChange={(e) => setState((s) => ({ ...s, currentAmp: Number(e.target.value) }))}
          />
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">指北針相對位置</div>
          <div className="em-seg">
            <button
              type="button"
              className={`em-seg-btn ${state.placement === 'below' ? 'is-active' : ''}`}
              onClick={() => setState((s) => ({ ...s, placement: 'below' }))}
            >
              導線正下方
            </button>
            <button
              type="button"
              className={`em-seg-btn ${state.placement === 'above' ? 'is-active' : ''}`}
              onClick={() => setState((s) => ({ ...s, placement: 'above' }))}
            >
              導線正上方
            </button>
          </div>

          <div className="em-ctrl-label" style={{ marginTop: 4 }}>
            <span>與導線距離</span>
            <span className="em-ctrl-val">{state.distanceCm.toFixed(1)} cm</span>
          </div>
          <input
            type="range"
            className="em-range"
            min={1.0}
            max={5.0}
            step={0.5}
            value={state.distanceCm}
            onChange={(e) => setState((s) => ({ ...s, distanceCm: Number(e.target.value) }))}
          />
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">顯示輔助</div>
          <div className="em-check-grid">
            <button
              type="button"
              className={`em-toggle-pill ${state.earthFieldEnabled ? 'is-active' : ''}`}
              onClick={() =>
                setState((s) => ({ ...s, earthFieldEnabled: !s.earthFieldEnabled }))
              }
            >
              地球磁場
            </button>
            <button
              type="button"
              className={`em-toggle-pill ${showField ? 'is-active' : ''}`}
              onClick={() => setShowField((v) => !v)}
            >
              顯示磁場
            </button>
            <button
              type="button"
              className={`em-toggle-pill ${showRightHand ? 'is-active' : ''}`}
              style={{ gridColumn: '1 / -1' }}
              onClick={() => setShowRightHand((v) => !v)}
            >
              右手握拳模型
            </button>
          </div>

          <div className="em-ctrl-label" style={{ marginTop: 6 }}>
            <span>手勢繞導線轉角</span>
            <span className="em-ctrl-val">{handRollDeg}°</span>
          </div>
          <input
            type="range"
            className="em-range"
            aria-label="手勢繞導線轉角"
            min={0}
            max={360}
            step={1}
            disabled={!isHandDisplayed}
            value={handRollDeg}
            onChange={(e) => {
              const deg = Number(e.target.value);
              const rad = THREE.MathUtils.degToRad(deg);
              lastSyncedRollDegRef.current = deg;
              setHandRollDeg(deg);
              isAutoRotatingHandRef.current = false;
              handRollAngleRef.current = rad;
              targetHandRollRef.current = rad;
              if (handPivotRef.current) {
                handPivotRef.current.rotation.z = rad;
              }
            }}
          />
        </div>

        <div className="em-readout-row">
          <span>偏轉觀察</span>
          <strong>{hideResult ? '已隱藏' : result.deflectionTextZh}</strong>
        </div>
        </>
      }
    />
  );
};
