import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ACGeneratorState,
  DEFAULT_AC_GENERATOR_STATE,
  evaluateACGenerator,
  getGeneratorAngularSpeed,
  normalizeGenAngle,
  stepACGenerator,
} from '../physics/induction';
import { PHYSICS_COLORS } from '../physics/constants';
import { CameraPreset, ThreeViewport } from './ThreeViewport';
import { PredictionOverlay } from './PredictionOverlay';
import { UnitWorkspaceLayout } from './UnitWorkspaceLayout';
import {
  createVectorArrow3D,
  getArrowColorHex,
  makeTextSprite,
} from '../three/primitives';
import { createKeepOutAnchor } from '../three/labelManager';
import { clearGroup } from '../three/webgl';
import { PredictionState, ThemeMode } from '../types/app';

const GEN_CAM_PRESETS: Record<string, CameraPreset> = {
  iso: { position: [4.6, 3.1, 7.8], target: [0, -0.35, 0.3] },
  front: { position: [0, 0.0, 8.6], target: [0, -0.25, 0.3] },
  rings: { position: [2.4, 1.3, 4.8], target: [0, -0.1, 1.65] },
};

interface InductionGeneratorPanelProps {
  theme: ThemeMode;
  paused: boolean;
  resetSignal: number;
  prediction: PredictionState;
  onRevealPrediction: () => void;
  onRequestReset?: () => void;
  modeSwitcher?: React.ReactNode;
}

export const InductionGeneratorPanel: React.FC<InductionGeneratorPanelProps> = ({
  theme,
  paused,
  resetSignal,
  prediction,
  onRevealPrediction,
  onRequestReset,
  modeSwitcher,
}) => {
  const [viewDim, setViewDim] = useState<'3d' | '2d' | 'compareMotor'>('3d');
  const [running, setRunning] = useState(DEFAULT_AC_GENERATOR_STATE.running);
  const [rotationDir, setRotationDir] = useState<1 | -1>(DEFAULT_AC_GENERATOR_STATE.rotationDir);
  const [speedLevel, setSpeedLevel] = useState(DEFAULT_AC_GENERATOR_STATE.speedLevel);
  const [slowMotion, setSlowMotion] = useState(DEFAULT_AC_GENERATOR_STATE.slowMotion);
  const [showField, setShowField] = useState(false);
  const [showCurrent, setShowCurrent] = useState(true);
  const [showWaveform, setShowWaveform] = useState(true);
  const [camKey, setCamKey] = useState('iso');
  const [camTrigger, setCamTrigger] = useState(0);

  const [displayTheta, setDisplayTheta] = useState(0);
  const [displayCurrent, setDisplayCurrent] = useState(0);
  const [waveHistory, setWaveHistory] = useState<number[]>(() => Array(72).fill(0));

  const genRef = useRef<ACGeneratorState>({ ...DEFAULT_AC_GENERATOR_STATE });
  const manualOmegaRef = useRef(0);
  const lastManualTimeRef = useRef(0);

  const hideCurrent = prediction.enabled && !prediction.revealed && (prediction.hideField || prediction.hideForce);
  const showCurrentRef = useRef(showCurrent && !hideCurrent);
  showCurrentRef.current = showCurrent && !hideCurrent;

  const rootRef = useRef<THREE.Group | null>(null);
  const rotorRef = useRef<THREE.Group | null>(null);
  const galvoNeedleRef = useRef<THREE.Group | null>(null);
  const arrowIARef = useRef<THREE.Group | null>(null);
  const arrowIBRef = useRef<THREE.Group | null>(null);
  const uiAccRef = useRef(0);
  const currentGalvoRadRef = useRef(0);

  useEffect(() => {
    if (resetSignal === 0) return;
    genRef.current = { ...DEFAULT_AC_GENERATOR_STATE };
    manualOmegaRef.current = 0;
    setViewDim('3d');
    setRunning(DEFAULT_AC_GENERATOR_STATE.running);
    setRotationDir(DEFAULT_AC_GENERATOR_STATE.rotationDir);
    setSpeedLevel(DEFAULT_AC_GENERATOR_STATE.speedLevel);
    setSlowMotion(false);
    setShowField(false);
    setShowCurrent(true);
    setShowWaveform(true);
    setDisplayTheta(0);
    setDisplayCurrent(0);
    setWaveHistory(Array(72).fill(0));
    setCamKey('iso');
    setCamTrigger((t) => t + 1);
  }, [resetSignal]);

  const COIL_R = 1.0;
  const COIL_LEN = 2.1;

  const syncVisuals = (thetaDeg: number, omegaDegPerSec: number, dt: number) => {
    const frame = evaluateACGenerator(thetaDeg, omegaDegPerSec);
    const rad = (frame.thetaDeg * Math.PI) / 180;

    if (rotorRef.current) {
      rotorRef.current.rotation.z = rad; // +theta rotates CCW in front view
    }

    // Smooth galvanometer needle response
    const targetNeedleRad = hideCurrent ? 0 : -(frame.galvoAngleDeg * Math.PI) / 180;
    currentGalvoRadRef.current +=
      (targetNeedleRad - currentGalvoRadRef.current) * Math.min(1, dt * 14);
    if (galvoNeedleRef.current) {
      galvoNeedleRef.current.rotation.z = currentGalvoRadRef.current;
    }

    // Detach gold I arrows radially outward from Arm A & Arm B so they never embed into copper coil!
    const posA = new THREE.Vector3(-Math.cos(rad) * (COIL_R + 0.22), -Math.sin(rad) * (COIL_R + 0.22), 0);
    const posB = new THREE.Vector3(Math.cos(rad) * (COIL_R + 0.22), Math.sin(rad) * (COIL_R + 0.22), 0);
    const magScale = Math.min(1.15, Math.max(0.35, Math.abs(frame.inducedCurrent) / 85));
    const vis = showCurrentRef.current && frame.armACurrentSign !== 0;

    if (arrowIARef.current && arrowIBRef.current) {
      arrowIARef.current.visible = vis;
      arrowIBRef.current.visible = vis;
      if (vis) {
        arrowIARef.current.position.copy(posA);
        arrowIARef.current.rotation.x = frame.armACurrentSign > 0 ? Math.PI / 2 : -Math.PI / 2;
        arrowIARef.current.scale.set(1, magScale, 1);

        arrowIBRef.current.position.copy(posB);
        arrowIBRef.current.rotation.x = frame.armBCurrentSign > 0 ? Math.PI / 2 : -Math.PI / 2;
        arrowIBRef.current.scale.set(1, magScale, 1);
      }
    }

    return frame;
  };

  const buildCurrentArrow = (): THREE.Group => {
    const g = new THREE.Group();
    const iHex = getArrowColorHex('I', theme);
    const mat = new THREE.MeshStandardMaterial({
      color: iHex,
      emissive: iHex,
      emissiveIntensity: 0.42,
      roughness: 0.3,
    });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.68, 12), mat);
    shaft.position.y = 0.34;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.118, 0.28, 14), mat);
    head.position.y = 0.82;
    g.add(shaft, head);
    return g;
  };

  const rebuildScene = (root: THREE.Group) => {
    clearGroup(root);

    // 1. Permanent N (-X) & S (+X) Magnets
    const nMag = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 2.15, 2.2),
      new THREE.MeshStandardMaterial({ color: PHYSICS_COLORS.poleNHex, roughness: 0.35 })
    );
    nMag.position.set(-2.05, 0, 0);
    const sMag = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 2.15, 2.2),
      new THREE.MeshStandardMaterial({ color: PHYSICS_COLORS.poleSHex, roughness: 0.35 })
    );
    sMag.position.set(2.05, 0, 0);
    root.add(nMag, sMag);

    const nTag = makeTextSprite('N', { color: '#fff', bgColor: '#DC2626', scale: 0.52 });
    nTag.position.set(-2.05, 1.48, 0);
    const sTag = makeTextSprite('S', { color: '#fff', bgColor: '#2563EB', scale: 0.52 });
    sTag.position.set(2.05, 1.48, 0);
    root.add(nTag, sTag);

    if (showField) {
      root.add(
        createVectorArrow3D(
          new THREE.Vector3(-1.1, 1.44, -0.45),
          new THREE.Vector3(1, 0, 0),
          2.2,
          getArrowColorHex('B', theme),
          { shaftRadius: 0.03 }
        )
      );
      const bTag = makeTextSprite('B 磁場 (N→S)', {
        color: '#38BDF8',
        bgColor: 'rgba(15, 23, 42, 0.92)',
        borderColor: '#0284C7',
        scale: 0.4,
      });
      bTag.position.set(0, 1.88, -0.45);
      root.add(bTag);
    }

    // 2. Rotating Rotor: Rectangular Coil + Hand Crank (back) + TWO COMPLETE SLIP RINGS (front!)
    const rotor = new THREE.Group();
    const matA = new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.55, roughness: 0.28 });
    const matB = new THREE.MeshStandardMaterial({ color: 0x06b6d4, metalness: 0.55, roughness: 0.28 });
    const matBack = new THREE.MeshStandardMaterial({ color: PHYSICS_COLORS.copperHex, metalness: 0.6, roughness: 0.3 });

    const armA = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, COIL_LEN, 14), matA);
    armA.rotation.x = Math.PI / 2;
    armA.position.set(-COIL_R, 0, 0);

    const armB = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, COIL_LEN, 14), matB);
    armB.rotation.x = Math.PI / 2;
    armB.position.set(COIL_R, 0, 0);

    const backBar = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, COIL_R * 2, 12), matBack);
    backBar.rotation.z = Math.PI / 2;
    backBar.position.set(0, 0, -COIL_LEN / 2);

    // Two distinct COMPLETE slip rings separated along Z (ring1Z = 1.42, ring2Z = 1.92)
    const ring1Z = 1.42;
    const ring2Z = 1.92;
    const ringR = 0.36;

    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(ringR, 0.065, 12, 32),
      new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.78, roughness: 0.22 })
    );
    ring1.position.z = ring1Z;

    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(ringR, 0.065, 12, 32),
      new THREE.MeshStandardMaterial({ color: 0x06b6d4, metalness: 0.78, roughness: 0.22 })
    );
    ring2.position.z = ring2Z;

    // Leads connecting Arm A -> Ring 1, and Arm B -> Ring 2 (passing cleanly through Ring 1 center!)
    const leadA = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-COIL_R, 0, COIL_LEN / 2),
          new THREE.Vector3(-ringR, 0, COIL_LEN / 2 + 0.14),
          new THREE.Vector3(-ringR, 0, ring1Z),
        ]),
        14,
        0.048,
        8,
        false
      ),
      matA
    );
    const leadB = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(COIL_R, 0, COIL_LEN / 2),
          new THREE.Vector3(0.22, 0, COIL_LEN / 2 + 0.18),
          new THREE.Vector3(0.22, 0, ring1Z + 0.25),
          new THREE.Vector3(ringR, 0, ring2Z),
        ]),
        18,
        0.048,
        8,
        false
      ),
      matB
    );

    // Central shaft + rear mechanical crank handle (shows mechanical energy input!)
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 4.1, 14),
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.5, roughness: 0.4 })
    );
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.2;

    const crankArm = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.72, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6 })
    );
    crankArm.position.set(0, 0.34, -1.78);
    const crankGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.42, 12),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.4 })
    );
    crankGrip.rotation.x = Math.PI / 2;
    crankGrip.position.set(0, 0.66, -2.0);

    rotor.add(armA, armB, backBar, leadA, leadB, ring1, ring2, shaft, crankArm, crankGrip);
    root.add(rotor);
    rotorRef.current = rotor;

    // 3. Stationary Brushes touching Ring 1 (Left) and Ring 2 (Right)
    const brushMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
    const brush1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.2), brushMat);
    brush1.position.set(-(ringR + 0.16), 0, ring1Z);
    const brush2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.2), brushMat);
    brush2.position.set(ringR + 0.16, 0, ring2Z);
    root.add(brush1, brush2);

    // Protect dual slip rings & brushes with keep-out obstacles so label glides neatly to side!
    const ringKeep = createKeepOutAnchor(46, 2.2);
    ringKeep.position.set(0, 0, 1.66);
    root.add(ringKeep);

    const ringLbl = makeTextSprite('兩個完整集電環與電刷', {
      color: '#CBD5E1',
      category: 'aux',
      shortText: '雙集電環',
      minOffsetPx: 44,
      preferAngleRad: Math.PI / 4,
    });
    ringLbl.position.set(0, 0.36, 1.66);
    root.add(ringLbl);

    // 4. External Circuit + 3D Galvanometer (G) below slip rings
    const galvoY = -1.72;
    const galvoZ = 1.68;
    const wireMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.45, roughness: 0.4 });
    const extLeft = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-(ringR + 0.24), 0, ring1Z),
          new THREE.Vector3(-1.05, 0, ring1Z),
          new THREE.Vector3(-1.05, galvoY, galvoZ),
          new THREE.Vector3(-0.56, galvoY, galvoZ),
        ]),
        24,
        0.034,
        8,
        false
      ),
      wireMat
    );
    const extRight = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(ringR + 0.24, 0, ring2Z),
          new THREE.Vector3(1.05, 0, ring2Z),
          new THREE.Vector3(1.05, galvoY, galvoZ),
          new THREE.Vector3(0.56, galvoY, galvoZ),
        ]),
        24,
        0.034,
        8,
        false
      ),
      wireMat
    );
    root.add(extLeft, extRight);

    // 3D Galvanometer Dial Box
    const meterGroup = new THREE.Group();
    meterGroup.position.set(0, galvoY, galvoZ);
    const caseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.88, 0.32),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.2 })
    );
    const faceMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.02, 0.72),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 })
    );
    faceMesh.position.z = 0.165;
    meterGroup.add(caseMesh, faceMesh);

    const needleGrp = new THREE.Group();
    needleGrp.position.set(0, -0.22, 0.18);
    const needleBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.036, 0.46, 0.02),
      new THREE.MeshStandardMaterial({ color: PHYSICS_COLORS.poleNHex })
    );
    needleBar.position.y = 0.23;
    const pivot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.03, 14),
      new THREE.MeshStandardMaterial({ color: 0x0f172a })
    );
    pivot.rotation.x = Math.PI / 2;
    needleGrp.add(needleBar, pivot);
    meterGroup.add(needleGrp);
    galvoNeedleRef.current = needleGrp;

    const gLbl = makeTextSprite('檢流計 G', { color: '#FBBF24', borderColor: '#F59E0B', scale: 0.34 });
    gLbl.position.set(0, -0.68, 0.15);
    meterGroup.add(gLbl);
    root.add(meterGroup);

    // 5. Dynamic I arrows on Arm A and Arm B
    const ia = buildCurrentArrow();
    const ib = buildCurrentArrow();
    root.add(ia, ib);
    arrowIARef.current = ia;
    arrowIBRef.current = ib;

    syncVisuals(genRef.current.thetaDeg, getGeneratorAngularSpeed(genRef.current), 0.1);
  };

  useEffect(() => {
    if (rootRef.current && viewDim === '3d') {
      rebuildScene(rootRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showField, theme, viewDim]);

  // 2D mode animation loop when viewDim === '2d'
  useEffect(() => {
    if (viewDim !== '2d' || paused) return;
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      if (genRef.current.running) {
        genRef.current = stepACGenerator(genRef.current, dt);
      } else {
        manualOmegaRef.current *= Math.max(0, 1 - dt * 8);
      }
      const omega = genRef.current.running ? getGeneratorAngularSpeed(genRef.current) : manualOmegaRef.current;
      const frame = evaluateACGenerator(genRef.current.thetaDeg, omega);
      uiAccRef.current += dt;
      if (uiAccRef.current >= 0.05) {
        uiAccRef.current = 0;
        setDisplayTheta(Math.round(frame.thetaDeg));
        setDisplayCurrent(Math.round(frame.inducedCurrent));
        setWaveHistory((h) => [...h.slice(1), frame.inducedCurrent]);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [viewDim, paused]);

  const handleManualAngle = (deg: number) => {
    const now = performance.now();
    const prevTheta = genRef.current.thetaDeg;
    const clamped = normalizeGenAngle(deg);
    let diff = clamped - prevTheta;
    if (diff > 180) diff -= 360;
    if (diff < -180) diff += 360;
    const dtSec = Math.max(0.02, (now - lastManualTimeRef.current) / 1000);
    lastManualTimeRef.current = now;

    // Live manual drag angular velocity drives real-time induced current!
    manualOmegaRef.current = Math.max(-130, Math.min(130, diff / dtSec));
    genRef.current = { ...genRef.current, running: false, thetaDeg: clamped };
    setRunning(false);
    setDisplayTheta(Math.round(clamped));
    const f = syncVisuals(clamped, manualOmegaRef.current, 0.05);
    setDisplayCurrent(Math.round(f.inducedCurrent));
    setWaveHistory((h) => [...h.slice(1), f.inducedCurrent]);
  };

  const handleStep = () => {
    const stepDeg = genRef.current.rotationDir * 15;
    handleManualAngle(genRef.current.thetaDeg + stepDeg);
  };

  const liveFrame = useMemo(() => {
    const omega = running ? getGeneratorAngularSpeed(genRef.current) : manualOmegaRef.current;
    return evaluateACGenerator(displayTheta, omega);
  }, [displayTheta, running, rotationDir, speedLevel, slowMotion]);

  const renderWaveformDock = () => {
    if (!showWaveform || hideCurrent || viewDim === 'compareMotor') return null;
    const w = 360;
    const h = 64;
    const midY = h / 2;
    const pts = waveHistory
      .map((val, i) => {
        const x = (i / (waveHistory.length - 1)) * w;
        const y = midY - (val / 108) * (midY - 7);
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
    const signedText = displayCurrent > 0 ? `+${displayCurrent}` : `${displayCurrent}`;
    return (
      <div className="em-gen-waveform-dock" aria-label="感應電流波形顯示區">
        <div className="em-gen-waveform-meta">
          <span style={{ color: 'var(--color-current)', fontWeight: 700 }}>
            感應電流波形（模擬）
          </span>
          <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
            I = {signedText}
          </span>
        </div>
        <svg className="em-gen-waveform-svg" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
          <line x1={0} y1={midY} x2={w} y2={midY} stroke="#475569" strokeDasharray="4 4" strokeWidth={1.1} />
          <line x1={0} y1={8} x2={w} y2={8} stroke="#334155" strokeOpacity={0.35} strokeWidth={0.8} />
          <line x1={0} y1={h - 8} x2={w} y2={h - 8} stroke="#334155" strokeOpacity={0.35} strokeWidth={0.8} />
          <path d={pts} fill="none" stroke={PHYSICS_COLORS.current} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
        </svg>
      </div>
    );
  };

  const render2DGeneratorSVG = () => {
    const rad = (displayTheta * Math.PI) / 180;
    const cx = 210;
    const cy = 148;
    const r = 68;
    const ax = cx - Math.cos(rad) * r;
    const ay = cy + Math.sin(rad) * r;
    const bx = cx + Math.cos(rad) * r;
    const by = cy - Math.sin(rad) * r;
    const cur = hideCurrent ? 0 : displayCurrent;
    const galvoDeg = (cur / 100) * 52;

    return (
      <div className="em-2d-viewport">
        <svg viewBox="0 0 420 350">
          <rect x={22} y={76} width={44} height={144} rx={6} fill={PHYSICS_COLORS.poleN} />
          <text x={44} y={156} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={22}>N</text>
          <rect x={354} y={76} width={44} height={144} rx={6} fill={PHYSICS_COLORS.poleS} />
          <text x={376} y={156} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={22}>S</text>

          {showField && (
            <g stroke={PHYSICS_COLORS.field} strokeWidth={2} opacity={0.7}>
              {[104, 148, 192].map((y) => (
                <g key={y}>
                  <line x1={78} y1={y} x2={340} y2={y} />
                  <polygon points="8,0 -5,-5 -5,5" fill={PHYSICS_COLORS.field} transform={`translate(342,${y})`} />
                </g>
              ))}
            </g>
          )}

          {/* Rotating coil bar */}
          <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#94a3b8" strokeWidth={5} />
          <circle cx={ax} cy={ay} r={16} fill="var(--bg-surface)" stroke="#f97316" strokeWidth={3.5} />
          <circle cx={bx} cy={by} r={16} fill="var(--bg-surface)" stroke="#06b6d4" strokeWidth={3.5} />

          {/* Current symbols ⊙ / ⊗ on Arm A & B */}
          {showCurrent && !hideCurrent && Math.abs(cur) >= 2 && (
            <>
              {cur > 0 ? (
                <>
                  <circle cx={ax} cy={ay} r={5} fill={PHYSICS_COLORS.current} />
                  <g stroke={PHYSICS_COLORS.current} strokeWidth={3}>
                    <line x1={bx - 7} y1={by - 7} x2={bx + 7} y2={by + 7} />
                    <line x1={bx + 7} y1={by - 7} x2={bx - 7} y2={by + 7} />
                  </g>
                </>
              ) : (
                <>
                  <g stroke={PHYSICS_COLORS.current} strokeWidth={3}>
                    <line x1={ax - 7} y1={ay - 7} x2={ax + 7} y2={ay + 7} />
                    <line x1={ax + 7} y1={ay - 7} x2={ax - 7} y2={ay + 7} />
                  </g>
                  <circle cx={bx} cy={by} r={5} fill={PHYSICS_COLORS.current} />
                </>
              )}
            </>
          )}

          {/* Galvanometer at bottom */}
          <rect x={148} y={252} width={124} height={78} rx={8} fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth={2} />
          <text x={210} y={272} textAnchor="middle" fill="var(--text-secondary)" fontSize={12} fontWeight={700}>檢流計 G</text>
          <text x={168} y={290} fill="var(--text-muted)" fontSize={11}>−</text>
          <text x={210} y={286} textAnchor="middle" fill="var(--text-muted)" fontSize={11}>0</text>
          <text x={250} y={290} fill="var(--text-muted)" fontSize={11}>+</text>
          <g transform={`translate(210,318) rotate(${galvoDeg})`}>
            <line x1={0} y1={0} x2={0} y2={-36} stroke={PHYSICS_COLORS.poleN} strokeWidth={3.5} strokeLinecap="round" />
            <circle r={4} fill="#fbbf24" />
          </g>
        </svg>
      </div>
    );
  };

  const renderMotorVsGeneratorComparison = () => (
    <div className="em-compare-grid">
      <div className="em-compare-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>簡易直流電動機（馬達）</strong>
          <span className="em-concept-badge">電能 → 機械能</span>
        </div>
        <svg viewBox="0 0 300 155" style={{ width: '100%', height: 'auto' }}>
          <rect x={14} y={30} width={28} height={82} rx={4} fill={PHYSICS_COLORS.poleN} />
          <text x={28} y={76} textAnchor="middle" fill="#fff" fontWeight={800}>N</text>
          <rect x={258} y={30} width={28} height={82} rx={4} fill={PHYSICS_COLORS.poleS} />
          <text x={272} y={76} textAnchor="middle" fill="#fff" fontWeight={800}>S</text>
          <rect x={82} y={42} width={136} height={58} rx={4} fill="none" stroke={PHYSICS_COLORS.current} strokeWidth={4} />
          {/* Split-ring commutator */}
          <path d="M 134,112 A 16,16 0 0,0 166,112" fill="none" stroke="#f97316" strokeWidth={5} strokeDasharray="18 8" />
          <text x={150} y={142} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
            外部接「電池」＋半圓形分裂環（換向器）
          </text>
        </svg>
        <div className="em-readout-row">
          <span>輸入 → 輸出</span>
          <strong style={{ color: PHYSICS_COLORS.force }}>輸入電能 → 產生機械運動</strong>
        </div>
        <div className="em-readout-row">
          <span>關鍵構造</span>
          <strong>半圓形分裂環換向器（每半圈換向）</strong>
        </div>
      </div>

      <div className="em-compare-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>簡易交流發電機</strong>
          <span className="em-concept-badge">機械能 → 電能</span>
        </div>
        <svg viewBox="0 0 300 155" style={{ width: '100%', height: 'auto' }}>
          <rect x={14} y={30} width={28} height={82} rx={4} fill={PHYSICS_COLORS.poleN} />
          <text x={28} y={76} textAnchor="middle" fill="#fff" fontWeight={800}>N</text>
          <rect x={258} y={30} width={28} height={82} rx={4} fill={PHYSICS_COLORS.poleS} />
          <text x={272} y={76} textAnchor="middle" fill="#fff" fontWeight={800}>S</text>
          <rect x={82} y={42} width={136} height={58} rx={4} fill="none" stroke={PHYSICS_COLORS.field} strokeWidth={4} />
          {/* Two complete slip rings */}
          <circle cx={136} cy={114} r={10} fill="none" stroke="#f97316" strokeWidth={4} />
          <circle cx={164} cy={114} r={10} fill="none" stroke="#06b6d4" strokeWidth={4} />
          <text x={150} y={142} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
            外力轉動轉軸＋兩個完整集電環 → 檢流計
          </text>
        </svg>
        <div className="em-readout-row">
          <span>輸入 → 輸出</span>
          <strong style={{ color: PHYSICS_COLORS.current }}>輸入機械能 → 產生感應電能</strong>
        </div>
        <div className="em-readout-row">
          <span>關鍵構造</span>
          <strong>兩個完整集電環（輸出交流電）</strong>
        </div>
      </div>
    </div>
  );

  return (
    <UnitWorkspaceLayout
      controlsAriaLabel="發電機原理操作區"
      stage={
        viewDim === 'compareMotor' ? (
          <>
            {renderMotorVsGeneratorComparison()}
            <PredictionOverlay
              prediction={prediction}
              label="感應電流與波形"
              onReveal={onRevealPrediction}
            />
          </>
        ) : (
          <>
            <div className="em-gen-model-area">
              <div className="em-stage-top-left">
                <span className="em-legend-chip em-chip-i">
                  <span className="em-dot" style={{ background: PHYSICS_COLORS.current }} />I 感應電流
                </span>
                <span className="em-legend-chip em-chip-b">
                  <span className="em-dot" style={{ background: PHYSICS_COLORS.field }} />B 磁場（N→S）
                </span>
              </div>

              <div className="em-stage-top-right">
                {(
                  [
                    ['iso', '立體'],
                    ['front', '正面'],
                    ['rings', '特寫雙集電環'],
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
                  cameraPreset={GEN_CAM_PRESETS[camKey]}
                  cameraTrigger={camTrigger}
                  onDoubleReset={onRequestReset}
                  fallback2D={render2DGeneratorSVG()}
                  onInit={({ scene }) => {
                    const grp = new THREE.Group();
                    scene.add(grp);
                    rootRef.current = grp;
                    rebuildScene(grp);
                    return {
                      onFrame: (dt) => {
                        if (genRef.current.running) {
                          genRef.current = stepACGenerator(genRef.current, dt);
                        } else {
                          manualOmegaRef.current *= Math.max(0, 1 - dt * 8);
                          if (Math.abs(manualOmegaRef.current) < 0.8) manualOmegaRef.current = 0;
                        }
                        const omega = genRef.current.running
                          ? getGeneratorAngularSpeed(genRef.current)
                          : manualOmegaRef.current;
                        const frame = syncVisuals(genRef.current.thetaDeg, omega, dt);
                        uiAccRef.current += dt;
                        if (uiAccRef.current >= 0.06) {
                          uiAccRef.current = 0;
                          setDisplayTheta(Math.round(frame.thetaDeg));
                          setDisplayCurrent(Math.round(frame.inducedCurrent));
                          setWaveHistory((h) => [...h.slice(1), frame.inducedCurrent]);
                        }
                      },
                      onCleanup: () => {
                        rootRef.current = null;
                        rotorRef.current = null;
                        galvoNeedleRef.current = null;
                        arrowIARef.current = null;
                        arrowIBRef.current = null;
                      },
                    };
                  }}
                />
              ) : (
                render2DGeneratorSVG()
              )}

              <div className="em-stage-bottom-left">
                <span className="em-status-pill">
                  {hideCurrent ? '感應電流方向已隱藏（請先預測）' : liveFrame.phaseLabelZh}
                </span>
              </div>

              <PredictionOverlay
                prediction={prediction}
                label="感應電流與波形"
                onReveal={onRevealPrediction}
              />
            </div>

            {renderWaveformDock()}
          </>
        )
      }
      controls={
        <>
        {modeSwitcher}
        <div className="em-ctrl-group">
          <div className="em-ctrl-label">視圖與比較</div>
          <div className="em-seg">
            <button
              type="button"
              className={`em-seg-btn ${viewDim === '3d' ? 'is-active' : ''}`}
              onClick={() => setViewDim('3d')}
            >
              3D 模型
            </button>
            <button
              type="button"
              className={`em-seg-btn ${viewDim === '2d' ? 'is-active' : ''}`}
              onClick={() => setViewDim('2d')}
            >
              2D 剖面
            </button>
            <button
              type="button"
              className={`em-seg-btn ${viewDim === 'compareMotor' ? 'is-active' : ''}`}
              onClick={() => setViewDim('compareMotor')}
            >
              馬達比較
            </button>
          </div>
        </div>

        {viewDim !== 'compareMotor' && (
          <>
            <div className="em-ctrl-group">
              <div className="em-ctrl-label">轉軸運轉控制（輸入機械能）</div>
              <div className="em-btn-row">
                <button
                  type="button"
                  className={`em-btn ${running ? 'is-on' : 'is-primary'}`}
                  onClick={() => {
                    const next = !genRef.current.running;
                    genRef.current = { ...genRef.current, running: next };
                    setRunning(next);
                  }}
                >
                  {running ? '停止旋轉' : '啟動旋轉'}
                </button>
                <button
                  type="button"
                  className="em-btn"
                  onClick={() => {
                    const nextDir: 1 | -1 = genRef.current.rotationDir === 1 ? -1 : 1;
                    genRef.current = { ...genRef.current, rotationDir: nextDir };
                    setRotationDir(nextDir);
                  }}
                >
                  方向：{rotationDir === 1 ? '逆時針' : '順時針'}
                </button>
              </div>
              <div className="em-btn-row">
                <button
                  type="button"
                  className={`em-btn em-btn-stack ${slowMotion ? 'is-active' : ''}`}
                  onClick={() => {
                    const nextSlow = !genRef.current.slowMotion;
                    genRef.current = { ...genRef.current, slowMotion: nextSlow };
                    setSlowMotion(nextSlow);
                  }}
                >
                  <span>{slowMotion ? '恢復正常' : '慢速播放'}</span>
                  <span className="em-btn-sub">觀察電流反轉</span>
                </button>
                <button type="button" className="em-btn em-btn-stack" onClick={handleStep}>
                  <span>單步觀察</span>
                  <span className="em-btn-sub">+15°</span>
                </button>
              </div>
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">
                <span>轉速設定</span>
                <span className="em-ctrl-val">{speedLevel === 1 ? '慢' : speedLevel === 3 ? '快' : '中'}</span>
              </div>
              <div className="em-seg">
                {([1, 2, 3] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`em-seg-btn ${speedLevel === lvl ? 'is-active' : ''}`}
                    onClick={() => {
                      genRef.current = { ...genRef.current, speedLevel: lvl };
                      setSpeedLevel(lvl);
                    }}
                  >
                    {lvl === 1 ? '慢速' : lvl === 2 ? '中速' : '快速'}
                  </button>
                ))}
              </div>
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">
                <span>手動拖曳轉動線圈</span>
                <span className="em-ctrl-val">{displayTheta}°</span>
              </div>
              <input
                type="range"
                className="em-range"
                min={0}
                max={355}
                step={5}
                value={displayTheta}
                onChange={(e) => handleManualAngle(Number(e.target.value))}
              />
            </div>

            <div className="em-ctrl-group">
              <div className="em-ctrl-label">顯示項目</div>
              <div className="em-check-grid">
                <button
                  type="button"
                  className={`em-toggle-pill ${showField ? 'is-active' : ''}`}
                  onClick={() => setShowField((v) => !v)}
                >
                  磁場 B
                </button>
                <button
                  type="button"
                  className={`em-toggle-pill ${showCurrent ? 'is-active' : ''}`}
                  onClick={() => setShowCurrent((v) => !v)}
                >
                  感應電流 I
                </button>
                <button
                  type="button"
                  className={`em-toggle-pill ${showWaveform ? 'is-active' : ''}`}
                  onClick={() => setShowWaveform((v) => !v)}
                >
                  電流波形圖
                </button>
              </div>
            </div>
          </>
        )}
        </>
      }
    />
  );
};
