import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  barMagnetFieldAt,
  BarMagnetConfig,
  DEFAULT_BAR_MAGNET,
  generateBarMagnetFieldLines,
  generateIronFilings,
  getCompassReadingAt,
} from '../physics/barMagnet';
import { PHYSICS_COLORS } from '../physics/constants';
import { CameraPreset, ThreeViewport } from '../components/ThreeViewport';
import { PredictionOverlay } from '../components/PredictionOverlay';
import { UnitWorkspaceLayout } from '../components/UnitWorkspaceLayout';
import {
  createBarMagnet3D,
  createClosedFieldLoop3D,
  createCompass3D,
  getArrowColorHex,
  makeTextSprite,
} from '../three/primitives';
import { createKeepOutAnchor } from '../three/labelManager';
import { clearGroup } from '../three/webgl';
import { UnitCommonProps } from '../types/app';

type SubMode = 'magnet' | 'pageDir';
type ViewDim = '3d' | '2d';

const MAGNET_CAM_PRESETS: Record<string, CameraPreset> = {
  iso: { position: [0.4, 5.2, 7.6], target: [0, 0, 0] },
  top: { position: [0, 8.6, 0.01], target: [0, 0, 0] },
  side: { position: [0, 0.2, 8.2], target: [0, 0, 0] },
};

const ARROW_CAM_PRESETS: Record<string, CameraPreset> = {
  iso: { position: [3.8, 2.6, 4.4], target: [0, 0, 0] },
  dot: { position: [0, 0, 6.2], target: [0, 0, 0] },
  cross: { position: [0, 0, -6.2], target: [0, 0, 0] },
};

export const Unit01MagnetField: React.FC<UnitCommonProps> = ({
  theme,
  paused,
  resetSignal,
  prediction,
  onRevealPrediction,
  onRequestReset,
}) => {
  const [subMode, setSubMode] = useState<SubMode>('magnet');
  const [viewDim, setViewDim] = useState<ViewDim>('3d');
  const [polarity, setPolarity] = useState<1 | -1>(1);
  const [yawDeg, setYawDeg] = useState(0);
  const [showFieldLines, setShowFieldLines] = useState(true);
  const [showFilings, setShowFilings] = useState(false);
  const [showCompass, setShowCompass] = useState(true);
  const [compassPos, setCompassPos] = useState<{ x: number; z: number }>({ x: 0, z: 1.75 });
  const [camKey, setCamKey] = useState<string>('iso');
  const [camTrigger, setCamTrigger] = useState(0);
  const [arrowCamKey, setArrowCamKey] = useState<'iso' | 'dot' | 'cross'>('iso');
  const [arrowCamTrigger, setArrowCamTrigger] = useState(0);

  // Reset unit state on toolbar reset
  useEffect(() => {
    if (resetSignal === 0) return;
    setSubMode('magnet');
    setViewDim('3d');
    setPolarity(1);
    setYawDeg(0);
    setShowFieldLines(true);
    setShowFilings(false);
    setShowCompass(true);
    setCompassPos({ x: 0, z: 1.75 });
    setCamKey('iso');
    setCamTrigger((t) => t + 1);
  }, [resetSignal]);

  const hideField = prediction.enabled && !prediction.revealed && prediction.hideField;
  const hidePoles = prediction.enabled && !prediction.revealed && prediction.hidePoles;

  const magnetCfg: BarMagnetConfig = useMemo(
    () => ({
      ...DEFAULT_BAR_MAGNET,
      polarity,
      yawRad: (yawDeg * Math.PI) / 180,
      pitchRad: 0,
    }),
    [polarity, yawDeg]
  );

  const compassReading = useMemo(
    () => getCompassReadingAt({ x: compassPos.x, y: 0, z: compassPos.z }, magnetCfg),
    [compassPos, magnetCfg]
  );

  // Refs to rebuild Three.js scene cleanly when state updates
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const arrowGroupRef = useRef<THREE.Group | null>(null);

  const rebuildMagnetScene = (group: THREE.Group) => {
    clearGroup(group);

    // Subtle reference observation plane
    const planeGeo = new THREE.PlaneGeometry(10, 7.6);
    const planeMat = new THREE.MeshStandardMaterial({
      color: theme === 'light' ? 0xe2e8f0 : 0x0f172a,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
    });
    const plane = new THREE.Mesh(planeGeo, planeMat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = -0.45;
    group.add(plane);

    // Bar magnet
    const magnet = createBarMagnet3D(
      magnetCfg.halfLength,
      magnetCfg.halfWidth,
      magnetCfg.polarity,
      !hidePoles
    );
    magnet.rotation.y = magnetCfg.yawRad;
    group.add(magnet);

    // Closed 3D magnetic field lines (external N->S, internal S->N)
    if (showFieldLines && !hideField) {
      const loops = generateBarMagnetFieldLines(magnetCfg, [0.58, 1.12, 1.78], 6);
      const bHex = getArrowColorHex('B', theme);
      for (const loop of loops) {
        group.add(
          createClosedFieldLoop3D(loop.points, loop.exteriorArrowIdx, loop.interiorArrowIdx, {
            colorHex: bHex,
            opacity: 0.72,
            showInteriorArrow: true,
          })
        );
      }
    }

    // Iron filings on observation plane (undirected segments)
    if (showFilings && !hideField) {
      const filings = generateIronFilings(magnetCfg, 220, -0.4);
      const filingGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.2, 6);
      const filingMat = new THREE.MeshStandardMaterial({
        color: theme === 'light' ? 0x334155 : 0xcbd5e1,
        metalness: 0.7,
        roughness: 0.35,
      });
      const inst = new THREE.InstancedMesh(filingGeo, filingMat, filings.length);
      const dummy = new THREE.Object3D();
      const up = new THREE.Vector3(0, 1, 0);
      filings.forEach((f, idx) => {
        dummy.position.set(f.position.x, f.position.y, f.position.z);
        dummy.quaternion.setFromUnitVectors(up, new THREE.Vector3(f.axis.x, 0, f.axis.z).normalize());
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }

    // Movable 3D Compass
    if (showCompass) {
      const { root, needleGroup } = createCompass3D(0.46);
      root.position.set(compassPos.x, 0, compassPos.z);
      if (!hideField) {
        const d = compassReading.direction;
        // Local needle +X aligns with (d.x, 0, d.z)
        const angleY = Math.atan2(-d.z, d.x);
        needleGroup.rotation.y = angleY;
      } else {
        needleGroup.visible = false;
      }
      group.add(root);

      const tag = makeTextSprite(hideField ? '?' : '磁針 N', {
        color: '#FCA5A5',
        borderColor: '#EF4444',
        scale: 0.4,
      });
      tag.position.set(compassPos.x, 0.62, compassPos.z);
      group.add(tag);
    }
  };

  useEffect(() => {
    if (dynamicGroupRef.current && subMode === 'magnet' && viewDim === '3d') {
      rebuildMagnetScene(dynamicGroupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [magnetCfg, showFieldLines, showFilings, showCompass, compassPos, hideField, hidePoles, theme, subMode, viewDim]);

  // Build 3D Feathered Arrow for ⊙ / ⊗ spatial concept
  const rebuildArrowScene = (group: THREE.Group) => {
    clearGroup(group);

    // Translucent paper sheet lying in the XY plane (z = 0)
    const sheetGeo = new THREE.PlaneGeometry(4.4, 3.4);
    const sheetMat = new THREE.MeshStandardMaterial({
      color: theme === 'light' ? 0xffffff : 0x1e293b,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
    });
    const sheet = new THREE.Mesh(sheetGeo, sheetMat);
    group.add(sheet);

    // Paper border frame
    const edges = new THREE.EdgesGeometry(sheetGeo);
    const lineMat = new THREE.LineBasicMaterial({ color: 0x64748b });
    group.add(new THREE.LineSegments(edges, lineMat));

    // Circle ring on paper where arrow pierces
    const ringGeo = new THREE.TorusGeometry(0.45, 0.035, 12, 32);
    const ringMat = new THREE.MeshStandardMaterial({ color: PHYSICS_COLORS.currentHex });
    group.add(new THREE.Mesh(ringGeo, ringMat));

    // Arrow shaft along Z axis (-2.1 to +1.7), tip pointing toward +Z (⊙)
    const shaftGeo = new THREE.CylinderGeometry(0.08, 0.08, 3.4, 20);
    shaftGeo.rotateX(Math.PI / 2);
    const shaftMat = new THREE.MeshStandardMaterial({
      color: PHYSICS_COLORS.currentHex,
      roughness: 0.3,
      metalness: 0.25,
    });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.z = -0.1;
    group.add(shaft);

    // Sharp conical arrowhead pointing strictly toward +Z
    const tipGeo = new THREE.ConeGeometry(0.32, 0.85, 24);
    tipGeo.rotateX(Math.PI / 2);
    const tipMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: PHYSICS_COLORS.currentHex,
      emissiveIntensity: 0.3,
      roughness: 0.25,
    });
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.z = 1.9;
    group.add(tip);

    // Cross-shaped tail feathers (X fletching) at -Z so looking from -Z clearly shows ⊗!
    const finMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
    const finGeo = new THREE.BoxGeometry(0.76, 0.06, 0.72);
    const fin1 = new THREE.Mesh(finGeo, finMat);
    fin1.position.z = -1.75;
    fin1.rotation.z = Math.PI / 4;
    const fin2 = new THREE.Mesh(finGeo, finMat);
    fin2.position.z = -1.75;
    fin2.rotation.z = -Math.PI / 4;
    group.add(fin1, fin2);

    const tipKeep = createKeepOutAnchor(34, 1.8);
    tipKeep.position.set(0, 0, 1.9);
    const tailKeep = createKeepOutAnchor(34, 1.8);
    tailKeep.position.set(0, 0, -1.75);
    group.add(tipKeep, tailKeep);

    const tipLbl = makeTextSprite('⊙ 箭頭朝向你（射出紙面）', {
      color: '#FBBF24',
      borderColor: '#F59E0B',
      category: 'vector',
      minOffsetPx: 32,
      preferAngleRad: -Math.PI / 2,
    });
    tipLbl.position.set(0, 0.35, 1.95);

    const tailLbl = makeTextSprite('⊗ 箭尾朝向你（射入紙面）', {
      color: '#FB923C',
      borderColor: '#EA580C',
      category: 'vector',
      minOffsetPx: 32,
      preferAngleRad: Math.PI / 2,
    });
    tailLbl.position.set(0, -0.35, -1.85);

    const paperLbl = makeTextSprite('紙面', {
      color: '#CBD5E1',
      scale: 0.42,
    });
    paperLbl.position.set(1.7, -1.35, 0.05);

    group.add(tipLbl, tailLbl, paperLbl);
  };

  useEffect(() => {
    if (arrowGroupRef.current && subMode === 'pageDir') {
      rebuildArrowScene(arrowGroupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, subMode]);

  // 2D Interactive SVG Dragging for Compass
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const updateCompassFromPointer = (clientX: number, clientY: number) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 10 - 5; // [-5, 5]
    const nz = ((clientY - rect.top) / rect.height) * 7 - 3.5; // [-3.5, 3.5]
    const clampedX = Math.max(-4.3, Math.min(4.3, nx));
    const clampedZ = Math.max(-2.9, Math.min(2.9, nz));
    setCompassPos({
      x: Math.round(clampedX * 20) / 20,
      z: Math.round(clampedZ * 20) / 20,
    });
  };

  const render2DMagnetSVG = () => {
    const loops2D = generateBarMagnetFieldLines(magnetCfg, [0.65, 1.25, 1.9], 2);
    const filings2D = showFilings && !hideField ? generateIronFilings(magnetCfg, 160, 0) : [];
    const scaleX = 58;
    const cx = 320;
    const cy = 220;
    const toSvgX = (x: number) => cx + x * scaleX;
    const toSvgY = (z: number) => cy + z * scaleX;
    const bVec = barMagnetFieldAt({ x: compassPos.x, y: 0, z: compassPos.z }, magnetCfg);
    const angDeg = (Math.atan2(bVec.z, bVec.x) * 180) / Math.PI;

    return (
      <div className="em-2d-viewport">
        <svg
          ref={svgRef}
          viewBox="0 0 640 440"
          onPointerDown={(e) => {
            e.preventDefault();
            draggingRef.current = true;
            try {
              (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
            } catch {
              // ignore unsupported pointer capture
            }
            updateCompassFromPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) updateCompassFromPointer(e.clientX, e.clientY);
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
          {/* Closed 2D magnetic field lines projected onto XZ */}
          {showFieldLines &&
            !hideField &&
            loops2D.map((lp, i) => {
              const dStr = lp.points
                .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toSvgX(p.x).toFixed(1)} ${toSvgY(p.z).toFixed(1)}`)
                .join(' ') + ' Z';
              const eIdx = lp.exteriorArrowIdx;
              const p1 = lp.points[eIdx];
              const p2 = lp.points[(eIdx + 1) % lp.points.length];
              const aDeg = (Math.atan2(p2.z - p1.z, p2.x - p1.x) * 180) / Math.PI;

              const iIdx = lp.interiorArrowIdx;
              const q1 = lp.points[iIdx];
              const q2 = lp.points[(iIdx + 1) % lp.points.length];
              const iaDeg = (Math.atan2(q2.z - q1.z, q2.x - q1.x) * 180) / Math.PI;

              return (
                <g key={i}>
                  <path
                    d={dStr}
                    fill="none"
                    stroke={PHYSICS_COLORS.field}
                    strokeWidth={1.8}
                    opacity={0.78}
                  />
                  <polygon
                    points="8,0 -5,-5 -5,5"
                    fill={PHYSICS_COLORS.field}
                    transform={`translate(${toSvgX(p1.x)},${toSvgY(p1.z)}) rotate(${aDeg})`}
                  />
                  <polygon
                    points="7,0 -4,-4 -4,4"
                    fill={PHYSICS_COLORS.field}
                    opacity={0.9}
                    transform={`translate(${toSvgX(q1.x)},${toSvgY(q1.z)}) rotate(${iaDeg})`}
                  />
                </g>
              );
            })}

          {/* Iron filings */}
          {filings2D.map((f, idx) => {
            const sx = toSvgX(f.position.x);
            const sy = toSvgY(f.position.z);
            const dx = f.axis.x * 7;
            const dy = f.axis.z * 7;
            return (
              <line
                key={idx}
                x1={sx - dx}
                y1={sy - dy}
                x2={sx + dx}
                y2={sy + dy}
                stroke={theme === 'light' ? '#334155' : '#cbd5e1'}
                strokeWidth={2}
                strokeLinecap="round"
                opacity={0.8}
              />
            );
          })}

          {/* Bar Magnet */}
          <g transform={`translate(${cx},${cy}) rotate(${-yawDeg})`}>
            <rect
              x={polarity === 1 ? 0 : -magnetCfg.halfLength * scaleX}
              y={-magnetCfg.halfWidth * scaleX}
              width={magnetCfg.halfLength * scaleX}
              height={magnetCfg.halfWidth * 2 * scaleX}
              fill={PHYSICS_COLORS.poleN}
              rx={3}
            />
            <rect
              x={polarity === 1 ? -magnetCfg.halfLength * scaleX : 0}
              y={-magnetCfg.halfWidth * scaleX}
              width={magnetCfg.halfLength * scaleX}
              height={magnetCfg.halfWidth * 2 * scaleX}
              fill={PHYSICS_COLORS.poleS}
              rx={3}
            />
            {!hidePoles && (
              <>
                <text
                  x={(magnetCfg.halfLength * scaleX * 0.5) * polarity}
                  y={6}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontWeight={800}
                  fontSize={22}
                >
                  N
                </text>
                <text
                  x={(-magnetCfg.halfLength * scaleX * 0.5) * polarity}
                  y={6}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontWeight={800}
                  fontSize={22}
                >
                  S
                </text>
              </>
            )}
          </g>

          {/* Draggable Compass */}
          {showCompass && (
            <g
              transform={`translate(${toSvgX(compassPos.x)},${toSvgY(compassPos.z)})`}
              style={{ cursor: 'grab' }}
            >
              <circle r={24} fill="#0f172a" stroke="#94a3b8" strokeWidth={3} />
              {!hideField ? (
                <g transform={`rotate(${angDeg})`}>
                  <polygon points="18,0 0,-6 0,6" fill={PHYSICS_COLORS.poleN} />
                  <polygon points="-18,0 0,-6 0,6" fill="#e2e8f0" />
                  <circle r={3} fill="#fbbf24" />
                </g>
              ) : (
                <text y={5} textAnchor="middle" fill="#fbbf24" fontWeight={700} fontSize={16}>
                  ?
                </text>
              )}
            </g>
          )}

          <text
            x={320}
            y={424}
            textAnchor="middle"
            fill="var(--text-secondary)"
            fontSize={13}
          >
            拖曳指北針至任意位置觀察 N 極指向（紅端為 N 極）
          </text>
        </svg>
      </div>
    );
  };

  return (
    <UnitWorkspaceLayout
      controlsAriaLabel="磁場與空間方向操作區"
      stage={
        <>
        {/* Top-left legend */}
        <div className="em-stage-top-left">
          {subMode === 'magnet' ? (
            <>
              <span className="em-legend-chip em-chip-n">
                <span className="em-dot" style={{ background: PHYSICS_COLORS.poleN }} />N 極
              </span>
              <span className="em-legend-chip em-chip-s">
                <span className="em-dot" style={{ background: PHYSICS_COLORS.poleS }} />S 極
              </span>
              <span className="em-legend-chip em-chip-b">
                <span className="em-dot" style={{ background: PHYSICS_COLORS.field }} />B 磁場
              </span>
            </>
          ) : (
            <>
              <span className="em-legend-chip em-chip-i">⊙ 箭頭朝向觀察者（射出紙面）</span>
              <span className="em-legend-chip em-chip-i">⊗ 箭尾朝向觀察者（射入紙面）</span>
            </>
          )}
        </div>

        {/* Top-right camera presets (disabled in 2D view) */}
        {subMode === 'magnet' && (
          <div className="em-stage-top-right">
            {(
              [
                ['iso', '立體'],
                ['top', '俯視'],
                ['side', '正視'],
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
        )}

        {subMode === 'pageDir' && (
          <div className="em-stage-top-right">
            {(
              [
                ['iso', '斜角立體'],
                ['dot', '看箭頭 ⊙'],
                ['cross', '看箭尾 ⊗'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`em-cam-btn ${arrowCamKey === k ? 'is-active' : ''}`}
                onClick={() => {
                  setArrowCamKey(k);
                  setArrowCamTrigger((t) => t + 1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Viewport */}
        {subMode === 'magnet' ? (
          viewDim === '3d' ? (
            <ThreeViewport
              key="u01-magnet"
              theme={theme}
              paused={paused}
              cameraPreset={MAGNET_CAM_PRESETS[camKey]}
              cameraTrigger={camTrigger}
              onDoubleReset={onRequestReset}
              fallback2D={render2DMagnetSVG()}
              onInit={({ scene }) => {
                const grp = new THREE.Group();
                scene.add(grp);
                dynamicGroupRef.current = grp;
                rebuildMagnetScene(grp);
                return {
                  onCleanup: () => {
                    dynamicGroupRef.current = null;
                  },
                };
              }}
            />
          ) : (
            render2DMagnetSVG()
          )
        ) : (
          <ThreeViewport
            key="u01-arrow"
            theme={theme}
            paused={paused}
            cameraPreset={ARROW_CAM_PRESETS[arrowCamKey]}
            cameraTrigger={arrowCamTrigger}
            onDoubleReset={onRequestReset}
            onInit={({ scene }) => {
              const grp = new THREE.Group();
              scene.add(grp);
              arrowGroupRef.current = grp;
              rebuildArrowScene(grp);
              return {
                onCleanup: () => {
                  arrowGroupRef.current = null;
                },
              };
            }}
          />
        )}

        {subMode === 'magnet' && (
          <div className="em-stage-bottom-left">
            <span className="em-status-pill">
              {hideField
                ? '磁場方向已隱藏（預測模式）'
                : showFilings && !showFieldLines
                  ? '鐵粉僅顯示磁場分布，方向需用指北針判讀'
                  : '磁鐵外部：N → S ｜ 磁鐵內部：S → N（封閉曲線）'}
            </span>
          </div>
        )}

        <PredictionOverlay
          prediction={prediction}
          label="磁場與磁極"
          onReveal={onRevealPrediction}
        />
        </>
      }
      controls={
        <>
        <div className="em-ctrl-group">
          <div className="em-ctrl-label">探索主題</div>
          <div className="em-seg">
            <button
              type="button"
              className={`em-seg-btn ${subMode === 'magnet' ? 'is-active' : ''}`}
              onClick={() => setSubMode('magnet')}
            >
              棒形磁鐵磁場
            </button>
            <button
              type="button"
              className={`em-seg-btn ${subMode === 'pageDir' ? 'is-active' : ''}`}
              onClick={() => setSubMode('pageDir')}
            >
              紙面方向 ⊙／⊗
            </button>
          </div>
        </div>

        {subMode === 'magnet' ? (
          <>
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
                  2D 平面（可拖曳）
                </button>
              </div>
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">
                <span>磁鐵旋轉角度</span>
                <span className="em-ctrl-val">{yawDeg}°</span>
              </div>
              <input
                type="range"
                className="em-range"
                min={-180}
                max={180}
                step={5}
                value={yawDeg}
                onChange={(e) => setYawDeg(Number(e.target.value))}
              />
              <div className="em-btn-row">
                <button
                  type="button"
                  className="em-btn"
                  onClick={() => setPolarity((p) => (p === 1 ? -1 : 1))}
                >
                  交換 N / S 極
                </button>
                <button type="button" className="em-btn" onClick={() => setYawDeg(0)}>
                  水平回正
                </button>
              </div>
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">觀察顯示</div>
              <div className="em-check-grid">
                <button
                  type="button"
                  className={`em-toggle-pill ${showFieldLines ? 'is-active' : ''}`}
                  onClick={() => setShowFieldLines((v) => !v)}
                >
                  磁力線
                </button>
                <button
                  type="button"
                  className={`em-toggle-pill ${showFilings ? 'is-active' : ''}`}
                  onClick={() => setShowFilings((v) => !v)}
                >
                  鐵粉分布
                </button>
                <button
                  type="button"
                  className={`em-toggle-pill ${showCompass ? 'is-active' : ''}`}
                  onClick={() => setShowCompass((v) => !v)}
                >
                  指北針
                </button>
              </div>
            </div>

            {showCompass && (
              <div className="em-ctrl-group">
                <div className="em-ctrl-label">
                  <span>指北針位置</span>
                  <span className="em-ctrl-val">
                    ({compassPos.x.toFixed(1)}, {compassPos.z.toFixed(1)})
                  </span>
                </div>
                <input
                  type="range"
                  className="em-range"
                  min={-3.6}
                  max={3.6}
                  step={0.15}
                  value={compassPos.x}
                  aria-label="指北針左右位置"
                  onChange={(e) => setCompassPos((p) => ({ ...p, x: Number(e.target.value) }))}
                />
                <input
                  type="range"
                  className="em-range"
                  min={-2.5}
                  max={2.5}
                  step={0.15}
                  value={compassPos.z}
                  aria-label="指北針前後位置"
                  onChange={(e) => setCompassPos((p) => ({ ...p, z: Number(e.target.value) }))}
                />
                <div className="em-btn-row">
                  <button
                    type="button"
                    className="em-btn"
                    onClick={() => setCompassPos({ x: 0, z: -1.75 })}
                  >
                    上方
                  </button>
                  <button
                    type="button"
                    className="em-btn"
                    onClick={() => setCompassPos({ x: 0, z: 1.75 })}
                  >
                    下方
                  </button>
                  <button
                    type="button"
                    className="em-btn"
                    onClick={() => setCompassPos({ x: 2.9, z: 0 })}
                  >
                    右側
                  </button>
                  <button
                    type="button"
                    className="em-btn"
                    onClick={() => setCompassPos({ x: -2.9, z: 0 })}
                  >
                    左側
                  </button>
                </div>
              </div>
            )}

            <p className="em-note-subtle">
              磁力線是描述磁場的模型，並非真實存在的線條；鐵粉可呈現分布但無法表示方向。
            </p>
          </>
        ) : (
          <div className="em-ctrl-group">
            <div className="em-ctrl-label">切換觀察視角</div>
            <div className="em-btn-row">
              <button
                type="button"
                className={`em-btn ${arrowCamKey === 'dot' ? 'is-primary' : ''}`}
                onClick={() => {
                  setArrowCamKey('dot');
                  setArrowCamTrigger((t) => t + 1);
                }}
              >
                ⊙ 射出紙面（看箭頭）
              </button>
            </div>
            <div className="em-btn-row">
              <button
                type="button"
                className={`em-btn ${arrowCamKey === 'cross' ? 'is-primary' : ''}`}
                onClick={() => {
                  setArrowCamKey('cross');
                  setArrowCamTrigger((t) => t + 1);
                }}
              >
                ⊗ 射入紙面（看箭尾）
              </button>
            </div>
            <div className="em-btn-row">
              <button
                type="button"
                className={`em-btn ${arrowCamKey === 'iso' ? 'is-active' : ''}`}
                onClick={() => {
                  setArrowCamKey('iso');
                  setArrowCamTrigger((t) => t + 1);
                }}
              >
                回到立體視角（可自由拖曳旋轉）
              </button>
            </div>
            <div className="em-readout-row">
              <span>⊙ 記法</span>
              <strong>看見箭尖的一點（朝向你）</strong>
            </div>
            <div className="em-readout-row">
              <span>⊗ 記法</span>
              <strong>看見箭尾的十字羽毛（遠離你）</strong>
            </div>
          </div>
        )}
        </>
      }
    />
  );
};
