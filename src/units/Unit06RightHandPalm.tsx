import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  computePalmRule,
  DEFAULT_PALM_RULE_STATE,
  generatePalmDrill,
  MagnetOrientation,
  PalmRuleState,
  PalmTarget,
} from '../physics/rightHandPalm';
import { CARDINAL_LABELS_ZH, CARDINAL_SHORT_ZH, CardinalDir } from '../physics/vec3';
import { PHYSICS_COLORS } from '../physics/constants';
import { CameraPreset, ThreeViewport } from '../components/ThreeViewport';
import { PredictionOverlay } from '../components/PredictionOverlay';
import { StageQuickToggles } from '../components/StageQuickToggles';
import { UnitWorkspaceLayout } from '../components/UnitWorkspaceLayout';
import {
  createVectorArrow3D,
  getArrowColorHex,
  makeTextSprite,
  toThreeVec,
} from '../three/primitives';
import {
  createRightHandOpenPalmGLB,
  isRightHandLoaded,
  orientRightHandOpenPalm,
  preloadRightHandGLB,
} from '../three/rightHand';
import { CurrentTracer } from '../three/currentTracer';
import { clearGroup } from '../three/webgl';
import { UnitCommonProps } from '../types/app';

const CAM_PRESETS: Record<string, CameraPreset> = {
  iso: { position: [6.2, 3.6, 9.6], target: [1.35, 0.0, 0] },
  front: { position: [1.35, 0.25, 10.4], target: [1.35, 0.0, 0] },
  top: { position: [1.35, 10.4, 0.01], target: [1.35, 0.0, 0] },
  hand: { position: [5.8, 1.9, 5.8], target: [3.2, 0.0, 0.3] },
};

const HAND_FOCUS_CAM: CameraPreset = {
  position: [4.2, 1.3, 7.2],
  target: [0.35, -0.65, 0.45],
};

export const Unit06RightHandPalm: React.FC<UnitCommonProps> = ({
  theme,
  paused,
  resetSignal,
  prediction,
  onRevealPrediction,
  onRequestReset,
}) => {
  const [subMode, setSubMode] = useState<'lab' | 'drill'>('lab');
  const [viewDim, setViewDim] = useState<'3d' | 'handFocus' | '2d'>('3d');
  const [state, setState] = useState<PalmRuleState>(DEFAULT_PALM_RULE_STATE);
  const [showArrows, setShowArrows] = useState(true);
  const [showRightHand, setShowRightHand] = useState(true);
  const [traceCurrent, setTraceCurrent] = useState(true);
  const [handReady, setHandReady] = useState(() => isRightHandLoaded('palm'));
  const [camKey, setCamKey] = useState<string>('iso');
  const [camTrigger, setCamTrigger] = useState(0);
  const [dynamicHandCam, setDynamicHandCam] = useState<CameraPreset>(CAM_PRESETS.hand);
  const handWorldCenterRef = useRef<THREE.Vector3>(new THREE.Vector3(3.2, 0, 0.25));

  useEffect(() => {
    let active = true;
    preloadRightHandGLB('palm')
      .then(() => {
        if (active) setHandReady(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // 3-direction perpendicular drill state
  const [drillTarget, setDrillTarget] = useState<PalmTarget>('F');
  const [drillSeed, setDrillSeed] = useState(0);
  const [drillChoice, setDrillChoice] = useState<CardinalDir | null>(null);

  useEffect(() => {
    if (resetSignal === 0) return;
    setSubMode('lab');
    setViewDim('3d');
    setState(DEFAULT_PALM_RULE_STATE);
    setShowArrows(true);
    setShowRightHand(true);
    setTraceCurrent(true);
    setCamKey('iso');
    setCamTrigger((t) => t + 1);
  }, [resetSignal]);

  const hideForce = prediction.enabled && !prediction.revealed && prediction.hideForce;
  const hideField = prediction.enabled && !prediction.revealed && prediction.hideField;

  const result = useMemo(() => computePalmRule(state), [state]);
  const drillQ = useMemo(() => generatePalmDrill(drillTarget, drillSeed), [drillTarget, drillSeed]);

  const groupRef = useRef<THREE.Group | null>(null);
  const wireMovableRef = useRef<THREE.Group | null>(null);
  const tracerRef = useRef<CurrentTracer | null>(null);
  const traceEnabledRef = useRef<boolean>(false);
  traceEnabledRef.current =
    subMode === 'lab' && viewDim === '3d' && traceCurrent && state.switchClosed;
  const targetOffsetRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const currentOffsetRef = useRef<THREE.Vector3>(new THREE.Vector3());

  // Compute physical displacement offset of the movable copper rod along F direction!
  const computedTargetOffset = useMemo(() => {
    if (hideForce || result.forceMagnitude < 0.05) {
      return new THREE.Vector3(0, 0, 0);
    }
    const disp = Math.min(0.85, 0.35 + result.forceMagnitude * 0.14);
    return new THREE.Vector3(
      result.fUnit.x * disp,
      result.fUnit.y * disp,
      result.fUnit.z * disp
    );
  }, [result.fUnit, result.forceMagnitude, hideForce]);

  targetOffsetRef.current.copy(computedTargetOffset);

  const flipMagnetPoles = () => {
    setState((s) => {
      const swap: Record<MagnetOrientation, MagnetOrientation> = {
        N_TOP_S_BOT: 'S_TOP_N_BOT',
        S_TOP_N_BOT: 'N_TOP_S_BOT',
        N_LEFT_S_RIGHT: 'S_LEFT_N_RIGHT',
        S_LEFT_N_RIGHT: 'N_LEFT_S_RIGHT',
      };
      return { ...s, magnetOrientation: swap[s.magnetOrientation] };
    });
  };

  const toggleMagnetAxis = () => {
    setState((s) => ({
      ...s,
      magnetOrientation:
        s.magnetOrientation === 'N_TOP_S_BOT' || s.magnetOrientation === 'S_TOP_N_BOT'
          ? 'N_LEFT_S_RIGHT'
          : 'N_TOP_S_BOT',
    }));
  };

  const rebuildScene = (group: THREE.Group) => {
    clearGroup(group);
    wireMovableRef.current = null;
    tracerRef.current = null;

    // Optional "手勢特寫" mode: displays ONLY the GLB 3D Right-Hand Open Palm + I/B/F arrows cleanly at center
    if (viewDim === 'handFocus') {
      if (state.switchClosed && !hideForce && !hideField && result.isPerpendicularForHand && result.handBasis) {
        if (handReady) {
          const palmHand = createRightHandOpenPalmGLB({
            uniformScale: 10.6,
            theme,
            showArrows,
            showLabels: true,
          });
          if (palmHand) {
            orientRightHandOpenPalm(
              palmHand,
              result.handBasis.thumb,
              result.handBasis.fingers,
              result.handBasis.palm
            );
            palmHand.position.set(0, 0.35, 0);
            group.add(palmHand);
          }
        }
      } else {
        // Non-perpendicular or power-off: show pure physical arrows without unnatural hand pose
        if (!hideField) {
          group.add(
            createVectorArrow3D(new THREE.Vector3(0, 0, 0), toThreeVec(result.bUnit), 1.85, PHYSICS_COLORS.fieldHex, {
              label: 'B 磁場',
              labelColor: '#38BDF8',
              labelScale: 0.46,
            })
          );
        }
        if (state.switchClosed) {
          group.add(
            createVectorArrow3D(new THREE.Vector3(0, 0, 0), toThreeVec(result.iUnit), 1.75, PHYSICS_COLORS.currentHex, {
              label: 'I 電流',
              labelColor: '#FBBF24',
              labelScale: 0.46,
            })
          );
        }
        if (state.switchClosed && !hideForce && result.forceMagnitude > 0.05) {
          group.add(
            createVectorArrow3D(
              new THREE.Vector3(0, 0, 0),
              toThreeVec(result.fUnit),
              0.9 + result.sinTheta * 1.0,
              PHYSICS_COLORS.forceHex,
              { label: 'F 受力', labelColor: '#4ADE80', labelScale: 0.48 }
            )
          );
        }
      }
      return;
    }

    // 1. U-shaped Permanent Magnet oriented cleanly around the wire
    const isVertB =
      state.magnetOrientation === 'N_TOP_S_BOT' || state.magnetOrientation === 'S_TOP_N_BOT';
    const nIsFirst =
      state.magnetOrientation === 'N_TOP_S_BOT' || state.magnetOrientation === 'N_LEFT_S_RIGHT';

    const uMagnet = new THREE.Group();
    const nMat = new THREE.MeshStandardMaterial({
      color: PHYSICS_COLORS.poleNHex,
      roughness: 0.35,
      metalness: 0.2,
    });
    const sMat = new THREE.MeshStandardMaterial({
      color: PHYSICS_COLORS.poleSHex,
      roughness: 0.35,
      metalness: 0.2,
    });
    const yokeMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.45,
      metalness: 0.4,
    });

    if (isVertB) {
      // Top jaw (+Y = +1.45), Bottom jaw (-Y = -1.45), back yoke at -Z = -2.1
      const topJaw = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.46, 2.2), nIsFirst ? nMat : sMat);
      topJaw.position.set(0, 1.48, -0.35);
      const botJaw = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.46, 2.2), nIsFirst ? sMat : nMat);
      botJaw.position.set(0, -1.48, -0.35);
      const backYoke = new THREE.Mesh(new THREE.BoxGeometry(2.1, 3.42, 0.46), yokeMat);
      backYoke.position.set(0, 0, -1.55);
      uMagnet.add(topJaw, botJaw, backYoke);

      const topTag = makeTextSprite(nIsFirst ? 'N' : 'S', {
        color: '#fff',
        bgColor: nIsFirst ? 'rgba(239,68,68,0.92)' : 'rgba(59,130,246,0.92)',
        scale: 0.55,
      });
      topTag.position.set(0, 1.98, 0.2);
      const botTag = makeTextSprite(nIsFirst ? 'S' : 'N', {
        color: '#fff',
        bgColor: nIsFirst ? 'rgba(59,130,246,0.92)' : 'rgba(239,68,68,0.92)',
        scale: 0.55,
      });
      botTag.position.set(0, -1.98, 0.2);
      uMagnet.add(topTag, botTag);
    } else {
      // Left jaw (-X = -1.48), Right jaw (+X = +1.48), back yoke at -Z = -1.55
      const leftJaw = new THREE.Mesh(new THREE.BoxGeometry(0.46, 2.1, 2.2), nIsFirst ? nMat : sMat);
      leftJaw.position.set(-1.48, 0, -0.35);
      const rightJaw = new THREE.Mesh(new THREE.BoxGeometry(0.46, 2.1, 2.2), nIsFirst ? sMat : nMat);
      rightJaw.position.set(1.48, 0, -0.35);
      const backYoke = new THREE.Mesh(new THREE.BoxGeometry(3.42, 2.1, 0.46), yokeMat);
      backYoke.position.set(0, 0, -1.55);
      uMagnet.add(leftJaw, rightJaw, backYoke);

      const leftTag = makeTextSprite(nIsFirst ? 'N' : 'S', {
        color: '#fff',
        bgColor: nIsFirst ? 'rgba(239,68,68,0.92)' : 'rgba(59,130,246,0.92)',
        scale: 0.55,
      });
      leftTag.position.set(-1.98, 0.4, 0.2);
      const rightTag = makeTextSprite(nIsFirst ? 'S' : 'N', {
        color: '#fff',
        bgColor: nIsFirst ? 'rgba(59,130,246,0.92)' : 'rgba(239,68,68,0.92)',
        scale: 0.55,
      });
      rightTag.position.set(1.98, 0.4, 0.2);
      uMagnet.add(leftTag, rightTag);
    }
    group.add(uMagnet);

    const iHex = getArrowColorHex('I', theme);
    const bHex = getArrowColorHex('B', theme);
    const fHex = getArrowColorHex('F', theme);

    // 2. Uniform Magnetic Field B Arrows between magnet poles
    if (showArrows && !hideField) {
      const bDir = toThreeVec(result.bUnit);
      const offsets = isVertB
        ? [
            new THREE.Vector3(-0.65, -bDir.y * 0.9, -0.35),
            new THREE.Vector3(0.65, -bDir.y * 0.9, -0.35),
            new THREE.Vector3(0, -bDir.y * 0.9, 0.35),
          ]
        : [
            new THREE.Vector3(-bDir.x * 0.9, -0.6, -0.35),
            new THREE.Vector3(-bDir.x * 0.9, 0.6, -0.35),
            new THREE.Vector3(-bDir.x * 0.9, 0, 0.35),
          ];

      offsets.forEach((orig, idx) => {
        group.add(
          createVectorArrow3D(orig, bDir, 1.8, bHex, {
            shaftRadius: 0.032,
            headLength: 0.24,
            label: idx === 2 ? 'B 磁場' : undefined,
            labelColor: '#38BDF8',
          })
        );
      });
    }

    // 3. Movable Current-Carrying Conductor Rod + Detached I and F arrows
    const wireGrp = new THREE.Group();
    wireGrp.position.copy(currentOffsetRef.current);

    const rodDir = toThreeVec(result.wireAxisUnit);
    const rodLen = 3.1;
    const rodMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.082, rodLen, 18),
      new THREE.MeshStandardMaterial({
        color: state.switchClosed ? PHYSICS_COLORS.copperHex : 0x78716c,
        metalness: 0.65,
        roughness: 0.28,
      })
    );
    rodMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), rodDir);
    wireGrp.add(rodMesh);

    // Current-path tracer along the conductor rod itself (this unit draws no
    // external battery loop). rodDir is the +I direction and already flips
    // with currentSign, so the orb's travel reverses with the current.
    {
      const tracer = new CurrentTracer(getArrowColorHex('I', theme), 0.14);
      tracer.setPath(
        [rodDir.clone().multiplyScalar(-1.5), rodDir.clone().multiplyScalar(1.5)],
        0
      );
      wireGrp.add(tracer.mesh);
      tracerRef.current = tracer;
    }

    if (showArrows && state.switchClosed) {
      // Offset Gold Current arrow cleanly beside the conductor rod (never embedded inside the rod!)
      const sepDir =
        result.forceMagnitude > 0.05
          ? toThreeVec(result.fUnit).negate()
          : new THREE.Vector3(0, 1, 0).cross(rodDir);
      if (sepDir.lengthSq() < 1e-4) sepDir.set(1, 0, 0);
      sepDir.normalize();

      const iOrigin = rodDir.clone().multiplyScalar(-0.75).addScaledVector(sepDir, 0.26);
      const iLabel =
        result.cardinalI === '+z'
          ? 'I 電流 (⊙)'
          : result.cardinalI === '-z'
            ? 'I 電流 (⊗)'
            : 'I 電流';

      wireGrp.add(
        createVectorArrow3D(iOrigin, rodDir, 1.75, iHex, {
          shaftRadius: 0.048,
          label: iLabel,
          labelColor: '#FBBF24',
        })
      );
    }

    // Green Lorentz Force arrow F = I × B
    if (showArrows && state.switchClosed && !hideForce && result.forceMagnitude > 0.05) {
      const fDir = toThreeVec(result.fUnit);
      const fLen = 0.85 + result.sinTheta * 1.15;
      wireGrp.add(
        createVectorArrow3D(new THREE.Vector3(0, 0, 0), fDir, fLen, fHex, {
          shaftRadius: 0.056,
          headLength: 0.34,
          label: 'F 受力',
          labelColor: '#4ADE80',
        })
      );
    }

    group.add(wireGrp);
    wireMovableRef.current = wireGrp;

    // 4. GLB 3D Right-Hand Open Palm (right-open-palm.glb) — dynamically placed via actual 3D AABB
    // Guarantees zero penetration into the U-magnet or apparatus arrows across ALL 8 perpendicular orientations!
    if (
      showRightHand &&
      handReady &&
      state.switchClosed &&
      !hideForce &&
      !hideField &&
      result.isPerpendicularForHand &&
      result.handBasis
    ) {
      const palmHand = createRightHandOpenPalmGLB({
        uniformScale: 9.6,
        theme,
        showArrows,
        showLabels: true,
      });
      if (palmHand) {
        orientRightHandOpenPalm(
          palmHand,
          result.handBasis.thumb,
          result.handBasis.fingers,
          result.handBasis.palm
        );

        // Compute exact world-space 3D bounding box of the U-magnet + wire apparatus (using target displacement)
        const prevWirePos = wireGrp.position.clone();
        wireGrp.position.copy(targetOffsetRef.current);
        group.updateMatrixWorld(true);
        const apparatusBox = new THREE.Box3().setFromObject(group);
        wireGrp.position.copy(prevWirePos);

        // Compute exact 3D bounding box of the rotated GLB hand + its attached I/B/F arrows
        palmHand.position.set(0, 0, 0);
        palmHand.updateMatrixWorld(true);
        const handBox = new THREE.Box3().setFromObject(palmHand);

        // Place hand cleanly to the right (+X) of the apparatus with explicit safety gap,
        // keeping vertical & depth centers aligned near the apparatus for clear visual correspondence!
        const safeGapX = 0.58;
        const shiftX = apparatusBox.max.x + safeGapX - handBox.min.x;
        const handCenterY = (handBox.min.y + handBox.max.y) * 0.5;
        const handCenterZ = (handBox.min.z + handBox.max.z) * 0.5;
        palmHand.position.set(shiftX, -handCenterY, 0.25 - handCenterZ);
        group.add(palmHand);

        // Save actual world center of placed hand so "手勢視角" always frames it squarely
        palmHand.updateMatrixWorld(true);
        const placedBox = new THREE.Box3().setFromObject(palmHand);
        placedBox.getCenter(handWorldCenterRef.current);
      }
    }
  };

  useEffect(() => {
    if (groupRef.current && subMode === 'lab' && (viewDim === '3d' || viewDim === 'handFocus')) {
      rebuildScene(groupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, showArrows, showRightHand, handReady, hideField, hideForce, theme, subMode, viewDim]);

  // Helper to draw a directional cardinal symbol in 2D SVG with guaranteed non-overlapping labels
  const renderCardinalVectorSVG = (
    cx: number,
    cy: number,
    dir: CardinalDir | null,
    color: string,
    label: string,
    radius = 64,
    occupiedDirs: (CardinalDir | null)[] = []
  ) => {
    if (!dir) return null;
    if (dir === '+z' || dir === '-z') {
      // Pick a diagonal quadrant for the ⊙/⊗ label that avoids any drawn arrows
      const hasRight = occupiedDirs.includes('+x');
      const hasLeft = occupiedDirs.includes('-x');
      const hasUp = occupiedDirs.includes('+y');
      const hasDown = occupiedDirs.includes('-y');

      let ox = 28;
      let oy = -22;
      let anchor: 'start' | 'end' = 'start';
      if (!hasRight && !hasUp) {
        ox = 28;
        oy = -22;
        anchor = 'start';
      } else if (!hasLeft && !hasUp) {
        ox = -28;
        oy = -22;
        anchor = 'end';
      } else if (!hasRight && !hasDown) {
        ox = 28;
        oy = 30;
        anchor = 'start';
      } else {
        ox = -28;
        oy = 30;
        anchor = 'end';
      }

      return (
        <g>
          <circle cx={cx} cy={cy} r={20} fill="var(--bg-surface)" stroke={color} strokeWidth={3.5} />
          {dir === '+z' ? (
            <circle cx={cx} cy={cy} r={6} fill={color} />
          ) : (
            <g stroke={color} strokeWidth={3.2} strokeLinecap="round">
              <line x1={cx - 10} y1={cy - 10} x2={cx + 10} y2={cy + 10} />
              <line x1={cx + 10} y1={cy - 10} x2={cx - 10} y2={cy + 10} />
            </g>
          )}
          <text x={cx + ox} y={cy + oy} textAnchor={anchor} fill={color} fontWeight={800} fontSize={15}>
            {label} ({dir === '+z' ? '⊙' : '⊗'})
          </text>
        </g>
      );
    }
    const dx = dir === '+x' ? 1 : dir === '-x' ? -1 : 0;
    const dy = dir === '+y' ? -1 : dir === '-y' ? 1 : 0;
    const x2 = cx + dx * radius;
    const y2 = cy + dy * radius;
    const ang = (Math.atan2(dy, dx) * 180) / Math.PI;

    // Place label strictly beyond the arrowhead with direction-aware textAnchor so it never overlaps the shaft
    const labelX = dx !== 0 ? x2 + dx * 16 : x2;
    const labelY = dy !== 0 ? y2 + dy * 22 + (dy > 0 ? 5 : 0) : y2 + 5;
    const anchor: 'start' | 'end' | 'middle' = dx > 0 ? 'start' : dx < 0 ? 'end' : 'middle';

    return (
      <g>
        <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={color} strokeWidth={5} strokeLinecap="round" />
        <polygon
          points="12,0 -6,-7 -6,7"
          fill={color}
          transform={`translate(${x2},${y2}) rotate(${ang})`}
        />
        <text
          x={labelX}
          y={labelY}
          textAnchor={anchor}
          fill={color}
          fontWeight={800}
          fontSize={16}
        >
          {label}
        </text>
      </g>
    );
  };

  const render2DExamSVG = () => {
    const isVertB =
      state.magnetOrientation === 'N_TOP_S_BOT' || state.magnetOrientation === 'S_TOP_N_BOT';
    const nFirst =
      state.magnetOrientation === 'N_TOP_S_BOT' || state.magnetOrientation === 'N_LEFT_S_RIGHT';
    const cx = 260;
    const cy = 190;
    const occupied: (CardinalDir | null)[] = [
      hideField ? null : result.cardinalB,
      state.switchClosed && !hideForce ? result.cardinalF : null,
    ];

    return (
      <div className="em-2d-viewport">
        <svg viewBox="0 0 520 380">
          {/* Magnet poles with generous clearance from B/F arrows & labels */}
          {isVertB ? (
            <>
              <rect x={170} y={14} width={180} height={42} rx={6} fill={nFirst ? PHYSICS_COLORS.poleN : PHYSICS_COLORS.poleS} />
              <text x={260} y={42} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={22}>
                {nFirst ? 'N' : 'S'}
              </text>
              <rect x={170} y={324} width={180} height={42} rx={6} fill={nFirst ? PHYSICS_COLORS.poleS : PHYSICS_COLORS.poleN} />
              <text x={260} y={352} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={22}>
                {nFirst ? 'S' : 'N'}
              </text>
            </>
          ) : (
            <>
              <rect x={18} y={110} width={50} height={160} rx={6} fill={nFirst ? PHYSICS_COLORS.poleN : PHYSICS_COLORS.poleS} />
              <text x={43} y={198} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={22}>
                {nFirst ? 'N' : 'S'}
              </text>
              <rect x={452} y={110} width={50} height={160} rx={6} fill={nFirst ? PHYSICS_COLORS.poleS : PHYSICS_COLORS.poleN} />
              <text x={477} y={198} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={22}>
                {nFirst ? 'S' : 'N'}
              </text>
            </>
          )}

          {/* B arrow */}
          {!hideField && renderCardinalVectorSVG(cx, cy, result.cardinalB, PHYSICS_COLORS.field, 'B 磁場', 74, occupied)}
          {/* F arrow */}
          {state.switchClosed && !hideForce && result.cardinalF &&
            renderCardinalVectorSVG(cx, cy, result.cardinalF, PHYSICS_COLORS.force, 'F 受力', 78, occupied)}
          {/* I symbol/arrow */}
          {state.switchClosed &&
            (result.cardinalI ? (
              renderCardinalVectorSVG(cx, cy, result.cardinalI, PHYSICS_COLORS.current, 'I 電流', 68, occupied)
            ) : (
              <text x={cx} y={cy - 34} textAnchor="middle" fill={PHYSICS_COLORS.current} fontWeight={700} fontSize={14}>
                夾角 {Math.round(result.angleIBDeg)}°
              </text>
            ))}

          {(!state.switchClosed || result.forceMagnitude === 0) && !hideForce && (
            <text x={cx} y={298} textAnchor="middle" fill="var(--text-secondary)" fontWeight={700} fontSize={14}>
              {!state.switchClosed ? '未通電：無磁力（F = 0）' : '電流與磁場平行（同向或反向）：磁力為零（F = 0）'}
            </text>
          )}
        </svg>
      </div>
    );
  };

  const renderDrillStage = () => {
    const showI = drillTarget !== 'I' || drillChoice !== null;
    const showB = drillTarget !== 'B' || drillChoice !== null;
    const showF = drillTarget !== 'F' || drillChoice !== null;
    const isCorrect = drillChoice === drillQ.answer;
    const occupied: (CardinalDir | null)[] = [
      showI ? drillQ.dirI : null,
      showB ? drillQ.dirB : null,
      showF ? drillQ.dirF : null,
    ];

    return (
      <div className="em-2d-viewport" style={{ flexDirection: 'column', gap: 10 }}>
        <svg viewBox="0 0 500 340" style={{ maxHeight: 310 }}>
          <rect x={16} y={16} width={468} height={308} rx={12} fill="var(--bg-surface)" stroke="var(--border-subtle)" />
          <text x={250} y={46} textAnchor="middle" fill="var(--text-primary)" fontWeight={800} fontSize={15}>
            三方向互相垂直｜請判斷「
            {drillTarget === 'F' ? '受力 F' : drillTarget === 'B' ? '磁場 B' : '電流 I'}
            」方向
          </text>
          {showB && renderCardinalVectorSVG(250, 184, drillQ.dirB, PHYSICS_COLORS.field, 'B 磁場', 74, occupied)}
          {showF && renderCardinalVectorSVG(250, 184, drillQ.dirF, PHYSICS_COLORS.force, 'F 受力', 78, occupied)}
          {showI && renderCardinalVectorSVG(250, 184, drillQ.dirI, PHYSICS_COLORS.current, 'I 電流', 70, occupied)}
        </svg>

        {drillChoice && (
          <div className="em-status-pill" style={{ borderColor: isCorrect ? PHYSICS_COLORS.force : PHYSICS_COLORS.poleN }}>
            {isCorrect
              ? `答對了！正確答案：${CARDINAL_LABELS_ZH[drillQ.answer]}`
              : `再想想！正確答案是 ${CARDINAL_LABELS_ZH[drillQ.answer]}（I=${CARDINAL_SHORT_ZH[drillQ.dirI]}、B=${CARDINAL_SHORT_ZH[drillQ.dirB]} → F=${CARDINAL_SHORT_ZH[drillQ.dirF]}）`}
          </div>
        )}
      </div>
    );
  };

  return (
    <UnitWorkspaceLayout
      controlsAriaLabel="右手開掌定則操作區"
      stage={
        <>
        <div className="em-stage-top-left">
          <span className="em-legend-chip em-chip-i">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.current }} />I 電流（拇指）
          </span>
          <span className="em-legend-chip em-chip-b">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.field }} />B 磁場（四指）
          </span>
          <span className="em-legend-chip em-chip-f">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.force }} />F 受力（掌心）
          </span>
        </div>

        {subMode === 'lab' && (
          <div className="em-stage-top-right">
            {(
              [
                ['iso', '立體'],
                ['front', '正視'],
                ['top', '俯視'],
                ...(showRightHand ? ([['hand', '手勢視角']] as const) : []),
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                disabled={viewDim !== '3d'}
                className={`em-cam-btn ${viewDim === '3d' && camKey === k ? 'is-active' : ''}`}
                onClick={() => {
                  if (k === 'hand') {
                    const c = handWorldCenterRef.current;
                    setDynamicHandCam({
                      position: [c.x + 2.6, c.y + 1.8, c.z + 5.6],
                      target: [c.x, c.y, c.z],
                    });
                  }
                  setCamKey(k);
                  setCamTrigger((t) => t + 1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {subMode === 'lab' ? (
          viewDim === '3d' || viewDim === 'handFocus' ? (
            <ThreeViewport
              theme={theme}
              paused={paused}
              cameraPreset={
                viewDim === 'handFocus'
                  ? HAND_FOCUS_CAM
                  : camKey === 'hand'
                    ? dynamicHandCam
                    : CAM_PRESETS[camKey]
              }
              cameraTrigger={camTrigger + (viewDim === 'handFocus' ? 1000 : 0)}
              onDoubleReset={onRequestReset}
              fallback2D={render2DExamSVG()}
              onInit={({ scene }) => {
                const grp = new THREE.Group();
                scene.add(grp);
                groupRef.current = grp;
                rebuildScene(grp);
                return {
                  onFrame: (dt) => {
                    tracerRef.current?.tick(dt, traceEnabledRef.current);
                    if (wireMovableRef.current) {
                      currentOffsetRef.current.lerp(targetOffsetRef.current, Math.min(1, dt * 6));
                      wireMovableRef.current.position.copy(currentOffsetRef.current);
                    }
                  },
                  onCleanup: () => {
                    groupRef.current = null;
                    wireMovableRef.current = null;
                    tracerRef.current = null;
                  },
                };
              }}
            />
          ) : (
            render2DExamSVG()
          )
        ) : (
          renderDrillStage()
        )}

        {subMode === 'lab' && (
          <div className="em-stage-bottom-left">
            <span className="em-status-pill">
              {hideForce
                ? '受力方向已隱藏（請用右手開掌預測）'
                : !state.switchClosed
                  ? '斷電：無電流，導線不受此磁力（F = 0）'
                  : result.forceMagnitude === 0
                    ? '導線與磁場平行（同向或反向）：磁力為零（F = 0）'
                    : result.isPerpendicularForHand
                      ? `I ⟂ B（垂直最大磁力）｜受力 F：${result.cardinalF ? CARDINAL_LABELS_ZH[result.cardinalF] : '垂直於 I 與 B'}`
                      : `斜交夾角 ${Math.round(result.angleIBDeg)}°：磁力減弱為最大值的 ${Math.round(result.sinTheta * 100)}%（以箭頭呈現）`}
            </span>
          </div>
        )}

        {subMode === 'lab' && (
          <StageQuickToggles
            handActive={showRightHand}
            onToggleHand={() => setShowRightHand((v) => !v)}
            handLabel="3D 右手開掌"
            powerActive={state.switchClosed}
            onTogglePower={() => setState((s) => ({ ...s, switchClosed: !s.switchClosed }))}
          />
        )}

        {subMode === 'lab' && (
          <PredictionOverlay
            prediction={prediction}
            label="受力方向 F"
            onReveal={onRevealPrediction}
          />
        )}
        </>
      }
      controls={
        <>
        <div className="em-ctrl-group">
          <div className="em-ctrl-label">功能切換</div>
          <div className="em-seg">
            <button
              type="button"
              className={`em-seg-btn ${subMode === 'lab' ? 'is-active' : ''}`}
              onClick={() => setSubMode('lab')}
            >
              互動實驗室
            </button>
            <button
              type="button"
              className={`em-seg-btn ${subMode === 'drill' ? 'is-active' : ''}`}
              onClick={() => {
                setSubMode('drill');
                setDrillChoice(null);
              }}
            >
              三方向預測練習
            </button>
          </div>
        </div>

        {subMode === 'lab' ? (
          <>
            <div className="em-ctrl-group">
              <div className="em-ctrl-label">視圖模式</div>
              <div className="em-seg">
                <button
                  type="button"
                  className={`em-seg-btn ${viewDim === '3d' ? 'is-active' : ''}`}
                  onClick={() => setViewDim('3d')}
                >
                  3D 實驗
                </button>
                <button
                  type="button"
                  disabled={viewDim === '2d'}
                  className={`em-seg-btn ${viewDim === 'handFocus' ? 'is-active' : ''}`}
                  onClick={() => setViewDim('handFocus')}
                >
                  手勢特寫
                </button>
                <button
                  type="button"
                  className={`em-seg-btn ${viewDim === '2d' ? 'is-active' : ''}`}
                  onClick={() => setViewDim('2d')}
                >
                  2D 考題圖
                </button>
              </div>
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">核心實驗操作</div>
              <div className="em-btn-row">
                <button
                  type="button"
                  className={`em-btn ${state.switchClosed ? 'is-on' : 'is-primary'}`}
                  onClick={() => setState((s) => ({ ...s, switchClosed: !s.switchClosed }))}
                >
                  {state.switchClosed ? '斷電' : '通電'}
                </button>
                <button
                  type="button"
                  className="em-btn"
                  onClick={() =>
                    setState((s) => ({ ...s, currentSign: s.currentSign === 1 ? -1 : 1 }))
                  }
                >
                  反轉電流 I
                </button>
              </div>
              <div className="em-btn-row">
                <button type="button" className="em-btn" onClick={flipMagnetPoles}>
                  交換磁鐵 N / S 極
                </button>
                <button type="button" className="em-btn" onClick={toggleMagnetAxis}>
                  上下／左右磁場
                </button>
              </div>
              <div className="em-btn-row">
                <button
                  type="button"
                  disabled={viewDim !== '3d'}
                  className={`em-btn ${traceCurrent ? 'is-on' : ''}`}
                  onClick={() => setTraceCurrent((v) => !v)}
                >
                  {traceCurrent ? '停止追蹤電流' : '追蹤電流路徑（+ → −）'}
                </button>
              </div>
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">
                <span>導線與磁場夾角</span>
                <span className="em-ctrl-val">{state.wireAngleDeg}°</span>
              </div>
              <input
                type="range"
                className="em-range"
                min={0}
                max={180}
                step={5}
                value={state.wireAngleDeg}
                onChange={(e) =>
                  setState((s) => ({ ...s, wireAngleDeg: Number(e.target.value) }))
                }
              />
              <div className="em-btn-row">
                <button
                  type="button"
                  className={`em-btn ${state.wireAngleDeg === 0 ? 'is-active' : ''}`}
                  style={{ whiteSpace: 'nowrap', fontSize: '0.86em', padding: '6px 6px' }}
                  onClick={() => setState((s) => ({ ...s, wireAngleDeg: 0 }))}
                >
                  0° 同向平行
                </button>
                <button
                  type="button"
                  className={`em-btn ${state.wireAngleDeg === 90 ? 'is-active' : ''}`}
                  style={{ whiteSpace: 'nowrap', fontSize: '0.86em', padding: '6px 6px' }}
                  onClick={() => setState((s) => ({ ...s, wireAngleDeg: 90 }))}
                >
                  90° 互相垂直
                </button>
                <button
                  type="button"
                  className={`em-btn ${state.wireAngleDeg === 180 ? 'is-active' : ''}`}
                  style={{ whiteSpace: 'nowrap', fontSize: '0.86em', padding: '6px 6px' }}
                  onClick={() => setState((s) => ({ ...s, wireAngleDeg: 180 }))}
                >
                  180° 反向平行
                </button>
              </div>
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">顯示輔助</div>
              <div className="em-check-grid">
                <button
                  type="button"
                  className={`em-toggle-pill ${showArrows ? 'is-active' : ''}`}
                  onClick={() => setShowArrows((v) => !v)}
                >
                  I / B / F 箭頭
                </button>
                <button
                  type="button"
                  disabled={viewDim === '2d'}
                  className={`em-toggle-pill ${showRightHand ? 'is-active' : ''}`}
                  onClick={() => setShowRightHand((v) => !v)}
                >
                  3D 右手開掌
                </button>
              </div>
              <button
                type="button"
                className="em-btn"
                style={{ marginTop: 4 }}
                onClick={() => setState(DEFAULT_PALM_RULE_STATE)}
              >
                一鍵重設實驗
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="em-ctrl-group">
              <div className="em-ctrl-label">選擇反推題型（限三者垂直唯一解）</div>
              <div className="em-seg">
                {(
                  [
                    ['F', '判受力 F'],
                    ['B', '判磁場 B'],
                    ['I', '判電流 I'],
                  ] as [PalmTarget, string][]
                ).map(([t, lbl]) => (
                  <button
                    key={t}
                    type="button"
                    className={`em-seg-btn ${drillTarget === t ? 'is-active' : ''}`}
                    onClick={() => {
                      setDrillTarget(t);
                      setDrillChoice(null);
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">請選擇答案方向</div>
              <div className="em-check-grid">
                {drillQ.options.map((opt) => {
                  const chosen = drillChoice === opt;
                  const right = drillChoice !== null && opt === drillQ.answer;
                  const wrong = chosen && opt !== drillQ.answer;
                  return (
                    <button
                      key={opt}
                      type="button"
                      className={`em-btn ${right ? 'is-primary' : ''} ${wrong ? 'is-on' : ''}`}
                      onClick={() => setDrillChoice(opt)}
                    >
                      {CARDINAL_SHORT_ZH[opt]}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="em-btn is-active"
                style={{ marginTop: 6 }}
                onClick={() => {
                  setDrillSeed((s) => s + 1);
                  setDrillChoice(null);
                }}
              >
                下一題（隨機垂直情境）
              </button>
            </div>
          </>
        )}
        </>
      }
    />
  );
};
