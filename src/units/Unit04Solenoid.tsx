import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  analyzeSolenoid,
  CoilMode,
  DEFAULT_SOLENOID_STATE,
  generateCoilHelixPoints,
  generateFullCoilCircuitPath,
  generateSolenoidFieldLoops,
  getCoilGeometryParams,
  solenoidCompassAt,
  SolenoidState,
} from '../physics/solenoid';
import { PHYSICS_COLORS } from '../physics/constants';
import { CameraPreset, ThreeViewport } from '../components/ThreeViewport';
import { PredictionOverlay } from '../components/PredictionOverlay';
import { StageQuickToggles } from '../components/StageQuickToggles';
import { UnitWorkspaceLayout } from '../components/UnitWorkspaceLayout';
import {
  buildContinuousCoil2DPaths,
  CoilBackLayer,
  CoilFrontLayer,
} from '../components/ContinuousCoil2DSVG';
import {
  createBattery3D,
  createClosedFieldLoop3D,
  createCompass3D,
  createDetachedTangentArrow3D,
  getArrowColorHex,
  makeTextSprite,
  toThreeVec,
} from '../three/primitives';
import { createKeepOutAnchor } from '../three/labelManager';
import {
  createRightHandGripGLB,
  isRightHandLoaded,
  orientRightHandGrip,
  preloadRightHandGLB,
} from '../three/rightHand';
import { clearGroup } from '../three/webgl';
import { UnitCommonProps } from '../types/app';

const CAM_PRESETS: Record<string, CameraPreset> = {
  iso: { position: [4.6, 3.5, 9.2], target: [0, 0.45, 0] },
  side: { position: [0, 0.35, 9.2], target: [0, 0.35, 0] },
  leftEnd: { position: [-7.6, 0.25, 0.01], target: [0, 0.25, 0] },
  rightEnd: { position: [7.6, 0.25, 0.01], target: [0, 0.25, 0] },
  hand: { position: [1.8, 2.8, 8.8], target: [0, 1.15, 0] },
};

export const Unit04Solenoid: React.FC<UnitCommonProps> = ({
  theme,
  paused,
  resetSignal,
  prediction,
  onRevealPrediction,
  onRequestReset,
}) => {
  const [state, setState] = useState<SolenoidState>(DEFAULT_SOLENOID_STATE);
  const [viewDim, setViewDim] = useState<'3d' | '2d'>('3d');
  const [showFieldLines, setShowFieldLines] = useState(false);
  const [showPoles, setShowPoles] = useState(true);
  const [showRightHand, setShowRightHand] = useState(false);
  const [handReady, setHandReady] = useState(() => isRightHandLoaded('coil'));
  const [traceCurrent, setTraceCurrent] = useState(false);
  const [compassAngleDeg, setCompassAngleDeg] = useState(35);
  const [camKey, setCamKey] = useState<string>('iso');
  const [camTrigger, setCamTrigger] = useState(0);

  useEffect(() => {
    let active = true;
    preloadRightHandGLB('coil')
      .then(() => {
        if (active) setHandReady(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (resetSignal === 0) return;
    setState(DEFAULT_SOLENOID_STATE);
    setViewDim('3d');
    setShowFieldLines(false);
    setShowPoles(true);
    setShowRightHand(false);
    setTraceCurrent(false);
    setCompassAngleDeg(35);
    setCamKey('iso');
    setCamTrigger((t) => t + 1);
  }, [resetSignal]);

  const hideField = prediction.enabled && !prediction.revealed && prediction.hideField;
  const hidePoles = prediction.enabled && !prediction.revealed && prediction.hidePoles;

  const analysis = useMemo(() => analyzeSolenoid(state), [state]);
  const circuitPts = useMemo(() => generateFullCoilCircuitPath(state), [state]);
  const coilGeo = useMemo(() => getCoilGeometryParams(state), [state]);

  const compassPos = useMemo(() => {
    const rad = (compassAngleDeg * Math.PI) / 180;
    const rx = coilGeo.length * 0.5 + 1.35;
    const ry = coilGeo.radius + 0.95;
    return { x: rx * Math.cos(rad), y: ry * Math.sin(rad), z: 0 };
  }, [compassAngleDeg, coilGeo]);

  const compassReading = useMemo(
    () => solenoidCompassAt(compassPos, state),
    [compassPos, state]
  );

  const groupRef = useRef<THREE.Group | null>(null);
  const tracerMeshRef = useRef<THREE.Mesh | null>(null);
  const tracerCurveRef = useRef<THREE.CatmullRomCurve3 | null>(null);
  const tracerProgressRef = useRef<number>(0);
  const traceEnabledRef = useRef<boolean>(false);
  traceEnabledRef.current = viewDim === '3d' && traceCurrent && state.switchClosed;

  const rebuildScene = (group: THREE.Group) => {
    clearGroup(group);
    tracerMeshRef.current = null;
    tracerCurveRef.current = null;

    // 1. Continuous copper wire from Battery '+' -> Coil Helix -> Battery '-'
    const vecs = circuitPts.map(toThreeVec);
    const curve = new THREE.CatmullRomCurve3(vecs, false, 'catmullrom', 0.12);
    tracerCurveRef.current = curve;

    const wireMat = new THREE.MeshStandardMaterial({
      color: state.switchClosed ? PHYSICS_COLORS.copperHex : 0x78716c,
      metalness: 0.62,
      roughness: 0.3,
    });
    const wireTube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.max(96, vecs.length * 2), 0.055, 10, false),
      wireMat
    );
    group.add(wireTube);

    // Subtle translucent acrylic tube inside solenoid to clarify front vs back winding!
    if (state.mode !== 'single') {
      const coreTube = new THREE.Mesh(
        new THREE.CylinderGeometry(coilGeo.radius - 0.08, coilGeo.radius - 0.08, coilGeo.length + 0.12, 24),
        new THREE.MeshStandardMaterial({
          color: theme === 'light' ? 0xcbd5e1 : 0x334155,
          transparent: true,
          opacity: 0.24,
          roughness: 0.4,
        })
      );
      coreTube.rotation.z = Math.PI / 2;
      group.add(coreTube);
    }

    // 2. Battery placed directly at y = -2.15 connecting the two lead ends
    // batteryPolarity +1 => '+' on LEFT (-X), '-' on RIGHT (+X)
    const battery = createBattery3D(state.batteryPolarity, 0.55);
    battery.position.set(0, -2.15, 0);
    group.add(battery);

    // Keep-out obstacle protecting solenoid body so labels stay neatly clear of windings
    group.add(createKeepOutAnchor(44, 1.5));

    // 3. Detached Complete Tangent Current Arrows OUTSIDE the coil & leads (zero "beads on wire"!)
    if (state.switchClosed) {
      const iHex = getArrowColorHex('I', theme);
      const helixVecs = generateCoilHelixPoints(state, 28, true).map(toThreeVec);
      const helixCurve = new THREE.CatmullRomCurve3(helixVecs, false, 'catmullrom', 0.12);

      // Place cleanly spaced detached tangent arrows radially outside the coil surface!
      // Single loop: 4 arrows around circle (0°, 90°, 180°, 270°) so both side & end-face views are crystal clear.
      // Multi / Solenoid: clean front-facing (+Z) & top/bottom arrows along the actual helix tangent.
      if (state.mode === 'single') {
        const samples = [0.12, 0.37, 0.62, 0.87];
        for (const u of samples) {
          const pos = helixCurve.getPoint(u);
          const tan = helixCurve.getTangent(u).normalize();
          const out = new THREE.Vector3(0, pos.y, pos.z).normalize();
          group.add(
            createDetachedTangentArrow3D(pos, tan, out, {
              offsetDist: 0.24,
              length: 0.52,
              shaftRadius: 0.032,
              colorHex: iHex,
            })
          );
        }
      } else {
        const turns = coilGeo.effectiveTurns;
        // Pick up to 4 evenly distributed turns across the front (+Z) face + 2 on top/back for end-face readability
        const arrowCount = Math.min(4, turns);
        for (let k = 0; k < arrowCount; k++) {
          const turnIdx = arrowCount === 1 ? 0 : Math.round((k / (arrowCount - 1)) * (turns - 1));
          // In generateCoilHelixPoints, phi starts at -pi/2 (bottom); phi = 0 (front +Z) is at +0.25 of each turn!
          const uGeom = (turnIdx + 0.25) / turns;
          const uDir = state.batteryPolarity === 1 ? uGeom : 1 - uGeom;
          const clampedU = Math.max(0.03, Math.min(0.97, uDir));
          const pos = helixCurve.getPoint(clampedU);
          const tan = helixCurve.getTangent(clampedU).normalize();
          const out = new THREE.Vector3(0, pos.y, pos.z).normalize();
          group.add(
            createDetachedTangentArrow3D(pos, tan, out, {
              offsetDist: 0.22,
              length: 0.46,
              shaftRadius: 0.028,
              colorHex: iHex,
            })
          );
        }

        // Two additional radial arrows on top (+Y) and bottom (-Y) near center so end-face views clearly show CW/CCW!
        for (const phase of [0.5, 0.02]) {
          const midTurn = Math.floor(turns / 2);
          const uGeom = Math.min(0.96, (midTurn + phase) / turns);
          const uDir = state.batteryPolarity === 1 ? uGeom : 1 - uGeom;
          const pos = helixCurve.getPoint(uDir);
          const tan = helixCurve.getTangent(uDir).normalize();
          const out = new THREE.Vector3(0, pos.y, pos.z).normalize();
          group.add(
            createDetachedTangentArrow3D(pos, tan, out, {
              offsetDist: 0.22,
              length: 0.42,
              shaftRadius: 0.026,
              colorHex: iHex,
              registerKeepOut: false,
            })
          );
        }
      }

      // Two clean detached arrows on the bottom battery leads showing exact '+' exit & '-' entry
      const leadOutX = coilGeo.length * 0.5 + 0.35;
      const dirSign = state.batteryPolarity; // +1: flows left out of '+' (-X), up left lead, down right lead into '-' (+X)
      group.add(
        createDetachedTangentArrow3D(
          new THREE.Vector3(-leadOutX, -1.65, 0),
          new THREE.Vector3(0, dirSign, 0),
          new THREE.Vector3(-1, 0, 0),
          { offsetDist: 0.2, length: 0.46, shaftRadius: 0.028, colorHex: iHex, registerKeepOut: false }
        ),
        createDetachedTangentArrow3D(
          new THREE.Vector3(leadOutX, -1.65, 0),
          new THREE.Vector3(0, -dirSign, 0),
          new THREE.Vector3(1, 0, 0),
          { offsetDist: 0.2, length: 0.46, shaftRadius: 0.028, colorHex: iHex, registerKeepOut: false }
        )
      );

      // Glowing current tracer orb for "追蹤電流" mode (preserved intact!)
      const tracer = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 16, 16),
        new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: iHex,
          emissiveIntensity: 0.85,
        })
      );
      tracer.visible = traceCurrent;
      group.add(tracer);
      tracerMeshRef.current = tracer;
    }

    // 4. Closed 3D magnetic field lines (internal S -> N, external N -> S)
    if (showFieldLines && state.switchClosed && !hideField) {
      const bHex = getArrowColorHex('B', theme);
      const loops = generateSolenoidFieldLoops(state);
      for (const lp of loops) {
        group.add(
          createClosedFieldLoop3D(lp.points, lp.exteriorArrowIdx, lp.interiorArrowIdx, {
            colorHex: bHex,
            opacity: 0.72,
            showInteriorArrow: true,
          })
        );
      }
    }

    // 5. N / S magnetic pole badges derived strictly from analyzeSolenoid()
    if (showPoles && state.switchClosed && !hidePoles && analysis.nPoleEnd !== 'none') {
      const poleX = coilGeo.length * 0.5 + 0.58;
      const nX = analysis.nPoleEnd === 'left' ? -poleX : poleX;
      const sX = analysis.nPoleEnd === 'left' ? poleX : -poleX;

      const nTag = makeTextSprite('N 極', {
        color: '#FFFFFF',
        bgColor: 'rgba(239, 68, 68, 0.92)',
        borderColor: '#FCA5A5',
        scale: 0.54,
      });
      nTag.position.set(nX, coilGeo.radius + 0.68, 0);

      const sTag = makeTextSprite('S 極', {
        color: '#FFFFFF',
        bgColor: 'rgba(59, 130, 246, 0.92)',
        borderColor: '#93C5FD',
        scale: 0.54,
      });
      sTag.position.set(sX, coilGeo.radius + 0.68, 0);

      group.add(nTag, sTag);
    }

    // 6. GLB 3D Right-Hand Coil Grip (right-grip-coil.glb) aligned parallel to solenoid central axis
    // Elevated cleanly above the coil & top detached arrows so zero clipping occurs at any turn count or view angle.
    if (showRightHand && state.switchClosed && !hideField && !hidePoles && handReady) {
      const hand = createRightHandGripGLB('coil', { uniformScale: 12.0, theme });
      if (hand) {
        orientRightHandGrip(hand, analysis.internalFieldDir, { x: 0, y: 0, z: 1 });
        hand.position.set(0, coilGeo.radius + 1.62, 0.15);
        group.add(hand);
      }
    }

    // 7. Draggable / Adjustable 3D Compass around the coil
    const { root: compRoot, needleGroup } = createCompass3D(0.42);
    compRoot.position.set(compassPos.x, compassPos.y, compassPos.z);
    // Lay compass facing front (+Z) so needle moves cleanly in XY plane!
    compRoot.rotation.x = Math.PI / 2;
    if (state.switchClosed && !hideField && compassReading.strength > 1e-4) {
      const d = compassReading.dir;
      // After rotating compRoot by +90° around X, local +X is +X, local +Z is -Y -> needle rotates around local Y
      needleGroup.rotation.y = Math.atan2(d.y, d.x);
    } else if (hideField) {
      needleGroup.visible = false;
    }
    group.add(compRoot);
  };

  useEffect(() => {
    if (groupRef.current && viewDim === '3d') {
      rebuildScene(groupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, viewDim, showFieldLines, showPoles, showRightHand, handReady, traceCurrent, compassPos, hideField, hidePoles, theme]);

  // Synchronized 2D Exam View (Continuous Single-Wire Helical Circuit + Left/Right End-Face Insets)
  const render2DSVG = () => {
    const turns = coilGeo.effectiveTurns;
    const frontUp = analysis.frontCurrentDir === 'up';
    const nLeft = analysis.nPoleEnd === 'left';
    const centerX = 300;
    const midY = 160;
    const halfH = 46;
    const spanWidth = state.mode === 'single' ? 76 : state.mode === 'multi' ? 172 : 256;
    const coil2D = buildContinuousCoil2DPaths({
      centerX,
      spanWidth,
      midY,
      halfH,
      turns,
    });
    const leftX = coil2D.tubeLeft;
    const rightX = coil2D.tubeRight;
    const batY = 296;
    const leadLeftX = coil2D.leadLeft.x;
    const leadRightX = coil2D.leadRight.x;
    const leadBottomY = coil2D.leadLeft.y;
    const dropLeftX = Math.min(leadLeftX, 232);
    const dropRightX = Math.max(leadRightX, 368);
    const stepY = leadBottomY + 18;
    const wireStroke = state.switchClosed ? PHYSICS_COLORS.copper : '#64748b';
    const arrowColor = theme === 'light' ? '#D97706' : PHYSICS_COLORS.current;
    // Left vertical lead current direction: batteryPolarity +1 => '+' on left => flows UP (-90°); -1 => flows DOWN (+90°)
    const leftLeadAngle = state.batteryPolarity === 1 ? -90 : 90;
    const rightLeadAngle = state.batteryPolarity === 1 ? 90 : -90;
    const bottomLeftAngle = state.batteryPolarity === 1 ? 180 : 0;
    const bottomRightAngle = state.batteryPolarity === 1 ? 180 : 0;
    const leftLeadPath =
      dropLeftX < leadLeftX
        ? `M ${leadLeftX.toFixed(1)} ${leadBottomY.toFixed(1)} L ${leadLeftX.toFixed(1)} ${stepY.toFixed(1)} L ${dropLeftX.toFixed(1)} ${stepY.toFixed(1)} L ${dropLeftX.toFixed(1)} ${batY} L 265 ${batY}`
        : `M ${leadLeftX.toFixed(1)} ${leadBottomY.toFixed(1)} L ${leadLeftX.toFixed(1)} ${batY} L 265 ${batY}`;
    const rightLeadClosedPath =
      dropRightX > leadRightX
        ? `M 335 ${batY} L ${dropRightX.toFixed(1)} ${batY} L ${dropRightX.toFixed(1)} ${stepY.toFixed(1)} L ${leadRightX.toFixed(1)} ${stepY.toFixed(1)} L ${leadRightX.toFixed(1)} ${leadBottomY.toFixed(1)}`
        : `M 335 ${batY} L ${leadRightX.toFixed(1)} ${batY} L ${leadRightX.toFixed(1)} ${leadBottomY.toFixed(1)}`;
    const rightLeadUpperOpenPath =
      dropRightX > leadRightX
        ? `M ${dropRightX.toFixed(1)} ${batY - 52} L ${dropRightX.toFixed(1)} ${stepY.toFixed(1)} L ${leadRightX.toFixed(1)} ${stepY.toFixed(1)} L ${leadRightX.toFixed(1)} ${leadBottomY.toFixed(1)}`
        : `M ${leadRightX.toFixed(1)} ${batY - 52} L ${leadRightX.toFixed(1)} ${leadBottomY.toFixed(1)}`;

    return (
      <div className="em-2d-viewport">
        <svg viewBox="0 0 600 410">
          {/* Closed 2D magnetic field lines */}
          {showFieldLines && state.switchClosed && !hideField && (
            <g stroke={PHYSICS_COLORS.field} fill="none" strokeWidth={2} opacity={0.82}>
              {/* Internal straight field line */}
              <line x1={leftX - 55} y1={midY} x2={rightX + 55} y2={midY} />
              <polygon
                points="9,0 -6,-5 -6,5"
                fill={PHYSICS_COLORS.field}
                transform={`translate(300,${midY}) rotate(${nLeft ? 180 : 0})`}
              />
              {/* Top & bottom external return arcs */}
              {[66, 110].map((h, idx) => (
                <g key={idx}>
                  <path
                    d={`M ${leftX - 18} ${midY - 20} C ${leftX - 75} ${midY - h - 22}, ${rightX + 75} ${midY - h - 22}, ${rightX + 18} ${midY - 20}`}
                  />
                  <polygon
                    points="8,0 -5,-5 -5,5"
                    fill={PHYSICS_COLORS.field}
                    transform={`translate(300,${midY - h - 3}) rotate(${nLeft ? 0 : 180})`}
                  />
                  <path
                    d={`M ${leftX - 18} ${midY + 20} C ${leftX - 75} ${midY + h + 22}, ${rightX + 75} ${midY + h + 22}, ${rightX + 18} ${midY + 20}`}
                  />
                  <polygon
                    points="8,0 -5,-5 -5,5"
                    fill={PHYSICS_COLORS.field}
                    transform={`translate(300,${midY + h + 3}) rotate(${nLeft ? 0 : 180})`}
                  />
                </g>
              ))}
            </g>
          )}

          {/* 1. Back (dashed) segments of the single continuous helical wire */}
          <CoilBackLayer
            geo={coil2D}
            strokeColor={wireStroke}
            strokeWidth={state.mode === 'single' ? 4.2 : 3.4}
          />

          {/* 2. Translucent core cylinder (for multi-turn & solenoid to clarify front solid vs back dashed) */}
          {state.mode !== 'single' && (
            <rect
              x={leftX}
              y={midY - halfH + 3}
              width={rightX - leftX}
              height={(halfH - 3) * 2}
              rx={10}
              fill={theme === 'light' ? 'rgba(226, 232, 240, 0.72)' : 'rgba(30, 41, 59, 0.76)'}
              stroke="var(--border-strong)"
              strokeWidth={1.8}
            />
          )}

          {/* 3. Front (solid) segments + detached tangent current arrows */}
          <CoilFrontLayer
            geo={coil2D}
            strokeColor={wireStroke}
            arrowColor={arrowColor}
            currentDir={state.switchClosed ? (frontUp ? 'up' : 'down') : 'none'}
            strokeWidth={state.mode === 'single' ? 4.8 : 4.2}
          />

          {/* 4. Continuous Leads connecting coil ends directly to Battery '+' and '−' */}
          <path
            d={leftLeadPath}
            fill="none"
            stroke={wireStroke}
            strokeWidth={3.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {state.switchClosed ? (
            <path
              d={rightLeadClosedPath}
              fill="none"
              stroke={wireStroke}
              strokeWidth={3.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : (
            <>
              {/* Clear open-switch break on right lead when powered off */}
              <path
                d={`M 335 ${batY} L ${dropRightX.toFixed(1)} ${batY} L ${dropRightX.toFixed(1)} ${batY - 22}`}
                fill="none"
                stroke={wireStroke}
                strokeWidth={3.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={rightLeadUpperOpenPath}
                fill="none"
                stroke={wireStroke}
                strokeWidth={3.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <line
                x1={dropRightX}
                y1={batY - 22}
                x2={dropRightX + 18}
                y2={batY - 48}
                stroke="#f59e0b"
                strokeWidth={3.2}
                strokeLinecap="round"
              />
              <circle cx={dropRightX} cy={batY - 22} r={3.5} fill="#cbd5e1" />
              <circle cx={dropRightX} cy={batY - 52} r={3.5} fill="#cbd5e1" />
            </>
          )}

          {/* Detached current arrows beside left & right leads (clearly showing + -> coil -> -) */}
          {state.switchClosed && (
            <g>
              {/* Left vertical lead arrow (offset outside left) */}
              <g transform={`translate(${(dropLeftX - 15).toFixed(1)},${(((dropLeftX < leadLeftX ? stepY : leadBottomY) + batY) * 0.5).toFixed(1)}) rotate(${leftLeadAngle})`}>
                <line x1={-10} y1={0} x2={5} y2={0} stroke={arrowColor} strokeWidth={2.4} strokeLinecap="round" />
                <polygon points="10,0 1,-4.8 1,4.8" fill={arrowColor} />
              </g>
              {/* Right vertical lead arrow (offset outside right) */}
              <g transform={`translate(${(dropRightX + 15).toFixed(1)},${(((dropRightX > leadRightX ? stepY : leadBottomY) + batY) * 0.5).toFixed(1)}) rotate(${rightLeadAngle})`}>
                <line x1={-10} y1={0} x2={5} y2={0} stroke={arrowColor} strokeWidth={2.4} strokeLinecap="round" />
                <polygon points="10,0 1,-4.8 1,4.8" fill={arrowColor} />
              </g>
              {/* Bottom horizontal lead arrows */}
              {265 - dropLeftX > 28 && (
                <g transform={`translate(${((dropLeftX + 265) * 0.5).toFixed(1)},${batY + 15}) rotate(${bottomLeftAngle})`}>
                  <line x1={-9} y1={0} x2={5} y2={0} stroke={arrowColor} strokeWidth={2.2} strokeLinecap="round" />
                  <polygon points="9,0 1,-4.2 1,4.2" fill={arrowColor} />
                </g>
              )}
              {dropRightX - 335 > 28 && (
                <g transform={`translate(${((335 + dropRightX) * 0.5).toFixed(1)},${batY + 15}) rotate(${bottomRightAngle})`}>
                  <line x1={-9} y1={0} x2={5} y2={0} stroke={arrowColor} strokeWidth={2.2} strokeLinecap="round" />
                  <polygon points="9,0 1,-4.2 1,4.2" fill={arrowColor} />
                </g>
              )}
            </g>
          )}

          {/* Battery cell */}
          <rect x={265} y={batY - 16} width={70} height={32} rx={5} fill="#1e293b" stroke="#64748b" strokeWidth={2} />
          <text
            x={state.batteryPolarity === 1 ? 281 : 319}
            y={batY + 6}
            textAnchor="middle"
            fill="#FBBF24"
            fontWeight={800}
            fontSize={18}
          >
            +
          </text>
          <text
            x={state.batteryPolarity === 1 ? 319 : 281}
            y={batY + 6}
            textAnchor="middle"
            fill="#CBD5E1"
            fontWeight={800}
            fontSize={18}
          >
            −
          </text>

          {/* Wire continuity legend cue (solid front / dashed back) */}
          <g transform="translate(300, 344)">
            <line x1={-96} y1={0} x2={-70} y2={0} stroke={wireStroke} strokeWidth={3.5} strokeLinecap="round" />
            <text x={-64} y={4} fill="var(--text-secondary)" fontSize={12}>正面實線</text>
            <line x1={12} y1={0} x2={38} y2={0} stroke={wireStroke} strokeWidth={3} strokeDasharray="5 4" strokeLinecap="round" />
            <text x={44} y={4} fill="var(--text-secondary)" fontSize={12}>背面虛線</text>
          </g>

          {/* N / S Pole Labels */}
          {showPoles && state.switchClosed && !hidePoles && (
            <>
              <rect x={leftX - 58} y={midY - 18} width={38} height={36} rx={6} fill={nLeft ? PHYSICS_COLORS.poleN : PHYSICS_COLORS.poleS} />
              <text x={leftX - 39} y={midY + 7} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={20}>
                {nLeft ? 'N' : 'S'}
              </text>
              <rect x={rightX + 20} y={midY - 18} width={38} height={36} rx={6} fill={nLeft ? PHYSICS_COLORS.poleS : PHYSICS_COLORS.poleN} />
              <text x={rightX + 39} y={midY + 7} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={20}>
                {nLeft ? 'S' : 'N'}
              </text>
            </>
          )}

          {/* Left & Right End-Face Reading Insets */}
          {state.switchClosed && (
            <>
              <g transform="translate(86, 340)">
                <circle r={34} fill="var(--bg-surface)" stroke={arrowColor} strokeWidth={3} />
                <text y={-42} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
                  從左端面看
                </text>
                <text y={6} textAnchor="middle" fill={hidePoles ? '#fbbf24' : 'var(--text-primary)'} fontWeight={800} fontSize={15}>
                  {analysis.leftEndSense === 'CCW' ? '逆時針' : '順時針'}
                </text>
                <text y={24} textAnchor="middle" fill={nLeft ? PHYSICS_COLORS.poleN : PHYSICS_COLORS.poleS} fontWeight={800} fontSize={13}>
                  {hidePoles ? '?' : nLeft ? 'N 極' : 'S 極'}
                </text>
              </g>

              <g transform="translate(514, 340)">
                <circle r={34} fill="var(--bg-surface)" stroke={arrowColor} strokeWidth={3} />
                <text y={-42} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
                  從右端面看
                </text>
                <text y={6} textAnchor="middle" fill={hidePoles ? '#fbbf24' : 'var(--text-primary)'} fontWeight={800} fontSize={15}>
                  {analysis.rightEndSense === 'CCW' ? '逆時針' : '順時針'}
                </text>
                <text y={24} textAnchor="middle" fill={nLeft ? PHYSICS_COLORS.poleS : PHYSICS_COLORS.poleN} fontWeight={800} fontSize={13}>
                  {hidePoles ? '?' : nLeft ? 'S 極' : 'N 極'}
                </text>
              </g>
            </>
          )}
        </svg>
      </div>
    );
  };

  return (
    <UnitWorkspaceLayout
      controlsAriaLabel="螺線型線圈操作區"
      stage={
        <>
        <div className="em-stage-top-left">
          <span className="em-legend-chip em-chip-i">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.current }} />
            I 正面{analysis.frontCurrentDir === 'up' ? '向上' : analysis.frontCurrentDir === 'down' ? '向下' : '斷電'}
          </span>
          <span className="em-legend-chip em-chip-b">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.field }} />B 磁場
          </span>
          {!hidePoles && analysis.nPoleEnd !== 'none' && (
            <span className="em-legend-chip em-chip-n">
              {analysis.nPoleEnd === 'left' ? '左 N ／ 右 S' : '左 S ／ 右 N'}
            </span>
          )}
        </div>

        <div className="em-stage-top-right">
          {(
            [
              ['iso', '立體'],
              ['side', '側面'],
              ['leftEnd', '左端面'],
              ['rightEnd', '右端面'],
              ...(showRightHand ? ([['hand', '手勢視角']] as const) : []),
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              disabled={viewDim === '2d'}
              className={`em-cam-btn ${viewDim === '3d' && camKey === k ? 'is-active' : ''}`}
              onClick={() => {
                setCamKey(k);
                setCamTrigger((t) => t + 1);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {viewDim === '3d' ? (
          <ThreeViewport
            theme={theme}
            paused={paused}
            cameraPreset={CAM_PRESETS[camKey]}
            cameraTrigger={camTrigger}
            onDoubleReset={onRequestReset}
            fallback2D={render2DSVG()}
            onInit={({ scene }) => {
              const grp = new THREE.Group();
              scene.add(grp);
              groupRef.current = grp;
              rebuildScene(grp);
              return {
                onFrame: (dt) => {
                  if (traceEnabledRef.current && tracerMeshRef.current && tracerCurveRef.current) {
                    tracerProgressRef.current = (tracerProgressRef.current + dt * 0.22) % 1;
                    const pt = tracerCurveRef.current.getPoint(tracerProgressRef.current);
                    tracerMeshRef.current.position.copy(pt);
                    tracerMeshRef.current.visible = true;
                  } else if (tracerMeshRef.current) {
                    tracerMeshRef.current.visible = false;
                  }
                },
                onCleanup: () => {
                  groupRef.current = null;
                  tracerMeshRef.current = null;
                  tracerCurveRef.current = null;
                },
              };
            }}
          />
        ) : (
          render2DSVG()
        )}

        <div className="em-stage-bottom-left">
          <span className="em-status-pill">
            {hidePoles || hideField
              ? '端面判讀與磁極已隱藏（請先預測）'
              : state.switchClosed
                ? `左端面：${analysis.leftEndSense === 'CCW' ? '逆時針（N極）' : '順時針（S極）'} ｜ 右端面：${analysis.rightEndSense === 'CCW' ? '逆時針（N極）' : '順時針（S極）'}`
                : '電路已斷開'}
          </span>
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
          label="磁場與 N/S 磁極"
          onReveal={onRevealPrediction}
        />
        </>
      }
      controls={
        <>
        <div className="em-ctrl-group">
          <div className="em-ctrl-label">循序探索模型</div>
          <div className="em-seg">
            {(
              [
                ['single', 'A. 單匝'],
                ['multi', 'B. 多匝'],
                ['solenoid', 'C. 螺線管'],
              ] as [CoilMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                className={`em-seg-btn ${state.mode === m ? 'is-active' : ''}`}
                onClick={() =>
                  setState((s) => ({
                    ...s,
                    mode: m,
                    turns: m === 'single' ? 1 : m === 'multi' ? 3 : Math.max(6, s.turns),
                  }))
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">視圖模式</div>
          <div className="em-seg">
            <button
              type="button"
              className={`em-seg-btn ${viewDim === '3d' ? 'is-active' : ''}`}
              onClick={() => setViewDim('3d')}
            >
              3D 立體
            </button>
            <button
              type="button"
              className={`em-seg-btn ${viewDim === '2d' ? 'is-active' : ''}`}
              onClick={() => setViewDim('2d')}
            >
              2D 考題視圖
            </button>
          </div>
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">電池與電流路徑</div>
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
                setState((s) => ({
                  ...s,
                  batteryPolarity: s.batteryPolarity === 1 ? -1 : 1,
                }))
              }
            >
              反轉電池正負極
            </button>
          </div>
          <div className="em-btn-row">
            <button
              type="button"
              disabled={viewDim === '2d'}
              className={`em-btn ${traceCurrent ? 'is-on' : ''}`}
              onClick={() => setTraceCurrent((v) => !v)}
            >
              {traceCurrent ? '停止追蹤電流' : '追蹤電流路徑（+ → −）'}
            </button>
          </div>
        </div>

        {state.mode !== 'single' && (
          <div className="em-ctrl-group">
            <div className="em-ctrl-label">
              <span>線圈匝數</span>
              <span className="em-ctrl-val">{coilGeo.effectiveTurns} 匝</span>
            </div>
            <input
              type="range"
              className="em-range"
              min={state.mode === 'multi' ? 2 : 4}
              max={state.mode === 'multi' ? 5 : 12}
              step={1}
              value={coilGeo.effectiveTurns}
              onChange={(e) => setState((s) => ({ ...s, turns: Number(e.target.value) }))}
            />
          </div>
        )}

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">
            <span>周圍指北針位置</span>
            <span className="em-ctrl-val">{compassAngleDeg}°</span>
          </div>
          <input
            type="range"
            className="em-range"
            disabled={viewDim === '2d'}
            min={0}
            max={355}
            step={5}
            value={compassAngleDeg}
            onChange={(e) => setCompassAngleDeg(Number(e.target.value))}
          />
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">顯示輔助</div>
          <div className="em-check-grid">
            <button
              type="button"
              className={`em-toggle-pill ${showFieldLines ? 'is-active' : ''}`}
              onClick={() => setShowFieldLines((v) => !v)}
            >
              內外磁力線
            </button>
            <button
              type="button"
              className={`em-toggle-pill ${showPoles ? 'is-active' : ''}`}
              onClick={() => setShowPoles((v) => !v)}
            >
              N / S 磁極
            </button>
            <button
              type="button"
              disabled={viewDim === '2d'}
              className={`em-toggle-pill ${showRightHand ? 'is-active' : ''}`}
              onClick={() => setShowRightHand((v) => !v)}
            >
              右手握拳模型
            </button>
          </div>
        </div>
        </>
      }
    />
  );
};
