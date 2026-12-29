import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  DCMotorState,
  DEFAULT_DC_MOTOR_STATE,
  evaluateDCMotor,
  normalizeAngle360,
  stepDCMotor,
} from '../physics/dcMotor';
import { PHYSICS_COLORS } from '../physics/constants';
import { CameraPreset, ThreeViewport } from '../components/ThreeViewport';
import { PredictionOverlay } from '../components/PredictionOverlay';
import { StageQuickToggles } from '../components/StageQuickToggles';
import { UnitWorkspaceLayout } from '../components/UnitWorkspaceLayout';
import {
  createBattery3D,
  createVectorArrow3D,
  getArrowColorHex,
  makeTextSprite,
} from '../three/primitives';
import { createKeepOutAnchor } from '../three/labelManager';
import { clearGroup } from '../three/webgl';
import { UnitCommonProps } from '../types/app';

const CAM_PRESETS: Record<string, CameraPreset> = {
  iso: { position: [4.4, 3.1, 7.6], target: [0, -0.25, 0.2] },
  front: { position: [0, 0.1, 8.2], target: [0, -0.2, 0.2] },
  commutator: { position: [1.8, 1.1, 5.0], target: [0, -0.1, 1.4] },
};

export const Unit07DCMotor: React.FC<UnitCommonProps> = ({
  theme,
  paused,
  resetSignal,
  prediction,
  onRevealPrediction,
  onRequestReset,
}) => {
  const [running, setRunning] = useState(DEFAULT_DC_MOTOR_STATE.running);
  const [batteryPolarity, setBatteryPolarity] = useState<1 | -1>(DEFAULT_DC_MOTOR_STATE.batteryPolarity);
  const [speedScale, setSpeedScale] = useState(DEFAULT_DC_MOTOR_STATE.speedScale);
  const [showHousing, setShowHousing] = useState(false);
  const [showCurrent, setShowCurrent] = useState(true);
  const [showForces, setShowForces] = useState(true);
  const [advancedMode, setAdvancedMode] = useState(false);
  const [camKey, setCamKey] = useState<string>('iso');
  const [camTrigger, setCamTrigger] = useState(0);

  // Throttled live readout angle for UI display without React re-render resetting physics ref!
  const [displayTheta, setDisplayTheta] = useState(DEFAULT_DC_MOTOR_STATE.thetaDeg);

  // Single authoritative simulation ref — NEVER overwritten during React render!
  const motorRef = useRef<DCMotorState>({ ...DEFAULT_DC_MOTOR_STATE });

  useEffect(() => {
    if (resetSignal === 0) return;
    motorRef.current = { ...DEFAULT_DC_MOTOR_STATE };
    setRunning(DEFAULT_DC_MOTOR_STATE.running);
    setBatteryPolarity(DEFAULT_DC_MOTOR_STATE.batteryPolarity);
    setSpeedScale(DEFAULT_DC_MOTOR_STATE.speedScale);
    setDisplayTheta(DEFAULT_DC_MOTOR_STATE.thetaDeg);
    setShowHousing(false);
    setShowCurrent(true);
    setShowForces(true);
    setAdvancedMode(false);
    setCamKey('iso');
    setCamTrigger((t) => t + 1);
    syncRotorVisuals(DEFAULT_DC_MOTOR_STATE.thetaDeg, DEFAULT_DC_MOTOR_STATE.batteryPolarity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  const hideForce = prediction.enabled && !prediction.revealed && prediction.hideForce;

  const showCurrentRef = useRef(showCurrent);
  showCurrentRef.current = showCurrent;
  const showForcesRef = useRef(showForces && !hideForce);
  showForcesRef.current = showForces && !hideForce;

  const liveFrame = useMemo(
    () => evaluateDCMotor(displayTheta, batteryPolarity, true),
    [displayTheta, batteryPolarity]
  );

  // Scene object refs updated smoothly at 60 FPS without reallocating geometries
  const staticGroupRef = useRef<THREE.Group | null>(null);
  const rotorGroupRef = useRef<THREE.Group | null>(null);
  const arrowIARef = useRef<THREE.Group | null>(null);
  const arrowIBRef = useRef<THREE.Group | null>(null);
  const arrowFARef = useRef<THREE.Group | null>(null);
  const arrowFBRef = useRef<THREE.Group | null>(null);
  const gapGlowRef = useRef<THREE.Mesh | null>(null);
  const uiSyncAccRef = useRef<number>(0);

  const COIL_R = 1.05;
  const COIL_LEN = 2.2;

  const syncRotorVisuals = (thetaDeg: number, polarity: 1 | -1) => {
    const frame = evaluateDCMotor(thetaDeg, polarity, true);
    const rad = (frame.thetaDeg * Math.PI) / 180;

    if (rotorGroupRef.current) {
      // Matches armAPos = (-R cos(theta), +R sin(theta))
      rotorGroupRef.current.rotation.z = -rad;
    }

    const posA = new THREE.Vector3(frame.armAPos.x * COIL_R, frame.armAPos.y * COIL_R, 0);
    const posB = new THREE.Vector3(frame.armBPos.x * COIL_R, frame.armBPos.y * COIL_R, 0);
    // Detach gold I arrows radially outward from copper arms so they never embed into the wire!
    const posIOutA = new THREE.Vector3(frame.armAPos.x * (COIL_R + 0.24), frame.armAPos.y * (COIL_R + 0.24), 0);
    const posIOutB = new THREE.Vector3(frame.armBPos.x * (COIL_R + 0.24), frame.armBPos.y * (COIL_R + 0.24), 0);
    const active = !frame.inCommutatorGap;

    if (arrowIARef.current && arrowIBRef.current) {
      const visI = active && showCurrentRef.current;
      arrowIARef.current.visible = visI;
      arrowIBRef.current.visible = visI;
      if (visI) {
        arrowIARef.current.position.copy(posIOutA);
        arrowIARef.current.rotation.x = frame.armACurrent.z > 0 ? Math.PI / 2 : -Math.PI / 2;
        arrowIBRef.current.position.copy(posIOutB);
        arrowIBRef.current.rotation.x = frame.armBCurrent.z > 0 ? Math.PI / 2 : -Math.PI / 2;
      }
    }

    if (arrowFARef.current && arrowFBRef.current) {
      const visF = active && showForcesRef.current;
      arrowFARef.current.visible = visF;
      arrowFBRef.current.visible = visF;
      if (visF) {
        arrowFARef.current.position.copy(posA);
        arrowFARef.current.rotation.z = frame.armAForce.y > 0 ? 0 : Math.PI;
        arrowFBRef.current.position.copy(posB);
        arrowFBRef.current.rotation.z = frame.armBForce.y > 0 ? 0 : Math.PI;
      }
    }

    if (gapGlowRef.current) {
      gapGlowRef.current.visible = frame.inCommutatorGap;
    }
  };

  const buildUnitArrowMesh = (colorHex: number, len = 1.05): THREE.Group => {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, len * 0.72, 12), mat);
    shaft.position.y = len * 0.36;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.125, len * 0.32, 14), mat);
    cone.position.y = len * 0.72 + len * 0.16;
    g.add(shaft, cone);
    return g;
  };

  const rebuildStaticAndRotor = (root: THREE.Group) => {
    clearGroup(root);

    // 1. Permanent Magnets: N on Left (-X), S on Right (+X) => B points +X
    const nMag = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 2.2, 2.3),
      new THREE.MeshStandardMaterial({ color: PHYSICS_COLORS.poleNHex, roughness: 0.35 })
    );
    nMag.position.set(-2.05, 0, 0);
    const sMag = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 2.2, 2.3),
      new THREE.MeshStandardMaterial({ color: PHYSICS_COLORS.poleSHex, roughness: 0.35 })
    );
    sMag.position.set(2.05, 0, 0);
    root.add(nMag, sMag);

    const nTag = makeTextSprite('N', {
      color: '#FFFFFF',
      bgColor: '#DC2626',
      borderColor: '#7F1D1D',
      scale: 0.56,
    });
    nTag.position.set(-2.05, 1.5, 0);
    const sTag = makeTextSprite('S', {
      color: '#FFFFFF',
      bgColor: '#2563EB',
      borderColor: '#1E3A8A',
      scale: 0.56,
    });
    sTag.position.set(2.05, 1.5, 0);
    root.add(nTag, sTag);

    // Uniform B reference arrow centered between N and S with centered badge (zero overlap with S!)
    root.add(
      createVectorArrow3D(
        new THREE.Vector3(-1.1, 1.48, -0.45),
        new THREE.Vector3(1, 0, 0),
        2.2,
        getArrowColorHex('B', theme),
        { shaftRadius: 0.032 }
      )
    );
    const bTag = makeTextSprite('B 磁場 (N→S)', {
      color: '#38BDF8',
      bgColor: 'rgba(15, 23, 42, 0.94)',
      borderColor: '#0284C7',
      scale: 0.42,
    });
    bTag.position.set(0, 1.92, -0.45);
    root.add(bTag);

    // Optional translucent motor outer housing
    if (showHousing) {
      const housing = new THREE.Mesh(
        new THREE.CylinderGeometry(2.55, 2.55, 3.6, 32, 1, true),
        new THREE.MeshStandardMaterial({
          color: theme === 'light' ? 0x64748b : 0x94a3b8,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          roughness: 0.4,
        })
      );
      housing.rotation.x = Math.PI / 2;
      housing.position.z = 0.25;
      root.add(housing);
    }

    // 2. Rotating Rotor Assembly (Coil + Split-Ring Commutator + Shaft)
    const rotor = new THREE.Group();
    const wireMatA = new THREE.MeshStandardMaterial({
      color: 0xf97316, // Arm A distinct orange-red copper band so students track half-turn!
      metalness: 0.55,
      roughness: 0.28,
    });
    const wireMatB = new THREE.MeshStandardMaterial({
      color: 0x06b6d4, // Arm B distinct teal-copper band
      metalness: 0.55,
      roughness: 0.28,
    });
    const wireMatBack = new THREE.MeshStandardMaterial({
      color: PHYSICS_COLORS.copperHex,
      metalness: 0.6,
      roughness: 0.3,
    });

    // Arm A at x = -COIL_R, Arm B at x = +COIL_R
    const armA = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, COIL_LEN, 14), wireMatA);
    armA.rotation.x = Math.PI / 2;
    armA.position.set(-COIL_R, 0, 0);

    const armB = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, COIL_LEN, 14), wireMatB);
    armB.rotation.x = Math.PI / 2;
    armB.position.set(COIL_R, 0, 0);

    // Back crossbar at z = -COIL_LEN/2
    const backBar = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, COIL_R * 2, 12), wireMatBack);
    backBar.rotation.z = Math.PI / 2;
    backBar.position.set(0, 0, -COIL_LEN / 2);

    // Front short leads connecting arms inward to split-ring commutator halves at z = +1.45
    const commZ = 1.45;
    const commR = 0.38;
    const leadA = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-COIL_R, 0, COIL_LEN / 2),
          new THREE.Vector3(-commR, 0, COIL_LEN / 2 + 0.15),
          new THREE.Vector3(-commR, 0, commZ),
        ]),
        16,
        0.052,
        8,
        false
      ),
      wireMatA
    );
    const leadB = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(COIL_R, 0, COIL_LEN / 2),
          new THREE.Vector3(commR, 0, COIL_LEN / 2 + 0.15),
          new THREE.Vector3(commR, 0, commZ),
        ]),
        16,
        0.052,
        8,
        false
      ),
      wireMatB
    );

    // Split-ring commutator: two separate half-cylinders with clear insulating gaps at Top (+Y) & Bottom (-Y)!
    const gapRad = 0.24;
    const arcLen = Math.PI - gapRad;
    // CylinderGeometry theta starts at +Z and goes toward +X; rotateX(PI/2) maps local Y -> +Z
    const halfGeoA = new THREE.CylinderGeometry(
      commR,
      commR,
      0.34,
      20,
      1,
      true,
      Math.PI + gapRad / 2,
      arcLen
    );
    halfGeoA.rotateX(Math.PI / 2);
    const halfA = new THREE.Mesh(
      halfGeoA,
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        metalness: 0.75,
        roughness: 0.22,
        side: THREE.DoubleSide,
      })
    );
    halfA.position.z = commZ;

    const halfGeoB = new THREE.CylinderGeometry(
      commR,
      commR,
      0.34,
      20,
      1,
      true,
      gapRad / 2,
      arcLen
    );
    halfGeoB.rotateX(Math.PI / 2);
    const halfB = new THREE.Mesh(
      halfGeoB,
      new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        metalness: 0.75,
        roughness: 0.22,
        side: THREE.DoubleSide,
      })
    );
    halfB.position.z = commZ;

    // Central insulating axle shaft
    const axle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 3.6, 14),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 })
    );
    axle.rotation.x = Math.PI / 2;
    axle.position.z = 0.2;

    rotor.add(armA, armB, backBar, leadA, leadB, halfA, halfB, axle);
    root.add(rotor);
    rotorGroupRef.current = rotor;

    // 3. Stationary Carbon Brushes touching the split-ring at (-commR, 0, commZ) and (+commR, 0, commZ)
    const brushMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
    const leftBrush = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.26), brushMat);
    leftBrush.position.set(-(commR + 0.18), 0, commZ);
    const rightBrush = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.26), brushMat);
    rightBrush.position.set(commR + 0.18, 0, commZ);
    root.add(leftBrush, rightBrush);

    // Keep-out obstacles protecting split-ring commutator & brushes from smart labels
    const commKeep = createKeepOutAnchor(44, 2.2);
    commKeep.position.set(0, 0, commZ);
    root.add(commKeep);

    const commLbl = makeTextSprite('半圓形集電環與電刷', {
      color: '#CBD5E1',
      category: 'aux',
      shortText: '換向器與電刷',
      minOffsetPx: 44,
      preferAngleRad: Math.PI / 4,
    });
    commLbl.position.set(0, 0.38, commZ);
    root.add(commLbl);

    // Commutator gap indicator ring (lights up briefly when crossing 90° / 270°)
    const gapRing = new THREE.Mesh(
      new THREE.TorusGeometry(commR + 0.12, 0.03, 10, 28),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xfbbf24,
        emissiveIntensity: 0.7,
      })
    );
    gapRing.position.z = commZ;
    gapRing.visible = false;
    root.add(gapRing);
    gapGlowRef.current = gapRing;

    // 4. External wires & Battery below commutator
    const batY = -1.75;
    const bat = createBattery3D(batteryPolarity, 0.55);
    bat.position.set(0, batY, commZ);
    root.add(bat);

    // Battery terminal reach (halfLen 0.55): '+' nub spans 0.3975..0.5375 from
    // centre, '-' body face at 0.39875. Wire tips embed into the nub / body so
    // they visibly plug in ('+' is left for polarity +1, right for -1; both
    // wires previously stopped at ±0.55, floating short of both ends).
    const leftBatX = batteryPolarity === 1 ? -0.5 : -0.38;
    const rightBatX = batteryPolarity === 1 ? 0.38 : 0.5;

    const extWireMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.45, roughness: 0.4 });
    const leftExt = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(leftBatX, batY, commZ),
          new THREE.Vector3(-(commR + 0.55), batY, commZ),
          new THREE.Vector3(-(commR + 0.55), 0, commZ),
          new THREE.Vector3(-(commR + 0.3), 0, commZ),
        ]),
        24,
        0.035,
        8,
        false
      ),
      extWireMat
    );
    const rightExt = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(rightBatX, batY, commZ),
          new THREE.Vector3(commR + 0.55, batY, commZ),
          new THREE.Vector3(commR + 0.55, 0, commZ),
          new THREE.Vector3(commR + 0.3, 0, commZ),
        ]),
        24,
        0.035,
        8,
        false
      ),
      extWireMat
    );
    root.add(leftExt, rightExt);

    // 5. Dynamic I & F Arrows for Arm A and Arm B (theme-aware unified colors!)
    const ia = buildUnitArrowMesh(getArrowColorHex('I', theme), 0.96);
    const ib = buildUnitArrowMesh(getArrowColorHex('I', theme), 0.96);
    const fa = buildUnitArrowMesh(getArrowColorHex('F', theme), 1.15);
    const fb = buildUnitArrowMesh(getArrowColorHex('F', theme), 1.15);
    root.add(ia, ib, fa, fb);
    arrowIARef.current = ia;
    arrowIBRef.current = ib;
    arrowFARef.current = fa;
    arrowFBRef.current = fb;

    syncRotorVisuals(motorRef.current.thetaDeg, motorRef.current.batteryPolarity);
  };

  useEffect(() => {
    if (staticGroupRef.current) {
      rebuildStaticAndRotor(staticGroupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batteryPolarity, showHousing, theme]);

  useEffect(() => {
    syncRotorVisuals(motorRef.current.thetaDeg, motorRef.current.batteryPolarity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCurrent, showForces, hideForce]);

  const handleManualAngle = (deg: number) => {
    const clamped = normalizeAngle360(deg);
    motorRef.current = {
      ...motorRef.current,
      running: false,
      thetaDeg: clamped,
    };
    setRunning(false);
    setDisplayTheta(clamped);
    syncRotorVisuals(clamped, motorRef.current.batteryPolarity);
  };

  const handleStep = () => {
    const stepDeg = motorRef.current.batteryPolarity === 1 ? -15 : 15;
    handleManualAngle(motorRef.current.thetaDeg + stepDeg);
  };

  // 2D Front Cross-Section fallback for non-WebGL devices
  const render2DFallback = () => {
    const cx = 200;
    const cy = 170;
    const r = 74;
    const ax = cx + liveFrame.armAPos.x * r;
    const ay = cy - liveFrame.armAPos.y * r;
    const bx = cx + liveFrame.armBPos.x * r;
    const by = cy - liveFrame.armBPos.y * r;
    return (
      <div className="em-2d-viewport">
        <svg viewBox="0 0 400 340">
          <rect x={24} y={90} width={44} height={160} rx={6} fill={PHYSICS_COLORS.poleN} />
          <text x={46} y={178} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={20}>N</text>
          <rect x={332} y={90} width={44} height={160} rx={6} fill={PHYSICS_COLORS.poleS} />
          <text x={354} y={178} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={20}>S</text>
          <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#94a3b8" strokeWidth={5} />
          <circle cx={ax} cy={ay} r={14} fill="#f97316" />
          <circle cx={bx} cy={by} r={14} fill="#06b6d4" />
          {!liveFrame.inCommutatorGap && !hideForce && (
            <>
              <line x1={ax} y1={ay} x2={ax} y2={ay - liveFrame.armAForce.y * 55} stroke={PHYSICS_COLORS.force} strokeWidth={4} />
              <line x1={bx} y1={by} x2={bx} y2={by - liveFrame.armBForce.y * 55} stroke={PHYSICS_COLORS.force} strokeWidth={4} />
            </>
          )}
        </svg>
      </div>
    );
  };

  return (
    <UnitWorkspaceLayout
      controlsAriaLabel="電動機操作區"
      stage={
        <>
        <div className="em-stage-top-left">
          <span className="em-legend-chip em-chip-i">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.current }} />I 線圈電流
          </span>
          <span className="em-legend-chip em-chip-b">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.field }} />B 磁場（N→S）
          </span>
          <span className="em-legend-chip em-chip-f">
            <span className="em-dot" style={{ background: PHYSICS_COLORS.force }} />F 兩側受力
          </span>
        </div>

        <div className="em-stage-top-right">
          {(
            [
              ['iso', '立體'],
              ['front', '正面'],
              ['commutator', '特寫換向器'],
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
            staticGroupRef.current = grp;
            rebuildStaticAndRotor(grp);
            return {
              onFrame: (dt) => {
                if (motorRef.current.running) {
                  motorRef.current = stepDCMotor(motorRef.current, dt);
                  syncRotorVisuals(motorRef.current.thetaDeg, motorRef.current.batteryPolarity);
                  uiSyncAccRef.current += dt;
                  if (uiSyncAccRef.current >= 0.08) {
                    uiSyncAccRef.current = 0;
                    setDisplayTheta(Math.round(motorRef.current.thetaDeg));
                  }
                }
              },
              onCleanup: () => {
                staticGroupRef.current = null;
                rotorGroupRef.current = null;
                arrowIARef.current = null;
                arrowIBRef.current = null;
                arrowFARef.current = null;
                arrowFBRef.current = null;
                gapGlowRef.current = null;
              },
            };
          }}
        />

        <div className="em-stage-bottom-left">
          <span className="em-status-pill">
            {hideForce
              ? '受力與轉向已隱藏（請先預測）'
              : `${liveFrame.rotationDirZh} ｜ ${liveFrame.phaseLabelZh}`}
          </span>
        </div>

        <StageQuickToggles
          powerActive={running}
          powerLabel="馬達啟動開關"
          onTogglePower={() => {
            const nextRunning = !motorRef.current.running;
            motorRef.current = { ...motorRef.current, running: nextRunning };
            setRunning(nextRunning);
          }}
        />

        <PredictionOverlay
          prediction={prediction}
          label="線圈受力與轉向"
          onReveal={onRevealPrediction}
        />
        </>
      }
      controls={
        <>
        <div className="em-ctrl-group">
          <div className="em-ctrl-label">馬達運轉控制</div>
          <div className="em-btn-row">
            <button
              type="button"
              className={`em-btn ${running ? 'is-on' : 'is-primary'}`}
              onClick={() => {
                const nextRunning = !motorRef.current.running;
                motorRef.current = { ...motorRef.current, running: nextRunning };
                setRunning(nextRunning);
              }}
            >
              {running ? '停止' : '啟動'}
            </button>
            <button
              type="button"
              className="em-btn"
              onClick={() => {
                const nextPol: 1 | -1 = motorRef.current.batteryPolarity === 1 ? -1 : 1;
                motorRef.current = { ...motorRef.current, batteryPolarity: nextPol };
                setBatteryPolarity(nextPol);
              }}
            >
              反轉電池正負極
            </button>
          </div>
          <div className="em-btn-row">
            <button
              type="button"
              className={`em-btn em-btn-stack ${speedScale < 0.5 ? 'is-active' : ''}`}
              onClick={() => {
                const nextScale = motorRef.current.speedScale < 0.5 ? 1.0 : 0.3;
                motorRef.current = { ...motorRef.current, speedScale: nextScale };
                setSpeedScale(nextScale);
              }}
            >
              <span>{speedScale < 0.5 ? '恢復正常' : '慢速播放'}</span>
              <span className="em-btn-sub">{speedScale < 0.5 ? '正常速度' : '觀察換向'}</span>
            </button>
            <button type="button" className="em-btn em-btn-stack" onClick={handleStep}>
              <span>單步觀察</span>
              <span className="em-btn-sub">+15°</span>
            </button>
          </div>
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">
            <span>手動旋轉線圈角度</span>
            <span className="em-ctrl-val">{Math.round(displayTheta)}°</span>
          </div>
          <input
            type="range"
            className="em-range"
            min={0}
            max={355}
            step={5}
            value={Math.round(displayTheta)}
            onChange={(e) => handleManualAngle(Number(e.target.value))}
          />
          <div className="em-btn-row">
            <button type="button" className="em-btn em-btn-stack" onClick={() => handleManualAngle(0)}>
              <span>0°</span>
              <span className="em-btn-sub">水平</span>
            </button>
            <button type="button" className="em-btn em-btn-stack" onClick={() => handleManualAngle(90)}>
              <span>90°</span>
              <span className="em-btn-sub">縫隙斷路</span>
            </button>
            <button type="button" className="em-btn em-btn-stack" onClick={() => handleManualAngle(180)}>
              <span>180°</span>
              <span className="em-btn-sub">換向後</span>
            </button>
          </div>
        </div>

        <div className="em-ctrl-group">
          <div className="em-ctrl-label">顯示項目</div>
          <div className="em-check-grid">
            <button
              type="button"
              className={`em-toggle-pill ${showCurrent ? 'is-active' : ''}`}
              onClick={() => setShowCurrent((v) => !v)}
            >
              電流路徑 I
            </button>
            <button
              type="button"
              className={`em-toggle-pill ${showForces ? 'is-active' : ''}`}
              onClick={() => setShowForces((v) => !v)}
            >
              兩側受力 F
            </button>
            <button
              type="button"
              className={`em-toggle-pill ${showHousing ? 'is-active' : ''}`}
              onClick={() => setShowHousing((v) => !v)}
            >
              馬達外殼
            </button>
            <button
              type="button"
              className={`em-toggle-pill ${advancedMode ? 'is-active' : ''}`}
              onClick={() => setAdvancedMode((v) => !v)}
            >
              進階觀察（選用）
            </button>
          </div>
        </div>

        {advancedMode && (
          <div className="em-ctrl-group">
            <div className="em-readout-row">
              <span>橘紅邊接觸電刷</span>
              <strong>
                {liveFrame.armABrushContact === 'gap'
                  ? '絕緣縫隙（短暫斷路）'
                  : liveFrame.armABrushContact === 'left'
                    ? '左側電刷'
                    : '右側電刷'}
              </strong>
            </div>
            <div className="em-readout-row">
              <span>兩側瞬時推動趨勢</span>
              <strong>
                {liveFrame.inCommutatorGap
                  ? '無磁力（靠慣性越過）'
                  : `${Math.round(Math.abs(liveFrame.torqueCW) * 50)}% 最大推動力`}
              </strong>
            </div>
          </div>
        )}
        </>
      }
    />
  );
};
