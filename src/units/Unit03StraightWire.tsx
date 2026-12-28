import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  computeStraightWire2D,
  computeStraightWire3DProbe,
  DEFAULT_STRAIGHT_WIRE_STATE,
  StraightWireState,
} from '../physics/straightWire';
import { PHYSICS_COLORS } from '../physics/constants';
import { CameraPreset, ThreeViewport } from '../components/ThreeViewport';
import { PredictionOverlay } from '../components/PredictionOverlay';
import { StageQuickToggles } from '../components/StageQuickToggles';
import { CurrentTracer } from '../three/currentTracer';
import { UnitWorkspaceLayout } from '../components/UnitWorkspaceLayout';
import {
  createCompass3D,
  createVectorArrow3D,
  getArrowColorHex,
  toThreeVec,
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
  iso: { position: [5.8, 4.2, 7.0], target: [0, -0.35, 0] },
  top: { position: [0, 8.6, 0.01], target: [0, 0, 0] },
  bottom: { position: [0, -8.6, 0.01], target: [0, 0, 0] },
  front: { position: [0, 0.1, 8.8], target: [0, -0.35, 0] },
  hand: { position: [1.8, -1.0, 6.0], target: [0, -1.3, 0] },
};

export const Unit03StraightWire: React.FC<UnitCommonProps> = ({
  theme,
  paused,
  resetSignal,
  prediction,
  onRevealPrediction,
  onRequestReset,
}) => {
  const [state, setState] = useState<StraightWireState>(DEFAULT_STRAIGHT_WIRE_STATE);
  const [viewDim, setViewDim] = useState<'3d' | '2d'>('3d');
  const [obsMode, setObsMode] = useState<'compass' | 'filings'>('compass');
  const [showFieldLines, setShowFieldLines] = useState(true);
  const [showRightHand, setShowRightHand] = useState(true);
  const [traceCurrent, setTraceCurrent] = useState(false);
  const [handReady, setHandReady] = useState(() => isRightHandLoaded('wire'));
  const [camKey, setCamKey] = useState<string>('iso');
  const [camTrigger, setCamTrigger] = useState(0);

  useEffect(() => {
    let active = true;
    preloadRightHandGLB('wire')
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
    setState(DEFAULT_STRAIGHT_WIRE_STATE);
    setViewDim('3d');
    setObsMode('compass');
    setShowFieldLines(true);
    setShowRightHand(true);
    setTraceCurrent(false);
    setCamKey('iso');
    setCamTrigger((t) => t + 1);
  }, [resetSignal]);

  const hideField = prediction.enabled && !prediction.revealed && prediction.hideField;
  const probe3D = useMemo(() => computeStraightWire3DProbe(state), [state]);
  const summary2D = useMemo(() => computeStraightWire2D(state), [state]);

  const groupRef = useRef<THREE.Group | null>(null);
  const tracerRef = useRef<CurrentTracer | null>(null);
  const traceEnabledRef = useRef<boolean>(false);
  traceEnabledRef.current = viewDim === '3d' && traceCurrent && state.switchClosed;
  const pulsesRef = useRef<THREE.Mesh[]>([]);
  const pulseDirRef = useRef<number>(1);
  const pulseActiveRef = useRef<boolean>(true);

  useEffect(() => {
    pulseDirRef.current = state.currentSign;
    pulseActiveRef.current = state.switchClosed;
  }, [state.currentSign, state.switchClosed]);

  const rebuildScene = (group: THREE.Group) => {
    clearGroup(group);
    pulsesRef.current = [];
    tracerRef.current = null;

    // Translucent horizontal cardboard plane (y = 0)
    const boardGeo = new THREE.BoxGeometry(6.8, 0.06, 6.8);
    const boardMat = new THREE.MeshStandardMaterial({
      color: theme === 'light' ? 0xe2e8f0 : 0x0f172a,
      transparent: true,
      opacity: 0.42,
      roughness: 0.7,
    });
    const board = new THREE.Mesh(boardGeo, boardMat);
    board.position.y = -0.05;
    group.add(board);

    // Long straight vertical copper wire along Y axis
    const wireMat = new THREE.MeshStandardMaterial({
      color: state.switchClosed ? PHYSICS_COLORS.currentHex : PHYSICS_COLORS.copperHex,
      metalness: 0.55,
      roughness: 0.3,
      emissive: state.switchClosed ? PHYSICS_COLORS.currentHex : 0x000000,
      emissiveIntensity: state.switchClosed ? 0.22 : 0,
    });
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 6.2, 20), wireMat);
    group.add(wire);

    // Current-path tracer along the straight wire itself (this unit's only conductor;
    // no external battery loop is drawn). Direction follows the current sign:
    // sign +1 flows upward, sign -1 flows downward.
    {
      const tracer = new CurrentTracer(getArrowColorHex('I', theme), 0.12);
      const y0 = state.currentSign === 1 ? -3.1 : 3.1;
      tracer.setPath(
        [new THREE.Vector3(0, y0, 0), new THREE.Vector3(0, -y0, 0)],
        0
      );
      group.add(tracer.mesh);
      tracerRef.current = tracer;
    }

    // Detached current direction arrow + subtle flow pulses (never bulky beads!)
    const iHex = getArrowColorHex('I', theme);
    const bHex = getArrowColorHex('B', theme);
    if (state.switchClosed) {
      const sign = state.currentSign;
      group.add(
        createVectorArrow3D(
          new THREE.Vector3(0.36, sign === 1 ? 0.55 : 1.75, 0),
          new THREE.Vector3(0, sign, 0),
          1.22,
          iHex,
          { label: sign === 1 ? 'I 向上' : 'I 向下', labelColor: '#FBBF24' }
        )
      );

      const pulseGeo = new THREE.SphereGeometry(0.052, 10, 10);
      const pulseMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: iHex,
        emissiveIntensity: 0.65,
      });
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(pulseGeo, pulseMat);
        m.position.set(0, -2.1 + i * 1.4, 0);
        group.add(m);
        pulsesRef.current.push(m);
      }
    }

    // Concentric 3D magnetic field loops (radius density scales with current magnitude)
    if (showFieldLines && state.switchClosed && !hideField) {
      const ringRadii =
        state.currentAmp >= 4
          ? [0.75, 1.25, 1.85, 2.55]
          : state.currentAmp >= 2
            ? [0.9, 1.6, 2.4]
            : [1.1, 2.1];

      for (const r of ringRadii) {
        const relOpacity = Math.max(0.28, Math.min(0.9, (state.currentAmp * 0.25) / r));
        const tubeR = Math.max(0.015, Math.min(0.036, 0.028 * (state.currentAmp / 3) * (1.4 / r)));

        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r, tubeR, 10, 56),
          new THREE.MeshStandardMaterial({
            color: bHex,
            transparent: true,
            opacity: relOpacity,
            emissive: bHex,
            emissiveIntensity: 0.24,
          })
        );
        ring.rotation.x = Math.PI / 2;
        group.add(ring);

        for (let k = 0; k < 4; k++) {
          const phi = (k * Math.PI) / 2 + Math.PI / 4;
          const px = r * Math.cos(phi);
          const pz = -r * Math.sin(phi);
          const tx = -Math.sin(phi) * state.currentSign;
          const tz = -Math.cos(phi) * state.currentSign;
          const cone = new THREE.Mesh(
            new THREE.ConeGeometry(0.075, 0.21, 14),
            new THREE.MeshStandardMaterial({
              color: bHex,
              emissive: bHex,
              emissiveIntensity: 0.3,
            })
          );
          cone.position.set(px, 0, pz);
          cone.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(tx, 0, tz).normalize()
          );
          group.add(cone);
        }
      }
    }

    // Iron filings scatter mode on horizontal cardboard
    if (obsMode === 'filings' && state.switchClosed && !hideField) {
      const rings = [0.65, 1.05, 1.5, 2.0, 2.55, 3.0];
      const matrices: THREE.Matrix4[] = [];
      const dummy = new THREE.Object3D();
      const up = new THREE.Vector3(0, 1, 0);
      for (const r of rings) {
        const count = Math.round(14 + r * 12);
        for (let i = 0; i < count; i++) {
          const phi = (i / count) * Math.PI * 2 + (r * 0.5);
          const jitter = ((i * 37) % 10 - 5) * 0.02;
          const rr = r + jitter;
          const px = rr * Math.cos(phi);
          const pz = -rr * Math.sin(phi);
          const tan = new THREE.Vector3(-Math.sin(phi), 0, -Math.cos(phi)).normalize();
          dummy.position.set(px, 0.01, pz);
          dummy.quaternion.setFromUnitVectors(up, tan);
          dummy.updateMatrix();
          matrices.push(dummy.matrix.clone());
        }
      }
      const fGeo = new THREE.CylinderGeometry(0.017, 0.017, 0.18, 6);
      const fMat = new THREE.MeshStandardMaterial({
        color: theme === 'light' ? 0x334155 : 0xcbd5e1,
        metalness: 0.7,
        roughness: 0.35,
      });
      const inst = new THREE.InstancedMesh(fGeo, fMat, matrices.length);
      matrices.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }

    // Movable Observation Point + 3D Compass + Local B tangent vector
    if (obsMode === 'compass') {
      const pPos = toThreeVec(probe3D.probePos3D);
      const { root: compRoot, needleGroup } = createCompass3D(0.42);
      compRoot.position.copy(pPos).setY(0.06);
      if (state.switchClosed && !hideField && probe3D.relativeStrength > 0.01) {
        const d = probe3D.fieldDir3D;
        needleGroup.rotation.y = Math.atan2(-d.z, d.x);

        // Local B arrow scaled to relative strength (clamped for visual clarity)
        const arrowLen = Math.max(0.55, Math.min(1.65, probe3D.relativeStrength * 0.55));
        group.add(
          createVectorArrow3D(
            pPos.clone().setY(0.32),
            toThreeVec(d),
            arrowLen,
            PHYSICS_COLORS.fieldHex,
            { label: 'B 磁場', labelColor: '#38BDF8', labelScale: 0.44 }
          )
        );
      } else if (hideField) {
        needleGroup.visible = false;
      }
      group.add(compRoot);

      // Dashed radial line showing distance r
      const rGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.03, 0),
        new THREE.Vector3(pPos.x, 0.03, pPos.z),
      ]);
      const rLine = new THREE.Line(
        rGeo,
        new THREE.LineBasicMaterial({ color: 0x94a3b8 })
      );
      group.add(rLine);
    }

    // GLB 3D Right-Hand Grip (right-grip-wire.glb) aligned to wire axis (0.103 hollow clearance > 0.085 wire radius)
    if (showRightHand && state.switchClosed && !hideField && handReady) {
      const hand = createRightHandGripGLB('wire', { uniformScale: 11.2, theme });
      if (hand) {
        orientRightHandGrip(hand, { x: 0, y: state.currentSign, z: 0 }, { x: 0, y: 0, z: 1 });
        hand.position.set(0, -1.65, 0);
        group.add(hand);
      }
    }
  };

  useEffect(() => {
    if (groupRef.current && viewDim === '3d') {
      rebuildScene(groupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, viewDim, obsMode, showFieldLines, showRightHand, handReady, hideField, theme]);

  // Interactive 2D Exam View SVG (⊙ CCW / ⊗ CW)
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const handle2DPointer = (clientX: number, clientY: number) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const dx = ((clientX - rect.left) / rect.width) * 460 - 230;
    const dy = 200 - ((clientY - rect.top) / rect.height) * 430; // math +Y up
    const distPx = Math.sqrt(dx * dx + dy * dy);
    const r = Math.max(0.7, Math.min(3.0, distPx / 54));
    const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    setState((s) => ({
      ...s,
      probeDistance: Math.round(r * 10) / 10,
      probeAngleDeg: Math.round(deg),
    }));
  };

  const render2DExamSVG = () => {
    const cx = 230;
    const cy = 200;
    const pxPerUnit = 54;
    const pX = cx + summary2D.probePos2D.x * pxPerUnit;
    const pY = cy - summary2D.probePos2D.y * pxPerUnit; // SVG Y is down
    const fieldMag = summary2D.relativeStrength;
    const fx = summary2D.probeField2D.x;
    const fy = -summary2D.probeField2D.y; // SVG Y
    const fLen = Math.sqrt(fx * fx + fy * fy) || 1;
    const arrowLen = Math.max(26, Math.min(72, fieldMag * 24));
    const ax = pX + (fx / fLen) * arrowLen;
    const ay = pY + (fy / fLen) * arrowLen;
    const angDegSvg = (Math.atan2(fy, fx) * 180) / Math.PI;

    const ringRadii = [0.85, 1.55, 2.25, 2.9];

    return (
      <div className="em-2d-viewport">
        <svg
          ref={svgRef}
          viewBox="0 0 460 430"
          onPointerDown={(e) => {
            e.preventDefault();
            draggingRef.current = true;
            try {
              (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
            } catch {
              // ignore unsupported pointer capture
            }
            handle2DPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) handle2DPointer(e.clientX, e.clientY);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
        >
          {/* Concentric magnetic field rings */}
          {showFieldLines &&
            state.switchClosed &&
            !hideField &&
            ringRadii.map((r, i) => {
              const rp = r * pxPerUnit;
              const isCCW = state.currentSign === 1;
              return (
                <g key={i}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={rp}
                    fill="none"
                    stroke={PHYSICS_COLORS.field}
                    strokeWidth={Math.max(1.2, 2.8 - i * 0.45)}
                    opacity={Math.max(0.32, 0.88 - i * 0.14)}
                  />
                  {/* Arrowheads at right (0°) and left (180°) */}
                  <polygon
                    points="7,0 -5,-5 -5,5"
                    fill={PHYSICS_COLORS.field}
                    transform={`translate(${cx + rp},${cy}) rotate(${isCCW ? -90 : 90})`}
                  />
                  <polygon
                    points="7,0 -5,-5 -5,5"
                    fill={PHYSICS_COLORS.field}
                    transform={`translate(${cx - rp},${cy}) rotate(${isCCW ? 90 : -90})`}
                  />
                </g>
              );
            })}

          {/* Iron filings in 2D */}
          {obsMode === 'filings' &&
            state.switchClosed &&
            !hideField &&
            [0.8, 1.3, 1.85, 2.45].map((r) =>
              Array.from({ length: Math.round(14 + r * 8) }).map((_, idx, arr) => {
                const phi = (idx / arr.length) * Math.PI * 2;
                const sx = cx + r * pxPerUnit * Math.cos(phi);
                const sy = cy - r * pxPerUnit * Math.sin(phi);
                const tx = -Math.sin(phi) * 6;
                const ty = -Math.cos(phi) * 6;
                return (
                  <line
                    key={`${r}-${idx}`}
                    x1={sx - tx}
                    y1={sy - ty}
                    x2={sx + tx}
                    y2={sy + ty}
                    stroke={theme === 'light' ? '#334155' : '#cbd5e1'}
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                );
              })
            )}

          {/* Central Wire Cross-Section (⊙ or ⊗) */}
          <circle
            cx={cx}
            cy={cy}
            r={22}
            fill="var(--bg-surface)"
            stroke={state.switchClosed ? PHYSICS_COLORS.current : '#64748b'}
            strokeWidth={3.5}
          />
          {state.switchClosed ? (
            state.currentSign === 1 ? (
              <circle cx={cx} cy={cy} r={6.5} fill={PHYSICS_COLORS.current} />
            ) : (
              <g stroke={PHYSICS_COLORS.current} strokeWidth={3.5} strokeLinecap="round">
                <line x1={cx - 11} y1={cy - 11} x2={cx + 11} y2={cy + 11} />
                <line x1={cx + 11} y1={cy - 11} x2={cx - 11} y2={cy + 11} />
              </g>
            )
          ) : (
            <text x={cx} y={cy + 5} textAnchor="middle" fill="#94a3b8" fontSize={13}>
              斷
            </text>
          )}

          {/* Wire current symbol label */}
          <text
            x={cx}
            y={cy + 39}
            textAnchor="middle"
            fill={PHYSICS_COLORS.current}
            fontWeight={800}
            fontSize={14}
          >
            I {summary2D.symbol}
          </text>

          {/* Draggable observation point / compass */}
          {obsMode === 'compass' && (
            <g style={{ cursor: 'grab' }}>
              <line
                x1={cx}
                y1={cy}
                x2={pX}
                y2={pY}
                stroke="#64748b"
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
              {state.switchClosed && !hideField && (
                <>
                  <line
                    x1={pX}
                    y1={pY}
                    x2={ax}
                    y2={ay}
                    stroke={PHYSICS_COLORS.field}
                    strokeWidth={3.5}
                    strokeLinecap="round"
                  />
                  <polygon
                    points="9,0 -5,-6 -5,6"
                    fill={PHYSICS_COLORS.field}
                    transform={`translate(${ax},${ay}) rotate(${angDegSvg})`}
                  />
                </>
              )}
              <circle cx={pX} cy={pY} r={16} fill="#0f172a" stroke="#94a3b8" strokeWidth={2.5} />
              {state.switchClosed && !hideField ? (
                <g transform={`translate(${pX},${pY}) rotate(${angDegSvg})`}>
                  <polygon points="12,0 0,-4.5 0,4.5" fill={PHYSICS_COLORS.poleN} />
                  <polygon points="-12,0 0,-4.5 0,4.5" fill="#e2e8f0" />
                </g>
              ) : (
                <text x={pX} y={pY + 5} textAnchor="middle" fill="#fbbf24" fontSize={13}>
                  {hideField ? '?' : '—'}
                </text>
              )}
            </g>
          )}

          <text x={cx} y={404} textAnchor="middle" fill="var(--text-secondary)" fontSize={14} fontWeight={500}>
            拖曳觀測點移動位置｜{summary2D.symbol}：{summary2D.symbolMeaningZh}
          </text>
        </svg>
      </div>
    );
  };

  const strengthPercent = Math.min(100, Math.round((probe3D.relativeStrength / 6.5) * 100));

  return (
    <UnitWorkspaceLayout
      controlsAriaLabel="長直導線操作區"
      stage={
        <>
        <div className="em-stage-top-left">
          <span className="em-legend-chip em-chip-i">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.current }} />
            I 電流（{state.switchClosed ? (state.currentSign === 1 ? '向上 / ⊙' : '向下 / ⊗') : '斷電'}）
          </span>
          <span className="em-legend-chip em-chip-b">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.field }} />
            B 磁場（{hideField ? '已隱藏' : summary2D.fieldSenseZh}）
          </span>
        </div>

        <div className="em-stage-top-right">
          {(
            [
              ['iso', '立體'],
              ['top', '俯視'],
              ['bottom', '仰視'],
              ['front', '正視'],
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
            fallback2D={render2DExamSVG()}
            onInit={({ scene }) => {
              const grp = new THREE.Group();
              scene.add(grp);
              groupRef.current = grp;
              rebuildScene(grp);
              return {
                onFrame: (dt) => {
                  tracerRef.current?.tick(dt, traceEnabledRef.current);
                  if (pulseActiveRef.current) {
                    const speed = 1.8 * pulseDirRef.current;
                    for (const m of pulsesRef.current) {
                      m.position.y += speed * dt;
                      if (m.position.y > 2.9) m.position.y = -2.9;
                      if (m.position.y < -2.9) m.position.y = 2.9;
                    }
                  }
                },
                onCleanup: () => {
                  groupRef.current = null;
                  pulsesRef.current = [];
                  tracerRef.current = null;
                },
              };
            }}
          />
        ) : (
          render2DExamSVG()
        )}

        <div className="em-stage-bottom-left">
          <span className="em-status-pill">
            {hideField
              ? '磁場方向已隱藏（請用右手握拳預測）'
              : `2D 判讀：電流 ${summary2D.symbol} → 磁場${summary2D.fieldSenseZh}`}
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
          label="磁場方向與右手模型"
          onReveal={onRevealPrediction}
        />
        </>
      }
      controls={
        <>
        <div className="em-ctrl-group">
          <div className="em-ctrl-label">視圖切換</div>
          <div className="em-seg">
            <button
              type="button"
              className={`em-seg-btn ${viewDim === '3d' ? 'is-active' : ''}`}
              onClick={() => setViewDim('3d')}
            >
              3D 立體模型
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
          <div className="em-ctrl-label">電流控制</div>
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
              style={{ whiteSpace: 'nowrap' }}
              onClick={() =>
                setState((s) => ({ ...s, currentSign: s.currentSign === 1 ? -1 : 1 }))
              }
            >
              反轉電流 {state.currentSign === 1 ? '↑' : '↓'}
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

          <div className="em-ctrl-label" style={{ marginTop: 4 }}>
            <span>電流大小</span>
            <span className="em-ctrl-val">{state.currentAmp} A（相對值）</span>
          </div>
          <input
            type="range"
            className="em-range"
            min={1}
            max={5}
            step={1}
            value={state.currentAmp}
            onChange={(e) => setState((s) => ({ ...s, currentAmp: Number(e.target.value) }))}
          />
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">
            <span>觀測點距離</span>
            <span className="em-ctrl-val">{state.probeDistance.toFixed(1)} 單位</span>
          </div>
          <input
            type="range"
            className="em-range"
            min={0.7}
            max={3.0}
            step={0.1}
            value={state.probeDistance}
            onChange={(e) =>
              setState((s) => ({ ...s, probeDistance: Number(e.target.value) }))
            }
          />

          <div className="em-ctrl-label">
            <span>觀測點方位角</span>
            <span className="em-ctrl-val">{state.probeAngleDeg}°</span>
          </div>
          <input
            type="range"
            className="em-range"
            min={0}
            max={355}
            step={5}
            value={state.probeAngleDeg}
            onChange={(e) =>
              setState((s) => ({ ...s, probeAngleDeg: Number(e.target.value) }))
            }
          />

          <div className="em-readout-row">
            <span>觀測點相對磁場強弱</span>
            <strong>{hideField ? '—' : `${strengthPercent}%`}</strong>
          </div>
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">觀察模式與輔助</div>
          <div className="em-seg">
            <button
              type="button"
              className={`em-seg-btn ${obsMode === 'compass' ? 'is-active' : ''}`}
              onClick={() => setObsMode('compass')}
            >
              磁針觀測
            </button>
            <button
              type="button"
              className={`em-seg-btn ${obsMode === 'filings' ? 'is-active' : ''}`}
              onClick={() => setObsMode('filings')}
            >
              鐵粉分布
            </button>
          </div>
          <div className="em-check-grid" style={{ marginTop: 4 }}>
            <button
              type="button"
              className={`em-toggle-pill ${showFieldLines ? 'is-active' : ''}`}
              onClick={() => setShowFieldLines((v) => !v)}
            >
              磁力線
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
