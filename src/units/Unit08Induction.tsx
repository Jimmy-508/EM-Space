import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  computeInductionFromStep,
  computeInductionFromVelocity,
  DEFAULT_INDUCTION_LAB_STATE,
  evaluateComparePeak,
  INDUCTION_COMPARISONS,
  InductionCompareId,
  InductionLabState,
} from '../physics/induction';
import { DEFAULT_BAR_MAGNET, generateBarMagnetFieldLines } from '../physics/barMagnet';
import { PHYSICS_COLORS } from '../physics/constants';
import { CameraPreset, ThreeViewport } from '../components/ThreeViewport';
import { PredictionOverlay } from '../components/PredictionOverlay';
import { StageQuickToggles } from '../components/StageQuickToggles';
import { InductionGeneratorPanel } from '../components/InductionGeneratorPanel';
import { UnitWorkspaceLayout } from '../components/UnitWorkspaceLayout';
import {
  buildContinuousCoil2DPaths,
  CoilBackLayer,
  CoilFrontLayer,
} from '../components/ContinuousCoil2DSVG';
import {
  createBarMagnet3D,
  createClosedFieldLoop3D,
  createDetachedTangentArrow3D,
  getArrowColorHex,
  makeTextSprite,
} from '../three/primitives';
import { createKeepOutAnchor } from '../three/labelManager';
import { clearGroup } from '../three/webgl';
import { UnitCommonProps } from '../types/app';

type ExplorationMode = 'lab' | 'compare' | 'generator';

const LAB_CAM_PRESETS: Record<string, CameraPreset> = {
  iso: { position: [0.4, 3.0, 9.2], target: [-0.2, -0.35, 0] },
  front: { position: [-0.2, -0.1, 9.6], target: [-0.2, -0.35, 0] },
  top: { position: [-0.2, 9.4, 0.01], target: [-0.2, -0.35, 0] },
};

export const Unit08Induction: React.FC<UnitCommonProps> = ({
  theme,
  paused,
  resetSignal,
  prediction,
  onRevealPrediction,
  onRequestReset,
}) => {
  const [exploreMode, setExploreMode] = useState<ExplorationMode>('lab');
  const [viewDim, setViewDim] = useState<'3d' | '2d'>('3d');
  const [lab, setLab] = useState<InductionLabState>(DEFAULT_INDUCTION_LAB_STATE);
  const [showFieldLines, setShowFieldLines] = useState(false);
  const [showInducedArrows, setShowInducedArrows] = useState(true);
  const [camKey, setCamKey] = useState('iso');
  const [camTrigger, setCamTrigger] = useState(0);

  // Auto-motion helper (null = free manual drag; 'in' / 'out' / 'osc' = constant-speed motion)
  const [autoMotion, setAutoMotion] = useState<'none' | 'in' | 'out' | 'osc'>('none');

  // Live UI readouts updated smoothly from physics engine (shared by 2D & 3D)
  const [liveCurrent, setLiveCurrent] = useState(0);
  const [liveFrontDir, setLiveFrontDir] = useState<'up' | 'down' | 'none'>('none');
  const [liveGalvoDeg, setLiveGalvoDeg] = useState(0);
  const [liveStatusZh, setLiveStatusZh] = useState('磁場無變化：拖曳磁鐵進出線圈觀察檢流計偏轉');

  // Controlled-variable comparison state (Mode B)
  const [compareId, setCompareId] = useState<InductionCompareId>('speed');
  const [compareAnim, setCompareAnim] = useState<'idle' | 'push' | 'pull'>('idle');
  const [compareLeftX, setCompareLeftX] = useState(-2.6);
  const [compareRightX, setCompareRightX] = useState(-2.6);
  const [compareLeftI, setCompareLeftI] = useState(0);
  const [compareRightI, setCompareRightI] = useState(0);

  const hideResult = prediction.enabled && !prediction.revealed && (prediction.hideField || prediction.hideForce);

  // Authoritative simulation refs (never reset by React renders!)
  const labRef = useRef<InductionLabState>({ ...DEFAULT_INDUCTION_LAB_STATE });
  const prevPosRef = useRef<{ magnetX: number; coilX: number }>({
    magnetX: DEFAULT_INDUCTION_LAB_STATE.magnetX,
    coilX: DEFAULT_INDUCTION_LAB_STATE.coilX,
  });
  const autoMotionRef = useRef<'none' | 'in' | 'out' | 'osc'>('none');
  autoMotionRef.current = autoMotion;
  const oscDirRef = useRef<1 | -1>(1);
  const showArrowsRef = useRef(showInducedArrows && !hideResult);
  showArrowsRef.current = showInducedArrows && !hideResult;
  const hideResultRef = useRef(hideResult);
  hideResultRef.current = hideResult;

  // Sync non-positional user controls into labRef without overwriting dragged positions
  useEffect(() => {
    labRef.current = {
      ...labRef.current,
      moveTarget: lab.moveTarget,
      magnetPolarity: lab.magnetPolarity,
      magnetStrength: lab.magnetStrength,
      turns: lab.turns,
      switchClosed: lab.switchClosed,
      autoSpeed: lab.autoSpeed,
    };
  }, [lab.moveTarget, lab.magnetPolarity, lab.magnetStrength, lab.turns, lab.switchClosed, lab.autoSpeed]);

  useEffect(() => {
    if (resetSignal === 0) return;
    labRef.current = { ...DEFAULT_INDUCTION_LAB_STATE };
    prevPosRef.current = {
      magnetX: DEFAULT_INDUCTION_LAB_STATE.magnetX,
      coilX: DEFAULT_INDUCTION_LAB_STATE.coilX,
    };
    setLab(DEFAULT_INDUCTION_LAB_STATE);
    setAutoMotion('none');
    setShowFieldLines(false);
    setShowInducedArrows(true);
    setLiveCurrent(0);
    setLiveFrontDir('none');
    setLiveGalvoDeg(0);
    setLiveStatusZh('磁場無變化：拖曳磁鐵進出線圈觀察檢流計偏轉');
    setCamKey('iso');
    setCamTrigger((t) => t + 1);
  }, [resetSignal]);

  // 3D Scene Refs
  const sceneGroupRef = useRef<THREE.Group | null>(null);
  const magnetAssemblyRef = useRef<THREE.Group | null>(null);
  const coilAssemblyRef = useRef<THREE.Group | null>(null);
  const galvoNeedleRef = useRef<THREE.Group | null>(null);
  const inducedArrowGroupRef = useRef<THREE.Group | null>(null);
  const smoothedGalvoRadRef = useRef(0);
  const uiAccRef = useRef(0);

  const rebuildLabScene = (root: THREE.Group) => {
    clearGroup(root);

    // Subtle bench rail showing horizontal slide axis
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(10.4, 0.08, 1.4),
      new THREE.MeshStandardMaterial({
        color: theme === 'light' ? 0xe2e8f0 : 0x0f172a,
        roughness: 0.7,
      })
    );
    rail.position.set(-0.2, -1.05, 0);
    root.add(rail);

    // 1. Draggable Bar Magnet Assembly (with attached closed magnetic field lines!)
    const magGrp = new THREE.Group();
    magGrp.position.set(labRef.current.magnetX, 0, 0);
    const scaleS = 0.88 + (lab.magnetStrength - 1) * 0.1;
    const bar = createBarMagnet3D(1.15, 0.32 * scaleS, lab.magnetPolarity, true);
    magGrp.add(bar);

    // Invisible slightly larger drag hitbox for effortless mouse & touch picking
    const magHit = new THREE.Mesh(
      new THREE.BoxGeometry(2.7, 1.15, 1.15),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    magHit.name = 'drag-magnet';
    magGrp.add(magHit);

    if (showFieldLines) {
      const cfg = {
        ...DEFAULT_BAR_MAGNET,
        halfLength: 1.15,
        halfWidth: 0.32 * scaleS,
        polarity: lab.magnetPolarity,
      };
      const rings = lab.magnetStrength === 3 ? [0.46, 0.85, 1.32] : lab.magnetStrength === 1 ? [0.65] : [0.52, 1.0];
      const bHex = getArrowColorHex('B', theme);
      const loops = generateBarMagnetFieldLines(cfg, rings, 4);
      for (const lp of loops) {
        magGrp.add(
          createClosedFieldLoop3D(lp.points, lp.exteriorArrowIdx, lp.interiorArrowIdx, {
            colorHex: bHex,
            opacity: 0.56,
            tubeRadius: 0.014,
            showInteriorArrow: false,
          })
        );
      }
    }
    root.add(magGrp);
    magnetAssemblyRef.current = magGrp;

    // 2. Solenoid Coil Assembly + Switch + Galvanometer (moves together if moveTarget === 'coil'!)
    const coilGrp = new THREE.Group();
    coilGrp.position.set(labRef.current.coilX, 0, 0);
    const coilLen = 2.3;
    const coilR = 0.68;

    // Translucent hollow acrylic bobbin so magnet clearly passes INSIDE the coil!
    const bobbin = new THREE.Mesh(
      new THREE.CylinderGeometry(coilR - 0.05, coilR - 0.05, coilLen + 0.1, 24, 1, true),
      new THREE.MeshStandardMaterial({
        color: theme === 'light' ? 0x94a3b8 : 0x334155,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
      })
    );
    bobbin.rotation.z = Math.PI / 2;
    coilGrp.add(bobbin);

    // Copper coil helix (visual turns reflect lab.turns 10..60 on same length)
    const visTurns = Math.max(5, Math.min(18, Math.round(lab.turns / 3.2)));
    const helixPts: THREE.Vector3[] = [];
    const totalPts = visTurns * 18;
    for (let i = 0; i <= totalPts; i++) {
      const u = i / totalPts;
      const phi = -Math.PI / 2 + u * visTurns * Math.PI * 2;
      helixPts.push(
        new THREE.Vector3(
          -coilLen / 2 + u * coilLen,
          coilR * Math.sin(phi),
          coilR * Math.cos(phi)
        )
      );
    }
    const coilMesh = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helixPts), totalPts * 2, 0.04, 8, false),
      new THREE.MeshStandardMaterial({
        color: PHYSICS_COLORS.copperHex,
        metalness: 0.62,
        roughness: 0.28,
      })
    );
    coilGrp.add(coilMesh);

    const coilHit = new THREE.Mesh(
      new THREE.BoxGeometry(coilLen + 0.4, coilR * 2.4, coilR * 2.4),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    coilHit.name = 'drag-coil';
    coilGrp.add(coilHit);

    // Dynamic Detached Complete Induced Current Arrows outside the front of the coil & on left/right leads (zero beads!)
    const indArrows = new THREE.Group();
    const iHex = getArrowColorHex('I', theme);
    for (let k = -1; k <= 1; k++) {
      const arrowHolder = new THREE.Group();
      arrowHolder.position.set(k * 0.65, 0, coilR + 0.22);
      arrowHolder.userData.invertWithFront = false;
      const detArrow = createDetachedTangentArrow3D(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 0, 0),
        { offsetDist: 0, length: 0.48, shaftRadius: 0.028, colorHex: iHex, registerKeepOut: false }
      );
      arrowHolder.add(detArrow);
      indArrows.add(arrowHolder);
    }
    // Left vertical lead arrow (flows UP into coil when frontCurrentDir === 'up'; positioned cleanly below bench rail)
    const leftLeadArrow = new THREE.Group();
    leftLeadArrow.position.set(-coilLen / 2 - 0.24, -1.62, 0);
    leftLeadArrow.userData.invertWithFront = false;
    leftLeadArrow.add(
      createDetachedTangentArrow3D(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 0, 0),
        { offsetDist: 0, length: 0.42, shaftRadius: 0.025, colorHex: iHex, registerKeepOut: false }
      )
    );
    // Right vertical lead arrow (flows DOWN into galvanometer when frontCurrentDir === 'up')
    const rightLeadArrow = new THREE.Group();
    rightLeadArrow.position.set(coilLen / 2 + 0.24, -1.62, 0);
    rightLeadArrow.userData.invertWithFront = true;
    rightLeadArrow.add(
      createDetachedTangentArrow3D(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 0, 0),
        { offsetDist: 0, length: 0.42, shaftRadius: 0.025, colorHex: iHex, registerKeepOut: false }
      )
    );
    indArrows.add(leftLeadArrow, rightLeadArrow);
    indArrows.visible = false;
    coilGrp.add(indArrows);
    inducedArrowGroupRef.current = indArrows;

    coilGrp.add(createKeepOutAnchor(38, 1.5));

    // Leads down to Switch & 3D Galvanometer below coil
    const meterY = -2.0;
    const wireMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.45, roughness: 0.4 });
    const leftLead = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-coilLen / 2, -coilR, 0),
          new THREE.Vector3(-coilLen / 2, meterY, 0),
          new THREE.Vector3(-0.68, meterY, 0),
        ]),
        20,
        0.032,
        8,
        false
      ),
      wireMat
    );
    const rightLead = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(coilLen / 2, -coilR, 0),
          new THREE.Vector3(coilLen / 2, meterY, 0),
          new THREE.Vector3(0.68, meterY, 0),
        ]),
        20,
        0.032,
        8,
        false
      ),
      wireMat
    );
    coilGrp.add(leftLead, rightLead);

    // Visual Knife Switch on right lead
    const swBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.06, 0.08),
      new THREE.MeshStandardMaterial({ color: lab.switchClosed ? 0x22c55e : 0xf59e0b })
    );
    swBlade.position.set(coilLen / 2, -1.35, 0.08);
    swBlade.rotation.z = lab.switchClosed ? Math.PI / 2 : Math.PI / 2 - 0.65;
    coilGrp.add(swBlade);

    // 3D Galvanometer Dial
    const meter = new THREE.Group();
    meter.position.set(0, meterY, 0.1);
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.36, 0.96, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.2 })
    );
    const dial = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 0.78),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 })
    );
    dial.position.z = 0.175;
    meter.add(box, dial);

    // Scale tick marks (-, 0, +)
    const tickMat = new THREE.MeshBasicMaterial({ color: 0x334155 });
    for (const deg of [-45, -22, 0, 22, 45]) {
      const rTick = (deg * Math.PI) / 180;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.025, deg === 0 ? 0.11 : 0.07, 0.01), tickMat);
      tick.position.set(Math.sin(rTick) * 0.48, -0.24 + Math.cos(rTick) * 0.48, 0.18);
      tick.rotation.z = -rTick;
      meter.add(tick);
    }

    const needleGrp = new THREE.Group();
    needleGrp.position.set(0, -0.24, 0.19);
    const nBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.038, 0.48, 0.02),
      new THREE.MeshStandardMaterial({ color: PHYSICS_COLORS.poleNHex })
    );
    nBar.position.y = 0.24;
    const nPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.03, 12),
      new THREE.MeshStandardMaterial({ color: 0x0f172a })
    );
    nPin.rotation.x = Math.PI / 2;
    needleGrp.add(nBar, nPin);
    meter.add(needleGrp);
    galvoNeedleRef.current = needleGrp;

    const gLbl = makeTextSprite('檢流計 G', { color: '#FBBF24', borderColor: '#F59E0B', scale: 0.36 });
    gLbl.position.set(0, -0.72, 0.15);
    meter.add(gLbl);
    coilGrp.add(meter);

    root.add(coilGrp);
    coilAssemblyRef.current = coilGrp;
  };

  useEffect(() => {
    if (sceneGroupRef.current && exploreMode === 'lab' && viewDim === '3d') {
      rebuildLabScene(sceneGroupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lab.magnetPolarity, lab.magnetStrength, lab.turns, lab.switchClosed, showFieldLines, theme, exploreMode, viewDim]);

  // Physics simulation tick shared by 3D onFrame and 2D animation loop
  const stepLabPhysics = (dt: number) => {
    const mode = autoMotionRef.current;
    const spd = labRef.current.autoSpeed * 1.15;

    if (mode !== 'none') {
      const movingMag = labRef.current.moveTarget === 'magnet';
      let pos = movingMag ? labRef.current.magnetX : labRef.current.coilX;
      if (mode === 'in') {
        const target = movingMag ? labRef.current.coilX : labRef.current.magnetX;
        const diff = target - pos;
        if (Math.abs(diff) < 0.04) {
          pos = target;
          autoMotionRef.current = 'none';
          setAutoMotion('none');
        } else {
          pos += Math.sign(diff) * Math.min(Math.abs(diff), spd * dt);
        }
      } else if (mode === 'out') {
        const target = movingMag ? -3.4 : 2.6;
        const diff = target - pos;
        if (Math.abs(diff) < 0.04) {
          pos = target;
          autoMotionRef.current = 'none';
          setAutoMotion('none');
        } else {
          pos += Math.sign(diff) * Math.min(Math.abs(diff), spd * dt);
        }
      } else if (mode === 'osc') {
        const minX = movingMag ? -3.4 : -2.2;
        const maxX = movingMag ? 0.2 : 2.2;
        pos += oscDirRef.current * spd * dt;
        if (pos >= maxX) {
          pos = maxX;
          oscDirRef.current = -1;
        } else if (pos <= minX) {
          pos = minX;
          oscDirRef.current = 1;
        }
      }
      if (movingMag) labRef.current.magnetX = pos;
      else labRef.current.coilX = pos;
    }

    const reading = computeInductionFromStep(prevPosRef.current, labRef.current, dt);
    prevPosRef.current = {
      magnetX: labRef.current.magnetX,
      coilX: labRef.current.coilX,
    };

    // Update 3D positions
    if (magnetAssemblyRef.current) {
      magnetAssemblyRef.current.position.x = labRef.current.magnetX;
    }
    if (coilAssemblyRef.current) {
      coilAssemblyRef.current.position.x = labRef.current.coilX;
    }

    // Smooth physical galvanometer needle damping (returns cleanly to 0 when magnet stops or circuit opens!)
    const targetRad =
      hideResultRef.current || !labRef.current.switchClosed
        ? 0
        : -(reading.galvoAngleDeg * Math.PI) / 180;
    if (!labRef.current.switchClosed) {
      smoothedGalvoRadRef.current = 0;
    } else {
      smoothedGalvoRadRef.current +=
        (targetRad - smoothedGalvoRadRef.current) * Math.min(1, dt * 11);
    }
    if (galvoNeedleRef.current) {
      galvoNeedleRef.current.rotation.z = smoothedGalvoRadRef.current;
    }

    if (inducedArrowGroupRef.current) {
      const active =
        showArrowsRef.current &&
        labRef.current.switchClosed &&
        reading.frontCurrentDir !== 'none' &&
        Math.abs(reading.inducedCurrent) >= 1.5;
      inducedArrowGroupRef.current.visible = active;
      if (active) {
        const baseFlip = reading.frontCurrentDir === 'up' ? 0 : Math.PI;
        inducedArrowGroupRef.current.children.forEach((c) => {
          c.rotation.z = c.userData.invertWithFront ? baseFlip + Math.PI : baseFlip;
        });
      }
    }

    uiAccRef.current += dt;
    if (uiAccRef.current >= 0.05) {
      uiAccRef.current = 0;
      setLiveCurrent(Math.round(reading.inducedCurrent));
      setLiveFrontDir(reading.frontCurrentDir);
      setLiveGalvoDeg(Math.round((-smoothedGalvoRadRef.current * 180) / Math.PI));
      setLiveStatusZh(reading.directionLabelZh);
      setLab((prev) =>
        Math.abs(prev.magnetX - labRef.current.magnetX) > 0.02 ||
        Math.abs(prev.coilX - labRef.current.coilX) > 0.02
          ? { ...prev, magnetX: labRef.current.magnetX, coilX: labRef.current.coilX }
          : prev
      );
    }
  };

  // 2D animation loop for Mode A when viewDim === '2d'
  useEffect(() => {
    if (exploreMode !== 'lab' || viewDim !== '2d' || paused) return;
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      stepLabPhysics(dt);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exploreMode, viewDim, paused]);

  // Mode B Side-by-Side Controlled-Variable Animation
  const activePreset = useMemo(
    () => INDUCTION_COMPARISONS.find((p) => p.id === compareId) ?? INDUCTION_COMPARISONS[0],
    [compareId]
  );

  useEffect(() => {
    setCompareAnim('idle');
    setCompareLeftX(-2.6);
    setCompareRightX(-2.6);
    setCompareLeftI(0);
    setCompareRightI(0);
  }, [compareId]);

  useEffect(() => {
    if (exploreMode !== 'compare' || compareAnim === 'idle' || paused) return;
    let raf = 0;
    let prev = performance.now();
    let lx = compareAnim === 'push' ? -2.8 : 0;
    let rx = compareAnim === 'push' ? -2.8 : 0;
    const target = compareAnim === 'push' ? 0 : -2.8;
    const dir = compareAnim === 'push' ? 1 : -1;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      let moving = false;

      if (dir * (target - lx) > 0.03) {
        lx += dir * activePreset.left.speed * dt;
        if (dir * (target - lx) < 0) lx = target;
        moving = true;
      }
      if (dir * (target - rx) > 0.03) {
        rx += dir * activePreset.right.speed * dt;
        if (dir * (target - rx) < 0) rx = target;
        moving = true;
      }

      const vL = dir * (target - lx) > 0.02 ? dir * activePreset.left.speed : 0;
      const vR = dir * (target - rx) > 0.02 ? dir * activePreset.right.speed : 0;
      const readL = computeInductionFromVelocity(
        { ...DEFAULT_INDUCTION_LAB_STATE, magnetX: lx, turns: activePreset.left.turns, magnetStrength: activePreset.left.strength },
        vL,
        0
      );
      const readR = computeInductionFromVelocity(
        { ...DEFAULT_INDUCTION_LAB_STATE, magnetX: rx, turns: activePreset.right.turns, magnetStrength: activePreset.right.strength },
        vR,
        0
      );

      setCompareLeftX(lx);
      setCompareRightX(rx);
      setCompareLeftI(Math.round(readL.inducedCurrent));
      setCompareRightI(Math.round(readR.inducedCurrent));

      if (moving) {
        raf = requestAnimationFrame(tick);
      } else {
        setCompareLeftI(0);
        setCompareRightI(0);
        setCompareAnim('idle');
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [exploreMode, compareAnim, activePreset, paused]);

  // 2D Dragging for Mode A SVG
  const svg2DRef = useRef<SVGSVGElement | null>(null);
  const dragging2DRef = useRef(false);

  const handle2DPointerMove = (clientX: number) => {
    if (!svg2DRef.current) return;
    const rect = svg2DRef.current.getBoundingClientRect();
    const worldX = ((clientX - rect.left) / rect.width) * 9.2 - 4.6;
    setAutoMotion('none');
    if (labRef.current.moveTarget === 'magnet') {
      labRef.current.magnetX = Math.max(-4.2, Math.min(4.2, worldX));
    } else {
      labRef.current.coilX = Math.max(-2.6, Math.min(2.6, worldX));
    }
  };

  const render2DLabSVG = () => {
    const toX = (wx: number) => 300 + wx * 56;
    const magCx = toX(lab.magnetX);
    const coilCx = toX(lab.coilX);
    const midY = 128;
    const halfH = 40;
    const visTurns = Math.max(5, Math.min(12, Math.round(lab.turns / 4.5)));
    const coil2D = buildContinuousCoil2DPaths({
      centerX: coilCx,
      spanWidth: 140,
      midY,
      halfH,
      turns: visTurns,
    });
    const cur = hideResult || !lab.switchClosed ? 0 : liveCurrent;
    const gDeg = hideResult || !lab.switchClosed ? 0 : liveGalvoDeg;
    const activeFrontDir: 'up' | 'down' | 'none' =
      showInducedArrows && lab.switchClosed && !hideResult && Math.abs(cur) >= 1.5
        ? liveFrontDir
        : 'none';
    const hasCurrent = activeFrontDir !== 'none';
    const frontUp = activeFrontDir === 'up';
    const wireColor = lab.switchClosed ? PHYSICS_COLORS.copper : '#64748b';
    const arrowColor = theme === 'light' ? '#D97706' : PHYSICS_COLORS.current;
    const galvoTopY = 228;
    const leadTermY = 266;
    const leftLeadX = coil2D.leadLeft.x;
    const rightLeadX = coil2D.leadRight.x;
    const leadStartY = coil2D.leadLeft.y;
    const leftLeadAngle = frontUp ? -90 : 90;
    const rightLeadAngle = frontUp ? 90 : -90;
    const nX = lab.magnetPolarity === 1 ? magCx + 32 : magCx - 32;
    const sX = lab.magnetPolarity === 1 ? magCx - 32 : magCx + 32;

    return (
      <div className="em-2d-viewport" onDoubleClick={onRequestReset}>
        <svg
          ref={svg2DRef}
          viewBox="0 0 600 370"
          onPointerDown={(e) => {
            e.preventDefault();
            dragging2DRef.current = true;
            try {
              (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
            } catch {
              // ignore unsupported pointer capture
            }
            handle2DPointerMove(e.clientX);
          }}
          onPointerMove={(e) => {
            if (dragging2DRef.current) handle2DPointerMove(e.clientX);
          }}
          onPointerUp={() => {
            dragging2DRef.current = false;
          }}
          onPointerCancel={() => {
            dragging2DRef.current = false;
          }}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          style={{ cursor: 'ew-resize' }}
        >
          {/* Magnet field lines in 2D (OFF by default) */}
          {showFieldLines && (
            <g transform={`translate(${magCx},${midY})`} stroke={PHYSICS_COLORS.field} fill="none" strokeWidth={1.6} opacity={0.62}>
              <ellipse rx={96} ry={46} />
              <ellipse rx={124} ry={76} />
            </g>
          )}

          {/* 1. Continuous helical coil BACK segments (dashed, behind core & magnet) */}
          <CoilBackLayer geo={coil2D} strokeColor={wireColor} strokeWidth={3.2} />

          {/* 2. Translucent solenoid core cylinder */}
          <rect
            x={coil2D.tubeLeft}
            y={midY - halfH + 3}
            width={coil2D.tubeRight - coil2D.tubeLeft}
            height={(halfH - 3) * 2}
            rx={8}
            fill={theme === 'light' ? 'rgba(226, 232, 240, 0.52)' : 'rgba(30, 41, 59, 0.56)'}
            stroke="var(--border-strong)"
            strokeWidth={1.6}
          />

          {/* 3. Bar magnet body (inside coil bore so front wires wrap visually around it) */}
          <g transform={`translate(${magCx},${midY})`}>
            <rect x={lab.magnetPolarity === 1 ? 0 : -64} y={-20} width={64} height={40} rx={4} fill={PHYSICS_COLORS.poleN} />
            <rect x={lab.magnetPolarity === 1 ? -64 : 0} y={-20} width={64} height={40} rx={4} fill={PHYSICS_COLORS.poleS} />
          </g>

          {/* 4. Continuous helical coil FRONT segments (solid) + detached induced current arrows */}
          <CoilFrontLayer
            geo={coil2D}
            strokeColor={wireColor}
            arrowColor={arrowColor}
            currentDir={activeFrontDir}
            strokeWidth={3.8}
            arrowOffsetY={-22}
          />

          {/* 5. Unoccluded Magnet N / S Pole Badges rendered ABOVE front coil windings */}
          <g style={{ pointerEvents: 'none' }}>
            <rect
              x={nX - 13}
              y={midY - 12}
              width={26}
              height={24}
              rx={5}
              fill={PHYSICS_COLORS.poleN}
              stroke="rgba(255,255,255,0.85)"
              strokeWidth={1.2}
            />
            <text x={nX} y={midY + 6} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={16}>
              N
            </text>
            <rect
              x={sX - 13}
              y={midY - 12}
              width={26}
              height={24}
              rx={5}
              fill={PHYSICS_COLORS.poleS}
              stroke="rgba(255,255,255,0.85)"
              strokeWidth={1.2}
            />
            <text x={sX} y={midY + 6} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={16}>
              S
            </text>
          </g>

          {/* 6. Continuous left & right leads connecting coil ends to Galvanometer G */}
          <path
            d={`M ${leftLeadX.toFixed(1)} ${leadStartY.toFixed(1)} L ${leftLeadX.toFixed(1)} ${leadTermY} L ${(coilCx - 58).toFixed(1)} ${leadTermY}`}
            fill="none"
            stroke={wireColor}
            strokeWidth={3.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {lab.switchClosed ? (
            <path
              d={`M ${(coilCx + 58).toFixed(1)} ${leadTermY} L ${rightLeadX.toFixed(1)} ${leadTermY} L ${rightLeadX.toFixed(1)} ${leadStartY.toFixed(1)}`}
              fill="none"
              stroke={wireColor}
              strokeWidth={3.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : (
            <>
              <path
                d={`M ${(coilCx + 58).toFixed(1)} ${leadTermY} L ${rightLeadX.toFixed(1)} ${leadTermY} L ${rightLeadX.toFixed(1)} ${leadTermY - 22}`}
                fill="none"
                stroke={wireColor}
                strokeWidth={3.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={`M ${rightLeadX.toFixed(1)} ${leadTermY - 52} L ${rightLeadX.toFixed(1)} ${leadStartY.toFixed(1)}`}
                fill="none"
                stroke={wireColor}
                strokeWidth={3.4}
                strokeLinecap="round"
              />
              <line
                x1={rightLeadX}
                y1={leadTermY - 22}
                x2={rightLeadX + 18}
                y2={leadTermY - 48}
                stroke="#f59e0b"
                strokeWidth={3.2}
                strokeLinecap="round"
              />
              <circle cx={rightLeadX} cy={leadTermY - 22} r={3.5} fill="#cbd5e1" />
              <circle cx={rightLeadX} cy={leadTermY - 52} r={3.5} fill="#cbd5e1" />
              <text x={rightLeadX + 24} y={leadTermY - 30} fill="#fbbf24" fontSize={12} fontWeight={700}>
                開關斷路
              </text>
            </>
          )}

          {/* Detached induced current arrows on left & right galvanometer leads */}
          {hasCurrent && (
            <g>
              <g transform={`translate(${(leftLeadX - 15).toFixed(1)},${((leadStartY + leadTermY) * 0.5).toFixed(1)}) rotate(${leftLeadAngle})`}>
                <line x1={-9} y1={0} x2={5} y2={0} stroke={arrowColor} strokeWidth={2.4} strokeLinecap="round" />
                <polygon points="10,0 1,-4.6 1,4.6" fill={arrowColor} />
              </g>
              <g transform={`translate(${(rightLeadX + 15).toFixed(1)},${((leadStartY + leadTermY) * 0.5).toFixed(1)}) rotate(${rightLeadAngle})`}>
                <line x1={-9} y1={0} x2={5} y2={0} stroke={arrowColor} strokeWidth={2.4} strokeLinecap="round" />
                <polygon points="10,0 1,-4.6 1,4.6" fill={arrowColor} />
              </g>
            </g>
          )}

          {/* Galvanometer G */}
          <rect x={coilCx - 58} y={galvoTopY} width={116} height={82} rx={8} fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth={2} />
          <text x={coilCx} y={galvoTopY + 18} textAnchor="middle" fill="var(--text-secondary)" fontSize={12} fontWeight={700}>
            檢流計 G
          </text>
          <text x={coilCx - 42} y={galvoTopY + 35} fill="var(--text-muted)" fontSize={11}>−</text>
          <text x={coilCx} y={galvoTopY + 31} textAnchor="middle" fill="var(--text-muted)" fontSize={11}>0</text>
          <text x={coilCx + 40} y={galvoTopY + 35} fill="var(--text-muted)" fontSize={11}>+</text>
          <g transform={`translate(${coilCx},${galvoTopY + 66}) rotate(${gDeg})`}>
            <line x1={0} y1={0} x2={0} y2={-35} stroke={PHYSICS_COLORS.poleN} strokeWidth={3.5} strokeLinecap="round" />
            <circle r={4} fill="#fbbf24" />
          </g>
          <text x={coilCx} y={galvoTopY + 78} textAnchor="middle" fill={arrowColor} fontSize={11} fontWeight={700}>
            {hideResult ? '—' : `I = ${cur > 0 ? `+${cur}` : cur}`}
          </text>

          {/* Wire legend & drag hint */}
          <g transform="translate(300, 330)">
            <line x1={-94} y1={0} x2={-70} y2={0} stroke={wireColor} strokeWidth={3.2} strokeLinecap="round" />
            <text x={-64} y={4} fill="var(--text-secondary)" fontSize={11.5}>正面實線</text>
            <line x1={12} y1={0} x2={36} y2={0} stroke={wireColor} strokeWidth={2.8} strokeDasharray="5 4" strokeLinecap="round" />
            <text x={42} y={4} fill="var(--text-secondary)" fontSize={11.5}>背面虛線</text>
          </g>
          <text x={300} y={356} textAnchor="middle" fill="var(--text-secondary)" fontSize={13}>
            左右拖曳{lab.moveTarget === 'magnet' ? '棒形磁鐵' : '螺線管線圈'}觀察檢流計即時偏轉（停止移動立即歸零）
          </text>
        </svg>
      </div>
    );
  };

  const renderCompareCard = (
    side: typeof activePreset.left,
    magX: number,
    liveI: number
  ) => {
    const peak = evaluateComparePeak(side);
    const visTurns = Math.max(5, Math.min(12, Math.round(side.turns / 4.2)));
    const gDeg = hideResult ? 0 : (liveI / 100) * 52;
    const mx = 160 + magX * 32;
    const cmpCoil = buildContinuousCoil2DPaths({
      centerX: 160,
      spanWidth: 68,
      midY: 55,
      halfH: 25,
      turns: visTurns,
    });
    return (
      <div className="em-compare-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>{side.label}</strong>
          <span className="em-concept-badge">
            {side.turns} 匝｜磁力 {side.strength === 1 ? '弱' : side.strength === 3 ? '強' : '中'}
          </span>
        </div>
        <svg viewBox="0 0 320 190" style={{ width: '100%', height: 'auto' }}>
          <CoilBackLayer geo={cmpCoil} strokeColor={PHYSICS_COLORS.copper} strokeWidth={2.4} />
          <rect
            x={cmpCoil.tubeLeft}
            y={32}
            width={cmpCoil.tubeRight - cmpCoil.tubeLeft}
            height={46}
            rx={6}
            fill={theme === 'light' ? 'rgba(226, 232, 240, 0.55)' : 'rgba(30, 41, 59, 0.58)'}
            stroke="var(--border-strong)"
          />
          {/* Bar magnet body */}
          <g transform={`translate(${mx},55)`}>
            <rect x={-32} y={-12} width={32} height={24} rx={3} fill={PHYSICS_COLORS.poleS} />
            <rect x={0} y={-12} width={32} height={24} rx={3} fill={PHYSICS_COLORS.poleN} />
          </g>
          {/* Continuous front coil turns */}
          <CoilFrontLayer
            geo={cmpCoil}
            strokeColor={PHYSICS_COLORS.copper}
            arrowColor={PHYSICS_COLORS.current}
            currentDir="none"
            strokeWidth={2.8}
          />
          {/* Unoccluded S / N labels on top */}
          <g transform={`translate(${mx},55)`}>
            <rect x={-26} y={-9} width={20} height={18} rx={3} fill={PHYSICS_COLORS.poleS} />
            <text x={-16} y={4.5} textAnchor="middle" fill="#fff" fontSize={11} fontWeight={800}>S</text>
            <rect x={6} y={-9} width={20} height={18} rx={3} fill={PHYSICS_COLORS.poleN} />
            <text x={16} y={4.5} textAnchor="middle" fill="#fff" fontSize={11} fontWeight={800}>N</text>
          </g>
          {/* Leads to galvanometer */}
          <path
            d={`M ${cmpCoil.leadLeft.x.toFixed(1)} ${cmpCoil.leadLeft.y.toFixed(1)} L ${cmpCoil.leadLeft.x.toFixed(1)} 104 M ${cmpCoil.leadRight.x.toFixed(1)} 104 L ${cmpCoil.leadRight.x.toFixed(1)} ${cmpCoil.leadRight.y.toFixed(1)}`}
            fill="none"
            stroke={PHYSICS_COLORS.copper}
            strokeWidth={2.4}
          />
          {/* Galvanometer */}
          <rect x={106} y={104} width={108} height={68} rx={7} fill="var(--bg-elevated)" stroke="var(--border-strong)" strokeWidth={1.8} />
          <text x={160} y={120} textAnchor="middle" fill="var(--text-secondary)" fontSize={11}>檢流計 G</text>
          <g transform={`translate(160,162) rotate(${gDeg})`}>
            <line x1={0} y1={0} x2={0} y2={-32} stroke={PHYSICS_COLORS.poleN} strokeWidth={3} strokeLinecap="round" />
            <circle r={3.5} fill="#fbbf24" />
          </g>
        </svg>
        <div className="em-readout-row">
          <span>最大相對感應強度（教學模擬）</span>
          <strong style={{ color: PHYSICS_COLORS.current }}>
            {hideResult ? '已隱藏' : `${peak.peakCurrent} / 100（模擬結果）`}
          </strong>
        </div>
      </div>
    );
  };

  const modeSwitcherNode = (
    <div className="em-ctrl-group">
      <div className="em-ctrl-label">探索模式</div>
      <div className="em-seg">
        {(
          [
            ['lab', 'A. 實驗'],
            ['compare', 'B. 比較'],
            ['generator', 'C. 發電機'],
          ] as [ExplorationMode, string][]
        ).map(([m, lbl]) => (
          <button
            key={m}
            type="button"
            className={`em-seg-btn ${exploreMode === m ? 'is-active' : ''}`}
            onClick={() => setExploreMode(m)}
          >
            {lbl}
          </button>
        ))}
      </div>
    </div>
  );

  if (exploreMode === 'generator') {
    return (
      <InductionGeneratorPanel
        theme={theme}
        paused={paused}
        resetSignal={resetSignal}
        prediction={prediction}
        onRevealPrediction={onRevealPrediction}
        onRequestReset={onRequestReset}
        modeSwitcher={modeSwitcherNode}
      />
    );
  }

  return (
    <UnitWorkspaceLayout
      controlsAriaLabel="電磁感應操作區"
      stage={
        <>
          {exploreMode === 'lab' ? (
            <>
              <div className="em-stage-top-left">
                <span className="em-legend-chip em-chip-i">
                  <span className="em-dot" style={{ background: PHYSICS_COLORS.current }} />
                  感應電流：{hideResult ? '已隱藏' : `${lab.switchClosed ? Math.abs(liveCurrent) : 0}（模擬）`}
                </span>
                <span className="em-legend-chip em-chip-b">
                  <span className="em-dot" style={{ background: PHYSICS_COLORS.field }} />B 磁場
                </span>
              </div>

              <div className="em-stage-top-right">
                {(
                  [
                    ['iso', '立體'],
                    ['front', '正視'],
                    ['top', '俯視'],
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
                    cameraPreset={LAB_CAM_PRESETS[camKey]}
                    cameraTrigger={camTrigger}
                    onDoubleReset={onRequestReset}
                    fallback2D={render2DLabSVG()}
                    onInit={({ scene, camera, controls, renderer }) => {
                      const grp = new THREE.Group();
                      scene.add(grp);
                      sceneGroupRef.current = grp;
                      rebuildLabScene(grp);

                      // Direct 3D Raycast Dragging of Magnet or Coil along X axis!
                      const raycaster = new THREE.Raycaster();
                      const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
                      const intersectPt = new THREE.Vector3();
                      const ndc = new THREE.Vector2();
                      let draggingObj: 'magnet' | 'coil' | null = null;
                      let activeDragPointerId: number | null = null;
                      let dragOffsetX = 0;
                      const dom = renderer.domElement;

                      const toNDC = (e: PointerEvent) => {
                        const rect = dom.getBoundingClientRect();
                        ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
                        ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
                      };

                      const onDown = (e: PointerEvent) => {
                        if (e.button !== 0 && e.pointerType === 'mouse') return;
                        toNDC(e);
                        raycaster.setFromCamera(ndc, camera);
                        const targetGroup =
                          labRef.current.moveTarget === 'magnet'
                            ? magnetAssemblyRef.current
                            : coilAssemblyRef.current;
                        if (!targetGroup) return;
                        const hits = raycaster.intersectObjects(targetGroup.children, true);
                        if (hits.length > 0) {
                          draggingObj = labRef.current.moveTarget;
                          activeDragPointerId = e.pointerId;
                          controls.enabled = false;
                          try {
                            dom.setPointerCapture(e.pointerId);
                          } catch {
                            // ignore unsupported pointer capture
                          }
                          autoMotionRef.current = 'none';
                          setAutoMotion('none');
                          // Align drag plane to camera view vector through y=0 so drag works at any orbit angle!
                          const camDir = new THREE.Vector3();
                          camera.getWorldDirection(camDir);
                          const planeNormal = new THREE.Vector3(0, camDir.y, camDir.z);
                          if (planeNormal.lengthSq() < 0.05) planeNormal.set(0, 0, 1);
                          dragPlane.setFromNormalAndCoplanarPoint(
                            planeNormal.normalize(),
                            new THREE.Vector3(0, 0, 0)
                          );
                          if (raycaster.ray.intersectPlane(dragPlane, intersectPt)) {
                            const curX =
                              draggingObj === 'magnet'
                                ? labRef.current.magnetX
                                : labRef.current.coilX;
                            dragOffsetX = curX - intersectPt.x;
                          }
                        }
                      };

                      const onMove = (e: PointerEvent) => {
                        if (!draggingObj) return;
                        if (activeDragPointerId !== null && e.pointerId !== activeDragPointerId) return;
                        toNDC(e);
                        raycaster.setFromCamera(ndc, camera);
                        if (raycaster.ray.intersectPlane(dragPlane, intersectPt)) {
                          const nextX = intersectPt.x + dragOffsetX;
                          if (draggingObj === 'magnet') {
                            labRef.current.magnetX = Math.max(-4.3, Math.min(4.3, nextX));
                          } else {
                            labRef.current.coilX = Math.max(-2.6, Math.min(2.6, nextX));
                          }
                        }
                      };

                      const endDrag = () => {
                        if (draggingObj) {
                          if (activeDragPointerId !== null) {
                            try {
                              if (dom.hasPointerCapture(activeDragPointerId)) {
                                dom.releasePointerCapture(activeDragPointerId);
                              }
                            } catch {
                              // ignore
                            }
                          }
                          draggingObj = null;
                          activeDragPointerId = null;
                          controls.enabled = true;
                        }
                      };

                      const onUp = (e: PointerEvent) => {
                        if (activeDragPointerId !== null && e.pointerId !== activeDragPointerId) return;
                        endDrag();
                      };

                      dom.addEventListener('pointerdown', onDown, true);
                      window.addEventListener('pointermove', onMove);
                      window.addEventListener('pointerup', onUp);
                      window.addEventListener('pointercancel', onUp);
                      window.addEventListener('blur', endDrag);

                      return {
                        onFrame: (dt) => {
                          stepLabPhysics(dt);
                        },
                        onCleanup: () => {
                          endDrag();
                          dom.removeEventListener('pointerdown', onDown, true);
                          window.removeEventListener('pointermove', onMove);
                          window.removeEventListener('pointerup', onUp);
                          window.removeEventListener('pointercancel', onUp);
                          window.removeEventListener('blur', endDrag);
                          sceneGroupRef.current = null;
                          magnetAssemblyRef.current = null;
                          coilAssemblyRef.current = null;
                          galvoNeedleRef.current = null;
                          inducedArrowGroupRef.current = null;
                        },
                      };
                    }}
                  />
                ) : (
                  render2DLabSVG()
                )}

                <div className="em-stage-bottom-left">
                  <span className="em-status-pill">
                    {hideResult ? '檢流計偏轉已隱藏（請先預測）' : liveStatusZh}
                  </span>
                </div>

                <StageQuickToggles
                  powerActive={lab.switchClosed}
                  powerLabel="電路開關"
                  onTogglePower={() => setLab((s) => ({ ...s, switchClosed: !s.switchClosed }))}
                />
              </>
            ) : (
              <div className="em-compare-grid">
                {renderCompareCard(activePreset.left, compareLeftX, compareLeftI)}
                {renderCompareCard(activePreset.right, compareRightX, compareRightI)}
                <div style={{ gridColumn: '1 / -1', textAlign: 'center' }}>
                  <span className="em-status-pill">{activePreset.controlledNote}</span>
                </div>
              </div>
            )}

            <PredictionOverlay
              prediction={prediction}
              label="檢流計偏轉與感應電流"
              onReveal={onRevealPrediction}
            />
        </>
      }
      controls={
        <>
          {modeSwitcherNode}

            {exploreMode === 'lab' ? (
              <>
                <div className="em-ctrl-group">
                  <div className="em-ctrl-label">視圖與移動對象</div>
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
                      2D 平面
                    </button>
                  </div>
                  <div className="em-seg" style={{ marginTop: 4 }}>
                    <button
                      type="button"
                      className={`em-seg-btn ${lab.moveTarget === 'magnet' ? 'is-active' : ''}`}
                      onClick={() => setLab((s) => ({ ...s, moveTarget: 'magnet' }))}
                    >
                      拖曳磁鐵
                    </button>
                    <button
                      type="button"
                      className={`em-seg-btn ${lab.moveTarget === 'coil' ? 'is-active' : ''}`}
                      onClick={() => setLab((s) => ({ ...s, moveTarget: 'coil' }))}
                    >
                      拖曳線圈
                    </button>
                  </div>
                </div>

                <div className="em-ctrl-group">
                  <div className="em-ctrl-label">
                    <span>{lab.moveTarget === 'magnet' ? '直接拖曳磁鐵位置' : '直接拖曳線圈位置'}</span>
                    <span className="em-ctrl-val">
                      {(lab.moveTarget === 'magnet' ? lab.magnetX : lab.coilX).toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="em-range"
                    min={lab.moveTarget === 'magnet' ? -4.2 : -2.6}
                    max={lab.moveTarget === 'magnet' ? 4.2 : 2.6}
                    step={0.05}
                    value={lab.moveTarget === 'magnet' ? lab.magnetX : lab.coilX}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setAutoMotion('none');
                      if (lab.moveTarget === 'magnet') {
                        labRef.current.magnetX = val;
                        setLab((s) => ({ ...s, magnetX: val }));
                      } else {
                        labRef.current.coilX = val;
                        setLab((s) => ({ ...s, coilX: val }));
                      }
                    }}
                  />
                  <div className="em-btn-row">
                    <button
                      type="button"
                      className={`em-btn ${autoMotion === 'in' ? 'is-primary' : ''}`}
                      onClick={() => setAutoMotion('in')}
                    >
                      移入
                    </button>
                    <button
                      type="button"
                      className={`em-btn ${autoMotion === 'out' ? 'is-primary' : ''}`}
                      onClick={() => setAutoMotion('out')}
                    >
                      移出
                    </button>
                    <button
                      type="button"
                      className={`em-btn ${autoMotion === 'osc' ? 'is-on' : ''}`}
                      onClick={() => setAutoMotion((m) => (m === 'osc' ? 'none' : 'osc'))}
                    >
                      {autoMotion === 'osc' ? '停止' : '往復'}
                    </button>
                  </div>

                  <div className="em-ctrl-label" style={{ marginTop: 4 }}>
                    <span>移動速度</span>
                    <span className="em-ctrl-val">{lab.autoSpeed}x</span>
                  </div>
                  <input
                    type="range"
                    className="em-range"
                    min={1}
                    max={4}
                    step={0.5}
                    value={lab.autoSpeed}
                    onChange={(e) => setLab((s) => ({ ...s, autoSpeed: Number(e.target.value) }))}
                  />
                </div>

                <div className="em-ctrl-group">
                  <div className="em-ctrl-label">實驗條件</div>
                  <div className="em-btn-row">
                    <button
                      type="button"
                      className={`em-btn ${lab.switchClosed ? 'is-on' : 'is-primary'}`}
                      onClick={() => setLab((s) => ({ ...s, switchClosed: !s.switchClosed }))}
                    >
                      {lab.switchClosed ? '電路：通路' : '電路：斷路'}
                    </button>
                    <button
                      type="button"
                      className="em-btn"
                      onClick={() =>
                        setLab((s) => ({ ...s, magnetPolarity: s.magnetPolarity === 1 ? -1 : 1 }))
                      }
                    >
                      交換 N / S 極
                    </button>
                  </div>

                  <div className="em-ctrl-label" style={{ marginTop: 4 }}>
                    <span>線圈匝數</span>
                    <span className="em-ctrl-val">{lab.turns} 匝</span>
                  </div>
                  <input
                    type="range"
                    className="em-range"
                    min={10}
                    max={60}
                    step={5}
                    value={lab.turns}
                    onChange={(e) => setLab((s) => ({ ...s, turns: Number(e.target.value) }))}
                  />

                  <div className="em-ctrl-label">
                    <span>磁鐵強弱</span>
                    <span className="em-ctrl-val">
                      {lab.magnetStrength === 1 ? '弱' : lab.magnetStrength === 3 ? '強' : '中'}
                    </span>
                  </div>
                  <div className="em-seg">
                    {([1, 2, 3] as const).map((sVal) => (
                      <button
                        key={sVal}
                        type="button"
                        className={`em-seg-btn ${lab.magnetStrength === sVal ? 'is-active' : ''}`}
                        onClick={() => setLab((s) => ({ ...s, magnetStrength: sVal }))}
                      >
                        {sVal === 1 ? '弱' : sVal === 2 ? '中' : '強'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="em-ctrl-group">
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
                      className={`em-toggle-pill ${showInducedArrows ? 'is-active' : ''}`}
                      onClick={() => setShowInducedArrows((v) => !v)}
                    >
                      感應電流方向
                    </button>
                  </div>
                  <button
                    type="button"
                    className="em-btn"
                    style={{ marginTop: 4 }}
                    onClick={onRequestReset}
                  >
                    一鍵重設
                  </button>
                </div>
              </>
            ) : (
              <div className="em-ctrl-group">
                <div className="em-ctrl-label">選擇控制變因對照組</div>
                {INDUCTION_COMPARISONS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`em-btn ${compareId === p.id ? 'is-primary' : ''}`}
                    onClick={() => setCompareId(p.id)}
                  >
                    {p.title}
                  </button>
                ))}
                <div className="em-btn-row" style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="em-btn is-on"
                    onClick={() => setCompareAnim('push')}
                  >
                    同時推入比較
                  </button>
                  <button
                    type="button"
                    className="em-btn"
                    onClick={() => setCompareAnim('pull')}
                  >
                    同時抽出比較
                  </button>
                </div>
                <p className="em-note-subtle" style={{ marginTop: 6 }}>
                  {activePreset.controlledNote}。檢流計偏轉與相對強度皆為教學模擬結果，非實際測量數值。
                </p>
              </div>
            )}
        </>
      }
    />
  );
};
