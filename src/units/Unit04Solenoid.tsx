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
  iso: { position: [4.6, 3.4, 9.0], target: [0, 0.25, 0] },
  side: { position: [0, 0.25, 9.2], target: [0, 0.25, 0] },
  leftEnd: { position: [-7.6, 0.2, 0.01], target: [0, 0.2, 0] },
  rightEnd: { position: [7.6, 0.2, 0.01], target: [0, 0.2, 0] },
  hand: { position: [1.8, 2.3, 8.2], target: [0, 0.75, 0] },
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
  const [showFieldLines, setShowFieldLines] = useState(true);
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
    setShowFieldLines(true);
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
  traceEnabledRef.current = traceCurrent && state.switchClosed;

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
    // Placed cleanly above the coil with matching reference helix inside its grip hollow (zero coil clipping!)
    if (showRightHand && state.switchClosed && !hideField && !hidePoles && handReady) {
      const hand = createRightHandGripGLB('coil', { uniformScale: 12.0, theme });
      if (hand) {
        orientRightHandGrip(hand, analysis.internalFieldDir, { x: 0, y: 0, z: 1 });
        hand.position.set(0, coilGeo.radius + 1.18, 0.15);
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

  // Synchronized 2D Exam View (Side View + Left/Right End-Face Insets)
  const render2DSVG = () => {
    const turns = coilGeo.effectiveTurns;
    const frontUp = analysis.frontCurrentDir === 'up';
    const nLeft = analysis.nPoleEnd === 'left';
    const leftX = 165;
    const rightX = 435;
    const midY = 170;
    const coilH = 92;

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
              {[68, 118].map((h, idx) => (
                <g key={idx}>
                  <path
                    d={`M ${leftX - 18} ${midY - 22} C ${leftX - 75} ${midY - h - 25}, ${rightX + 75} ${midY - h - 25}, ${rightX + 18} ${midY - 22}`}
                  />
                  <polygon
                    points="8,0 -5,-5 -5,5"
                    fill={PHYSICS_COLORS.field}
                    transform={`translate(300,${midY - h - 4}) rotate(${nLeft ? 0 : 180})`}
                  />
                  <path
                    d={`M ${leftX - 18} ${midY + 22} C ${leftX - 75} ${midY + h + 25}, ${rightX + 75} ${midY + h + 25}, ${rightX + 18} ${midY + 22}`}
                  />
                  <polygon
                    points="8,0 -5,-5 -5,5"
                    fill={PHYSICS_COLORS.field}
                    transform={`translate(300,${midY + h + 4}) rotate(${nLeft ? 0 : 180})`}
                  />
                </g>
              ))}
            </g>
          )}

          {/* Core tube */}
          <rect
            x={leftX - 8}
            y={midY - coilH / 2}
            width={rightX - leftX + 16}
            height={coilH}
            rx={10}
            fill="var(--bg-elevated)"
            stroke="var(--border-strong)"
            strokeWidth={2}
          />

          {/* Coil front windings + directional arrows */}
          {Array.from({ length: turns }).map((_, i) => {
            const x =
              turns === 1
                ? 300
                : leftX + 12 + (i / (turns - 1)) * (rightX - leftX - 24);
            return (
              <g key={i}>
                <line
                  x1={x}
                  y1={midY - coilH / 2 - 4}
                  x2={x}
                  y2={midY + coilH / 2 + 4}
                  stroke={PHYSICS_COLORS.current}
                  strokeWidth={5}
                  strokeLinecap="round"
                />
                {state.switchClosed && (
                  <polygon
                    points="0,-9 -6,5 6,5"
                    fill="#FEF08A"
                    transform={`translate(${x},${midY}) rotate(${frontUp ? 0 : 180})`}
                  />
                )}
              </g>
            );
          })}

          {/* Leads & Battery below */}
          <path
            d={`M ${leftX + 12} ${midY + coilH / 2 + 4} L ${leftX + 12} 310 L 265 310 M 335 310 L ${rightX - 12} 310 L ${rightX - 12} ${midY + coilH / 2 + 4}`}
            fill="none"
            stroke={PHYSICS_COLORS.copper}
            strokeWidth={3.5}
          />
          <rect x={265} y={294} width={70} height={32} rx={5} fill="#1e293b" stroke="#64748b" strokeWidth={2} />
          <text
            x={state.batteryPolarity === 1 ? 280 : 320}
            y={316}
            textAnchor="middle"
            fill="#FBBF24"
            fontWeight={800}
            fontSize={18}
          >
            +
          </text>
          <text
            x={state.batteryPolarity === 1 ? 320 : 280}
            y={316}
            textAnchor="middle"
            fill="#CBD5E1"
            fontWeight={800}
            fontSize={18}
          >
            −
          </text>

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
              <g transform="translate(88, 345)">
                <circle r={34} fill="var(--bg-surface)" stroke={PHYSICS_COLORS.current} strokeWidth={3} />
                <text y={-42} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
                  從左端面看
                </text>
                <text y={6} textAnchor="middle" fill={hidePoles ? '#fbbf24' : '#fff'} fontWeight={800} fontSize={15}>
                  {analysis.leftEndSense === 'CCW' ? '逆時針' : '順時針'}
                </text>
                <text y={24} textAnchor="middle" fill={nLeft ? PHYSICS_COLORS.poleN : PHYSICS_COLORS.poleS} fontWeight={800} fontSize={13}>
                  {hidePoles ? '?' : nLeft ? 'N 極' : 'S 極'}
                </text>
              </g>

              <g transform="translate(512, 345)">
                <circle r={34} fill="var(--bg-surface)" stroke={PHYSICS_COLORS.current} strokeWidth={3} />
                <text y={-42} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
                  從右端面看
                </text>
                <text y={6} textAnchor="middle" fill={hidePoles ? '#fbbf24' : '#fff'} fontWeight={800} fontSize={15}>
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
    <div className="em-workspace">
      <div className="em-stage">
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

        {viewDim === '3d' && (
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
        )}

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

        <PredictionOverlay
          prediction={prediction}
          label="磁場與 N/S 磁極"
          onReveal={onRevealPrediction}
        />
      </div>

      <aside className="em-controls" aria-label="螺線型線圈操作區">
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
              className={`em-toggle-pill ${showRightHand ? 'is-active' : ''}`}
              onClick={() => setShowRightHand((v) => !v)}
            >
              右手握拳模型
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};
