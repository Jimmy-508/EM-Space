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
import {
  createBattery3D,
  createCompass3D,
  createVectorArrow3D,
  getArrowColorHex,
  makeTextSprite,
} from '../three/primitives';
import { clearGroup } from '../three/webgl';
import { UnitCommonProps } from '../types/app';

const CAM_PRESETS: Record<string, CameraPreset> = {
  iso: { position: [5.8, 4.8, 6.6], target: [-0.3, -0.3, 0] },
  top: { position: [-0.3, 8.6, 0.01], target: [-0.3, -0.3, 0] },
  south: { position: [-0.3, 1.6, 8.2], target: [-0.3, -0.3, 0] },
};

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
  const [camKey, setCamKey] = useState<string>('iso');
  const [camTrigger, setCamTrigger] = useState(0);

  useEffect(() => {
    if (resetSignal === 0) return;
    setState(DEFAULT_OERSTED_STATE);
    setShowField(true);
    setCamKey('iso');
    setCamTrigger((t) => t + 1);
  }, [resetSignal]);

  const hideResult = prediction.enabled && !prediction.revealed && prediction.hideField;
  const result = useMemo(() => computeOersted(state), [state]);

  const groupRef = useRef<THREE.Group | null>(null);
  const needleRef = useRef<THREE.Group | null>(null);
  const targetNeedleYawRef = useRef<number>(Math.PI / 2);
  const currentNeedleYawRef = useRef<number>(Math.PI / 2);
  const pulsesRef = useRef<THREE.Mesh[]>([]);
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
    needleRef.current = null;

    // Lab table base with cardinal N/S/E/W markers (North = -Z, South = +Z, East = +X, West = -X)
    const tableGeo = new THREE.BoxGeometry(8.2, 0.16, 6.4);
    const tableMat = new THREE.MeshStandardMaterial({
      color: theme === 'light' ? 0xe2e8f0 : 0x0f172a,
      roughness: 0.7,
    });
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.position.y = -1.65;
    group.add(table);

    const cardinals: [string, [number, number, number]][] = [
      ['北 N', [0, -1.45, -2.85]],
      ['南 S', [0, -1.45, 2.85]],
      ['東 E', [3.6, -1.45, 0]],
      ['西 W', [-3.6, -1.45, 0]],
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
    for (const zPos of [-2.4, 2.4]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.65, 12), postMat);
      post.position.set(0, -0.82, zPos);
      group.add(post);
    }

    // Long straight copper wire along Z axis (x=0, y=0)
    const wireMat = new THREE.MeshStandardMaterial({
      color: state.switchClosed ? PHYSICS_COLORS.currentHex : PHYSICS_COLORS.copperHex,
      metalness: 0.55,
      roughness: 0.3,
      emissive: state.switchClosed ? PHYSICS_COLORS.currentHex : 0x000000,
      emissiveIntensity: state.switchClosed ? 0.25 : 0,
    });
    const mainWire = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 4.9, 16), wireMat);
    mainWire.rotation.x = Math.PI / 2;
    group.add(mainWire);

    // Side circuit loop (Battery + Switch + Current-limiting Resistor) on the West (-X) side
    const circuitPts = [
      new THREE.Vector3(0, 0, 2.4),
      new THREE.Vector3(-2.6, 0, 2.4),
      new THREE.Vector3(-2.6, -1.35, 2.4),
      new THREE.Vector3(-2.6, -1.35, -2.4),
      new THREE.Vector3(-2.6, 0, -2.4),
      new THREE.Vector3(0, 0, -2.4),
    ];
    const loopCurve = new THREE.CatmullRomCurve3(circuitPts, false, 'catmullrom', 0.05);
    const loopMesh = new THREE.Mesh(
      new THREE.TubeGeometry(loopCurve, 48, 0.036, 8, false),
      new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.4, roughness: 0.45 })
    );
    group.add(loopMesh);

    // Battery on West rail (-2.6, -1.35, 0) rotated along Z
    // When S_TO_N (current enters +Z end, flows toward -Z): '+' faces +Z!
    const bat = createBattery3D(state.currentDir === 'S_TO_N' ? -1 : 1, 0.55);
    bat.rotation.y = Math.PI / 2;
    bat.position.set(-2.6, -1.35, 0);
    group.add(bat);

    // Current-limiting resistor (限流電阻) on -Z segment
    const resMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.72, 16),
      new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.5 })
    );
    resMesh.rotation.z = Math.PI / 2;
    resMesh.position.set(-1.3, 0, -2.4);
    group.add(resMesh);
    const resLbl = makeTextSprite('限流電阻', { color: '#CBD5E1', scale: 0.34 });
    resLbl.position.set(-1.3, 0.42, -2.4);
    group.add(resLbl);

    // Knife switch on +Z segment
    const switchBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 0.1, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x334155 })
    );
    switchBase.position.set(-1.3, -0.05, 2.4);
    group.add(switchBase);

    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.06, 0.08),
      new THREE.MeshStandardMaterial({
        color: state.switchClosed ? 0x22c55e : 0xf59e0b,
        metalness: 0.6,
        roughness: 0.25,
      })
    );
    blade.position.set(-1.3, state.switchClosed ? 0.05 : 0.26, 2.4);
    blade.rotation.z = state.switchClosed ? 0 : 0.65;
    group.add(blade);

    const swLbl = makeTextSprite(state.switchClosed ? '開關：閉合' : '開關：斷開', {
      color: state.switchClosed ? '#4ADE80' : '#FBBF24',
      scale: 0.35,
    });
    swLbl.position.set(-1.3, 0.52, 2.4);
    group.add(swLbl);

    // Current direction arrow (cleanly detached above wire) + sleek flow pulses
    if (state.switchClosed) {
      const iDir = new THREE.Vector3(0, 0, state.currentDir === 'S_TO_N' ? -1 : 1);
      const iHex = getArrowColorHex('I', theme);
      group.add(
        createVectorArrow3D(
          new THREE.Vector3(0, 0.30, -iDir.z * 0.65),
          iDir,
          1.4,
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
        p.position.set(0, 0, -1.8 + i * 1.2);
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
  };

  useEffect(() => {
    if (groupRef.current) {
      rebuildScene(groupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, showField, hideResult, theme]);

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
    <div className="em-workspace">
      <div className="em-stage">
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
          onInit={({ scene }) => {
            const grp = new THREE.Group();
            scene.add(grp);
            groupRef.current = grp;
            rebuildScene(grp);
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
                // Animate current charge pulses along wire
                if (pulseActiveRef.current) {
                  const speed = 1.6 * pulseDirRef.current;
                  for (const m of pulsesRef.current) {
                    m.position.z += speed * dt;
                    if (m.position.z < -2.3) m.position.z = 2.3;
                    if (m.position.z > 2.3) m.position.z = -2.3;
                  }
                }
              },
              onCleanup: () => {
                groupRef.current = null;
                needleRef.current = null;
                pulsesRef.current = [];
              },
            };
          }}
        />

        <div className="em-stage-bottom-left">
          <span className="em-status-pill">
            {hideResult ? '磁針偏轉已隱藏（請先預測）' : `磁針 N 極：${result.deflectionTextZh}`}
          </span>
        </div>

        <PredictionOverlay
          prediction={prediction}
          label="磁針偏轉與磁場"
          onReveal={onRevealPrediction}
        />
      </div>

      <aside className="em-controls" aria-label="厄斯特實驗操作區">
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
          <div className="em-ctrl-label">環境與顯示</div>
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
          </div>
        </div>

        <div className="em-readout-row">
          <span>偏轉觀察</span>
          <strong>{hideResult ? '已隱藏' : result.deflectionTextZh}</strong>
        </div>
      </aside>
    </div>
  );
};
