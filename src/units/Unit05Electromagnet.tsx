import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ComparisonPresetId,
  computeElectromagnet,
  CORE_LABELS_ZH,
  CoreMaterial,
  DEFAULT_ELECTROMAGNET_CONFIG,
  ELECTROMAGNET_COMPARISONS,
  ElectromagnetConfig,
} from '../physics/electromagnet';
import { PHYSICS_COLORS } from '../physics/constants';
import { ThreeViewport } from '../components/ThreeViewport';
import { PredictionOverlay } from '../components/PredictionOverlay';
import { StageQuickToggles } from '../components/StageQuickToggles';
import { CurrentTracer } from '../three/currentTracer';
import { UnitWorkspaceLayout } from '../components/UnitWorkspaceLayout';
import {
  createBattery3D,
  createDetachedTangentArrow3D,
  getArrowColorHex,
  makeTextSprite,
} from '../three/primitives';
import { createKeepOutAnchor } from '../three/labelManager';
import { clearGroup } from '../three/webgl';
import { UnitCommonProps } from '../types/app';

export const Unit05Electromagnet: React.FC<UnitCommonProps> = ({
  theme,
  paused,
  resetSignal,
  prediction,
  onRevealPrediction,
  onRequestReset,
}) => {
  const [mode, setMode] = useState<'single' | 'compare'>('single');
  const [cfg, setCfg] = useState<ElectromagnetConfig>(DEFAULT_ELECTROMAGNET_CONFIG);
  const [presetId, setPresetId] = useState<ComparisonPresetId>('current');
  const [traceCurrent, setTraceCurrent] = useState(true);

  useEffect(() => {
    if (resetSignal === 0) return;
    setMode('single');
    setCfg(DEFAULT_ELECTROMAGNET_CONFIG);
    setPresetId('current');
    setTraceCurrent(true);
  }, [resetSignal]);

  const hidePoles = prediction.enabled && !prediction.revealed && prediction.hidePoles;
  const hideField = prediction.enabled && !prediction.revealed && prediction.hideField;
  const res = useMemo(() => computeElectromagnet(cfg), [cfg]);

  const activePreset = useMemo(
    () => ELECTROMAGNET_COMPARISONS.find((p) => p.id === presetId) ?? ELECTROMAGNET_COMPARISONS[0],
    [presetId]
  );

  const groupRef = useRef<THREE.Group | null>(null);
  const tracerRef = useRef<CurrentTracer | null>(null);
  const traceEnabledRef = useRef<boolean>(false);
  traceEnabledRef.current = traceCurrent && cfg.switchClosed;

  const rebuildScene = (group: THREE.Group) => {
    clearGroup(group);
    tracerRef.current = null;

    // 1. Cylindrical core (if inserted)
    const coilLen = 3.0;
    const coreRadius = 0.44;
    if (cfg.core !== 'none') {
      const coreColor = cfg.core === 'soft_iron' ? 0x94a3b8 : 0xd97706;
      const coreMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(coreRadius, coreRadius, coilLen + 1.1, 24),
        new THREE.MeshStandardMaterial({
          color: coreColor,
          metalness: 0.72,
          roughness: 0.28,
        })
      );
      coreMesh.rotation.z = Math.PI / 2;
      coreMesh.position.y = 0.55;
      group.add(coreMesh);
    } else {
      // Hollow translucent bobbin so coil shape stays clear without core
      const bobbin = new THREE.Mesh(
        new THREE.CylinderGeometry(coreRadius + 0.04, coreRadius + 0.04, coilLen, 20, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0x475569,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
        })
      );
      bobbin.rotation.z = Math.PI / 2;
      bobbin.position.y = 0.55;
      group.add(bobbin);
    }

    // 2. Copper coil turns wrapped cleanly on fixed coil length (visual turns scale with cfg.turns)
    const visualTurns = Math.max(5, Math.min(20, Math.round(cfg.turns / 3)));
    const pts: THREE.Vector3[] = [];
    const totalPts = visualTurns * 18;
    const rHelix = coreRadius + 0.14;
    for (let i = 0; i <= totalPts; i++) {
      const u = i / totalPts;
      const phi = -Math.PI / 2 + u * visualTurns * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          -coilLen / 2 + u * coilLen,
          0.55 + rHelix * Math.sin(phi),
          rHelix * Math.cos(phi)
        )
      );
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const coilMesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, totalPts * 2, 0.042, 8, false),
      new THREE.MeshStandardMaterial({
        color: cfg.switchClosed ? PHYSICS_COLORS.currentHex : 0x92400e,
        metalness: 0.65,
        roughness: 0.28,
        emissive: cfg.switchClosed ? PHYSICS_COLORS.currentHex : 0x000000,
        emissiveIntensity: cfg.switchClosed ? Math.min(0.45, cfg.currentAmp * 0.08) : 0,
      })
    );
    group.add(coilMesh);
    const coilKeep = createKeepOutAnchor(42, 1.4);
    coilKeep.position.set(0, 0.55, 0);
    group.add(coilKeep);

    // Detached complete current arrows outside the front of the electromagnet coil (only when closed!)
    if (cfg.switchClosed) {
      const iHex = getArrowColorHex('I', theme);
      const frontDir = cfg.batteryPolarity === 1 ? 1 : -1;
      for (const xPos of [-0.95, 0, 0.95]) {
        group.add(
          createDetachedTangentArrow3D(
            new THREE.Vector3(xPos, 0.55, rHelix),
            new THREE.Vector3(0, frontDir, 0),
            new THREE.Vector3(0, 0, 1),
            { offsetDist: 0.22, length: 0.44, shaftRadius: 0.026, colorHex: iHex }
          )
        );
      }
    }

    // 3. Battery & leads above coil
    const bat = createBattery3D(cfg.batteryPolarity, 0.55);
    bat.position.set(0, 2.25, 0);
    group.add(bat);

    // Battery terminal reach (halfLen 0.55): '+' nub spans 0.3975..0.5375 from
    // centre, '-' body face at 0.39875. Lead tips embed into the nub / body so
    // the wires visibly plug in ('+' is left for polarity +1, right for -1;
    // both leads previously stopped at ±0.55, floating short of both ends).
    const leftBatX = cfg.batteryPolarity === 1 ? -0.5 : -0.38;
    const rightBatX = cfg.batteryPolarity === 1 ? 0.38 : 0.5;

    const leadMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.4, roughness: 0.4 });
    const leftLeadCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(leftBatX, 2.25, 0),
      new THREE.Vector3(-coilLen / 2, 2.25, 0),
      new THREE.Vector3(-coilLen / 2, 0.55 - rHelix, 0),
    ]);
    const rightLeadCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(rightBatX, 2.25, 0),
      new THREE.Vector3(coilLen / 2, 2.25, 0),
      new THREE.Vector3(coilLen / 2, 0.55 - rHelix, 0),
    ]);
    group.add(
      new THREE.Mesh(new THREE.TubeGeometry(leftLeadCurve, 24, 0.032, 8, false), leadMat),
      new THREE.Mesh(new THREE.TubeGeometry(rightLeadCurve, 24, 0.032, 8, false), leadMat)
    );

    // Current-path tracer: battery '+' -> lead -> coil helix -> lead -> battery '-'.
    // Battery '+' nub tip is at x = -0.5375 for polarity +1 and x = +0.5375 for
    // polarity -1 (path endpoints embed into the terminals, matching the leads);
    // reversing polarity reverses the whole flow order.
    {
      const leftLeadPts = [
        new THREE.Vector3(leftBatX, 2.25, 0),
        new THREE.Vector3(-coilLen / 2, 2.25, 0),
        new THREE.Vector3(-coilLen / 2, 0.55 - rHelix, 0),
      ];
      const rightLeadPts = [
        new THREE.Vector3(coilLen / 2, 0.55 - rHelix, 0),
        new THREE.Vector3(coilLen / 2, 2.25, 0),
        new THREE.Vector3(rightBatX, 2.25, 0),
      ];
      const forward = [...leftLeadPts, ...pts, ...rightLeadPts];
      const tracer = new CurrentTracer(getArrowColorHex('I', theme), 0.14);
      tracer.setPath(cfg.batteryPolarity === 1 ? forward : [...forward].reverse(), 0.08);
      group.add(tracer.mesh);
      tracerRef.current = tracer;
    }

    // 4. N / S Pole labels
    if (cfg.switchClosed && !hidePoles && res.nPoleEnd !== 'none') {
      const nX = res.nPoleEnd === 'left' ? -coilLen / 2 - 0.72 : coilLen / 2 + 0.72;
      const sX = -nX;
      const nLbl = makeTextSprite('N 極', {
        color: '#FFFFFF',
        bgColor: 'rgba(239, 68, 68, 0.92)',
        scale: 0.52,
      });
      nLbl.position.set(nX, 1.35, 0);
      const sLbl = makeTextSprite('S 極', {
        color: '#FFFFFF',
        bgColor: 'rgba(59, 130, 246, 0.92)',
        scale: 0.52,
      });
      sLbl.position.set(sX, 1.35, 0);
      group.add(nLbl, sLbl);
    }

    // 5. Magnetic glow rings around poles proportional to relative strength
    if (cfg.switchClosed && !hideField && res.relativeStrength > 0) {
      const auraScale = 0.65 + (res.relativeStrength / 100) * 1.1;
      const bHex = getArrowColorHex('B', theme);
      for (const side of [-1, 1]) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.45 * auraScale, 0.025, 10, 32),
          new THREE.MeshStandardMaterial({
            color: bHex,
            transparent: true,
            opacity: Math.min(0.85, 0.25 + res.relativeStrength / 120),
            emissive: bHex,
            emissiveIntensity: 0.35,
          })
        );
        ring.rotation.y = Math.PI / 2;
        ring.position.set(side * (coilLen / 2 + 0.35), 0.55, 0);
        group.add(ring);
      }
    }

    // 6. Tray + Simulated Iron Paperclips (24 total; attracted count rises to cling onto poles!)
    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.16, 2.2),
      new THREE.MeshStandardMaterial({
        color: theme === 'light' ? 0xe2e8f0 : 0x1e293b,
        roughness: 0.6,
      })
    );
    tray.position.set(0, -1.65, 0);
    group.add(tray);

    const totalClips = 24;
    const attractedCount = hideField ? 0 : res.simulatedPaperclips;
    const clipGeo = new THREE.TorusGeometry(0.12, 0.025, 8, 16);
    const clipMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.85,
      roughness: 0.2,
    });

    for (let i = 0; i < totalClips; i++) {
      const clip = new THREE.Mesh(clipGeo, clipMat);
      clip.scale.set(1.4, 0.75, 1);
      if (i < attractedCount) {
        // Clinging in chains under the left and right ends of the core/coil
        const side = i % 2 === 0 ? -1 : 1;
        const rank = Math.floor(i / 2);
        const col = rank % 3;
        const row = Math.floor(rank / 3);
        clip.position.set(
          side * (coilLen / 2 + 0.28) + (col - 1) * 0.22,
          0.02 - row * 0.25,
          ((i * 19) % 5 - 2) * 0.08
        );
        clip.rotation.z = Math.PI / 2 + ((i % 3) - 1) * 0.15;
      } else {
        // Resting flat in the tray below
        const rx = ((i % 8) - 3.5) * 0.62;
        const rz = (Math.floor(i / 8) - 1) * 0.52;
        clip.position.set(rx, -1.52, rz);
        clip.rotation.x = Math.PI / 2;
        clip.rotation.z = (i * 0.7) % Math.PI;
      }
      group.add(clip);
    }
  };

  useEffect(() => {
    if (groupRef.current && mode === 'single') {
      rebuildScene(groupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, mode, hideField, hidePoles, theme]);

  const renderMiniElectromagnetSVG = (c: ElectromagnetConfig, label: string) => {
    const r = computeElectromagnet(c);
    const visTurns = Math.max(5, Math.min(18, Math.round(c.turns / 3)));
    const clips = hideField ? 0 : r.simulatedPaperclips;
    return (
      <div className="em-compare-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>{label}</strong>
          <span className="em-concept-badge">{CORE_LABELS_ZH[c.core]}</span>
        </div>
        <svg viewBox="0 0 320 185" style={{ width: '100%', height: 'auto' }}>
          {/* Core */}
          {c.core !== 'none' && (
            <rect
              x={44}
              y={52}
              width={232}
              height={32}
              rx={6}
              fill={c.core === 'soft_iron' ? '#94a3b8' : '#d97706'}
            />
          )}
          {/* Coil turns */}
          {Array.from({ length: visTurns }).map((_, i) => {
            const x = 68 + (i / (visTurns - 1)) * 184;
            return (
              <rect
                key={i}
                x={x - 3}
                y={44}
                width={6}
                height={48}
                rx={3}
                fill={PHYSICS_COLORS.current}
              />
            );
          })}
          {/* Attracted paperclips hanging from poles */}
          {Array.from({ length: clips }).map((_, i) => {
            const side = i % 2 === 0 ? 58 : 262;
            const rank = Math.floor(i / 2);
            const row = Math.floor(rank / 3);
            const col = (rank % 3) - 1;
            return (
              <ellipse
                key={i}
                cx={side + col * 12}
                cy={96 + row * 18}
                rx={4}
                ry={7}
                fill="none"
                stroke="#e2e8f0"
                strokeWidth={2}
              />
            );
          })}
          <text x={160} y={176} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
            電流 {c.currentAmp.toFixed(1)} A ｜ {c.turns} 匝
          </text>
        </svg>

        <div className="em-readout-row">
          <span>相對磁場強弱（模擬）</span>
          <strong style={{ color: PHYSICS_COLORS.field }}>
            {hideField ? '已隱藏' : `${r.strengthLevelZh}（${r.relativeStrength}）`}
          </strong>
        </div>
        <div className="em-readout-row">
          <span>模擬吸附迴紋針數</span>
          <strong>{hideField ? '已隱藏' : `約 ${r.simulatedPaperclips} 個（模擬結果）`}</strong>
        </div>
      </div>
    );
  };

  return (
    <UnitWorkspaceLayout
      controlsAriaLabel="電磁鐵操作區"
      stage={
        <>
        {mode === 'single' ? (
          <>
            <div className="em-stage-top-left">
              <span className="em-legend-chip em-chip-i">
                I {cfg.switchClosed ? `${cfg.currentAmp.toFixed(1)} A` : '斷電'}
              </span>
              <span className="em-legend-chip em-chip-b">
                相對磁性：{hideField ? '已隱藏' : res.strengthLevelZh}
              </span>
            </div>

            <ThreeViewport
              theme={theme}
              paused={paused}
              cameraPreset={{ position: [0.3, 2.6, 8.2], target: [0, 0.2, 0] }}
              onDoubleReset={onRequestReset}
              fallback2D={
                <div style={{ padding: 16, width: '100%' }}>
                  {renderMiniElectromagnetSVG(cfg, '電磁鐵 2D 互動模式')}
                </div>
              }
              onInit={({ scene }) => {
                const grp = new THREE.Group();
                scene.add(grp);
                groupRef.current = grp;
                rebuildScene(grp);
                return {
                  onFrame: (dt) => {
                    tracerRef.current?.tick(dt, traceEnabledRef.current);
                  },
                  onCleanup: () => {
                    groupRef.current = null;
                    tracerRef.current = null;
                  },
                };
              }}
            />

            <div className="em-stage-bottom-left">
              <span className="em-status-pill">
                {hideField
                  ? '吸附結果已隱藏（預測模式）'
                  : `模擬吸附：${res.simulatedPaperclips} 個迴紋針（教學模擬結果，非實測數值）`}
              </span>
            </div>

            <StageQuickToggles
              powerActive={cfg.switchClosed}
              onTogglePower={() => setCfg((c) => ({ ...c, switchClosed: !c.switchClosed }))}
            />
          </>
        ) : (
          <div className="em-compare-grid">
            {renderMiniElectromagnetSVG(activePreset.leftConfig, activePreset.leftLabel)}
            {renderMiniElectromagnetSVG(activePreset.rightConfig, activePreset.rightLabel)}
            <div style={{ gridColumn: '1 / -1', textAlign: 'center' }}>
              <span className="em-status-pill">{activePreset.controlledNote}</span>
            </div>
          </div>
        )}

        <PredictionOverlay
          prediction={prediction}
          label="磁性強弱與磁極"
          onReveal={onRevealPrediction}
        />
        </>
      }
      controls={
        <>
        <div className="em-ctrl-group">
          <div className="em-ctrl-label">實驗模式</div>
          <div className="em-seg">
            <button
              type="button"
              className={`em-seg-btn ${mode === 'single' ? 'is-active' : ''}`}
              onClick={() => setMode('single')}
            >
              單組實驗（3D）
            </button>
            <button
              type="button"
              className={`em-seg-btn ${mode === 'compare' ? 'is-active' : ''}`}
              onClick={() => setMode('compare')}
            >
              控制變因並排比較
            </button>
          </div>
        </div>

        {mode === 'single' ? (
          <>
            <div className="em-ctrl-group">
              <div className="em-ctrl-label">電源控制</div>
              <div className="em-btn-row">
                <button
                  type="button"
                  className={`em-btn ${cfg.switchClosed ? 'is-on' : 'is-primary'}`}
                  onClick={() => setCfg((c) => ({ ...c, switchClosed: !c.switchClosed }))}
                >
                  {cfg.switchClosed ? '斷電' : '通電'}
                </button>
                <button
                  type="button"
                  className="em-btn"
                  onClick={() =>
                    setCfg((c) => ({ ...c, batteryPolarity: c.batteryPolarity === 1 ? -1 : 1 }))
                  }
                >
                  反轉電流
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
              <div className="em-ctrl-label">
                <span>電流大小</span>
                <span className="em-ctrl-val">{cfg.currentAmp.toFixed(1)} A</span>
              </div>
              <input
                type="range"
                className="em-range"
                min={0.5}
                max={5.0}
                step={0.5}
                value={cfg.currentAmp}
                onChange={(e) => setCfg((c) => ({ ...c, currentAmp: Number(e.target.value) }))}
              />

              <div className="em-ctrl-label" style={{ marginTop: 4 }}>
                <span>相同長度內的線圈匝數</span>
                <span className="em-ctrl-val">{cfg.turns} 匝</span>
              </div>
              <input
                type="range"
                className="em-range"
                min={10}
                max={60}
                step={5}
                value={cfg.turns}
                onChange={(e) => setCfg((c) => ({ ...c, turns: Number(e.target.value) }))}
              />
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">抽換鐵芯材質</div>
              <div className="em-seg">
                {(['soft_iron', 'none', 'copper'] as CoreMaterial[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`em-seg-btn ${cfg.core === m ? 'is-active' : ''}`}
                    onClick={() => setCfg((c) => ({ ...c, core: m }))}
                  >
                    {m === 'soft_iron' ? '軟鐵芯' : m === 'none' ? '無鐵芯' : '銅棒'}
                  </button>
                ))}
              </div>
            </div>

            <div className="em-readout-row">
              <span>相對磁場強度指標</span>
              <strong>{hideField ? '—' : `${res.relativeStrength} / 100`}</strong>
            </div>
            <div className="em-readout-row">
              <span>模擬吸附數量</span>
              <strong>{hideField ? '—' : `${res.simulatedPaperclips} 個（模擬結果）`}</strong>
            </div>
          </>
        ) : (
          <div className="em-ctrl-group">
            <div className="em-ctrl-label">選擇控制變因對照組</div>
            {ELECTROMAGNET_COMPARISONS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`em-btn ${presetId === p.id ? 'is-primary' : ''}`}
                onClick={() => setPresetId(p.id)}
              >
                {p.title}
              </button>
            ))}
            <p className="em-note-subtle" style={{ marginTop: 6 }}>
              {activePreset.controlledNote}。吸附數量為教學模擬結果，用以呈現變因對磁性強弱的影響趨勢。
            </p>
          </div>
        )}
        </>
      }
    />
  );
};
