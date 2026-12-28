import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { disposeObject3D, isWebGLAvailable } from '../three/webgl';
import { SmartLabelController } from '../three/labelManager';
import { useDisplaySettings } from '../context/DisplayContext';

export interface CameraPreset {
  position: [number, number, number];
  target?: [number, number, number];
}

export interface ThreeSceneContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  renderer: THREE.WebGLRenderer;
}

interface ThreeViewportProps {
  theme: 'cosmic' | 'dark' | 'light';
  paused?: boolean;
  cameraPreset?: CameraPreset;
  /** Increment to force re-applying cameraPreset */
  cameraTrigger?: number;
  /** Called on double-click (left mouse) or double-tap (touch) inside the interactive frame */
  onDoubleReset?: () => void;
  /** Called once when Three scene is initialized. Return optional per-frame tick & cleanup. */
  onInit: (ctx: ThreeSceneContext) => {
    onFrame?: (dtSec: number, elapsedSec: number) => void;
    onCleanup?: () => void;
  } | void;
  /** Fallback React node if WebGL is unavailable */
  fallback2D?: React.ReactNode;
  ariaLabel?: string;
  className?: string;
}

const THEME_BG: Record<'cosmic' | 'dark' | 'light', number> = {
  cosmic: 0x000000,
  dark: 0x0b1220,
  light: 0xf1f5f9,
};

/**
 * Computes responsive camera position & FOV so that 3D models fit comfortably inside
 * both widescreen desktop viewports and narrow/square mobile portrait boxes without clipping.
 */
function getResponsiveMetrics(w: number, h: number): { distScale: number; fov: number } {
  const aspect = w / Math.max(1, h);
  const distScale = aspect < 1.32 ? Math.min(1.52, 1.36 / Math.max(0.78, aspect)) : 1.0;
  const fov = aspect < 1.05 ? 46 : 42;
  return { distScale, fov };
}

function computeResponsiveCamera(
  preset: CameraPreset | undefined,
  w: number,
  h: number
): { pos: THREE.Vector3; target: THREE.Vector3; fov: number } {
  const { distScale, fov } = getResponsiveMetrics(w, h);
  const target = new THREE.Vector3(...(preset?.target ?? [0, 0, 0]));
  const basePos = new THREE.Vector3(...(preset?.position ?? [0, 3.4, 8.2]));

  // Pull camera smoothly farther back on narrow / square mobile frames instead of heavy fisheye FOV
  const offset = basePos.clone().sub(target).multiplyScalar(distScale);
  const pos = target.clone().add(offset);
  return { pos, target, fov };
}

export const ThreeViewport: React.FC<ThreeViewportProps> = ({
  theme,
  paused = false,
  cameraPreset,
  cameraTrigger = 0,
  onDoubleReset,
  onInit,
  fallback2D,
  ariaLabel = '3D 互動電磁模型',
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelLayerRef = useRef<HTMLDivElement | null>(null);
  const leaderSvgRef = useRef<SVGSVGElement | null>(null);
  const { showLabels } = useDisplaySettings();
  const showLabelsRef = useRef(showLabels);
  showLabelsRef.current = showLabels;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const onDoubleResetRef = useRef(onDoubleReset);
  onDoubleResetRef.current = onDoubleReset;

  const presetRef = useRef(cameraPreset);
  presetRef.current = cameraPreset;

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const targetAnimRef = useRef<{
    endPos: THREE.Vector3;
    endTarget: THREE.Vector3;
    progress: number;
  } | null>(null);

  const webglOk = isWebGLAvailable();

  // Initialize Three.js once per mount; clean up thoroughly on unmount
  useEffect(() => {
    if (!webglOk || !containerRef.current) return;
    const container = containerRef.current;

    const width = Math.max(200, container.clientWidth);
    const height = Math.max(200, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(THEME_BG[theme]);
    sceneRef.current = scene;

    const initCam = computeResponsiveCamera(cameraPreset, width, height);
    const camera = new THREE.PerspectiveCamera(initCam.fov, width / height, 0.1, 140);
    camera.position.copy(initCam.pos);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    // Adaptive pixel ratio: start at min(dpr, 2); if fps stays below 45 for ~2s,
    // step down 2 -> 1.6 -> 1.3 -> 1.0 (downgrade only, >=2s between steps, never up).
    const startPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const prSteps = [1.6, 1.3, 1.0].filter((v) => v < startPixelRatio - 0.01);
    let prStepIdx = 0;
    let fpsWindowStart = performance.now();
    let fpsWindowFrames = 0;
    const applyPixelRatio = (pr: number) => {
      renderer.setPixelRatio(pr);
      renderer.setSize(
        Math.max(100, container.clientWidth),
        Math.max(100, container.clientHeight),
        false
      );
      (window as unknown as { __emPixelRatio?: number }).__emPixelRatio = pr;
      renderer.domElement.dataset.pixelRatio = String(pr);
    };
    (window as unknown as { __emPixelRatio?: number }).__emPixelRatio = startPixelRatio;
    renderer.setPixelRatio(startPixelRatio);
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.draggable = false;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.userSelect = 'none';
    const canvasWebkitStyle = renderer.domElement.style as CSSStyleDeclaration & {
      webkitUserSelect?: string;
      webkitTouchCallout?: string;
      webkitUserDrag?: string;
      webkitTapHighlightColor?: string;
    };
    canvasWebkitStyle.webkitUserSelect = 'none';
    canvasWebkitStyle.webkitTouchCallout = 'none';
    canvasWebkitStyle.webkitUserDrag = 'none';
    canvasWebkitStyle.webkitTapHighlightColor = 'transparent';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.panSpeed = 1.0;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    };
    controls.minDistance = 2.2;
    controls.maxDistance = 26;
    controls.target.copy(initCam.target);
    controls.update();
    controlsRef.current = controls;

    // Support simultaneous Left + Right mouse button drag (滑鼠雙鍵平移模型)
    let dualPanActive = false;
    let lastPanX = 0;
    let lastPanY = 0;
    const panOffset = new THREE.Vector3();
    const panXAxis = new THREE.Vector3();
    const panYAxis = new THREE.Vector3();

    // Double-tap / double-click reset detector (手指連點兩下或滑鼠左鍵連點兩下重置模型)
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;
    let tapStartX = 0;
    let tapStartY = 0;
    let tapMoved = false;
    const activePointerIds = new Set<number>();
    let isStageDragging = false;

    const setStageDragging = (active: boolean) => {
      if (isStageDragging === active) return;
      isStageDragging = active;
      document.documentElement.classList.toggle('em-stage-dragging', active);
    };

    const triggerReset = () => {
      const w = Math.max(100, container.clientWidth);
      const h = Math.max(100, container.clientHeight);
      const fit = computeResponsiveCamera(presetRef.current, w, h);
      camera.fov = fit.fov;
      camera.updateProjectionMatrix();
      targetAnimRef.current = {
        endPos: fit.pos,
        endTarget: fit.target,
        progress: 0,
      };
      onDoubleResetRef.current?.();
    };

    const domEl = renderer.domElement;
    const onPointerDownDual = (e: PointerEvent) => {
      activePointerIds.add(e.pointerId);
      setStageDragging(true);
      if (e.pointerType === 'mouse') {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) {
          sel.removeAllRanges();
        }
      }
      if (e.pointerType === 'mouse' && e.buttons === 3) {
        dualPanActive = true;
        lastPanX = e.clientX;
        lastPanY = e.clientY;
        controls.enableRotate = false;
        targetAnimRef.current = null;
        return;
      }
      if (e.pointerType === 'touch' && activePointerIds.size === 1) {
        tapStartX = e.clientX;
        tapStartY = e.clientY;
        tapMoved = false;
      } else {
        tapMoved = true;
      }
    };

    const onPointerMoveDual = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (Math.hypot(e.clientX - tapStartX, e.clientY - tapStartY) > 14) {
          tapMoved = true;
        }
        return;
      }
      if (e.pointerType !== 'mouse') return;
      if (e.buttons === 0 && isStageDragging) {
        activePointerIds.clear();
        setStageDragging(false);
        if (dualPanActive) {
          dualPanActive = false;
          controls.enableRotate = true;
        }
        return;
      }
      if (e.buttons === 3) {
        if (!dualPanActive) {
          dualPanActive = true;
          lastPanX = e.clientX;
          lastPanY = e.clientY;
          controls.enableRotate = false;
          targetAnimRef.current = null;
          return;
        }
        const dx = e.clientX - lastPanX;
        const dy = e.clientY - lastPanY;
        lastPanX = e.clientX;
        lastPanY = e.clientY;

        const targetDist = camera.position.distanceTo(controls.target);
        const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
        const worldPerPixel =
          (2 * targetDist * Math.tan(halfFovRad)) / Math.max(1, domEl.clientHeight);

        panXAxis.setFromMatrixColumn(camera.matrix, 0);
        panYAxis.setFromMatrixColumn(camera.matrix, 1);
        panOffset
          .copy(panXAxis)
          .multiplyScalar(-dx * worldPerPixel)
          .addScaledVector(panYAxis, dy * worldPerPixel);

        camera.position.add(panOffset);
        controls.target.add(panOffset);
      } else if (dualPanActive) {
        dualPanActive = false;
        controls.enableRotate = true;
      }
    };

    const onPointerUpDual = (e: PointerEvent) => {
      activePointerIds.delete(e.pointerId);
      if (dualPanActive && (e.buttons & 3) !== 3) {
        dualPanActive = false;
        controls.enableRotate = true;
      }
      if (activePointerIds.size === 0) {
        setStageDragging(false);
      }
      if (e.pointerType === 'touch' && !tapMoved && activePointerIds.size === 0) {
        const now = performance.now();
        const dist = Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY);
        if (now - lastTapTime < 340 && dist < 34) {
          lastTapTime = 0;
          triggerReset();
        } else {
          lastTapTime = now;
          lastTapX = e.clientX;
          lastTapY = e.clientY;
        }
      }
    };

    const onPointerCancelDual = (e: PointerEvent) => {
      activePointerIds.delete(e.pointerId);
      tapMoved = true;
      if (activePointerIds.size === 0) {
        setStageDragging(false);
        if (dualPanActive) {
          dualPanActive = false;
          controls.enableRotate = true;
        }
      }
    };

    const onWindowBlur = () => {
      activePointerIds.clear();
      tapMoved = true;
      setStageDragging(false);
      if (dualPanActive) {
        dualPanActive = false;
        controls.enableRotate = true;
      }
    };

    const onDblClick = (e: MouseEvent) => {
      if (e.button === 0) {
        e.preventDefault();
        triggerReset();
      }
    };

    const onPreventNative = (e: Event) => {
      e.preventDefault();
    };

    const onWindowGuardWhileDragging = (e: Event) => {
      if (isStageDragging) {
        e.preventDefault();
      }
    };

    domEl.addEventListener('pointerdown', onPointerDownDual, true);
    window.addEventListener('pointermove', onPointerMoveDual);
    window.addEventListener('pointerup', onPointerUpDual);
    window.addEventListener('pointercancel', onPointerCancelDual);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('selectstart', onWindowGuardWhileDragging);
    window.addEventListener('dragstart', onWindowGuardWhileDragging);
    domEl.addEventListener('dblclick', onDblClick);
    domEl.addEventListener('gesturestart', onPreventNative, { passive: false });
    container.addEventListener('contextmenu', onPreventNative);
    container.addEventListener('selectstart', onPreventNative);
    container.addEventListener('dragstart', onPreventNative);

    const onControlStart = () => {
      targetAnimRef.current = null;
    };
    controls.addEventListener('start', onControlStart);

    // Balanced scientific lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.72);
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.48);
    const dir1 = new THREE.DirectionalLight(0xffffff, 0.95);
    dir1.position.set(6, 10, 8);
    const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.45);
    dir2.position.set(-7, -4, -6);
    scene.add(ambient, hemi, dir1, dir2);

    const hooks = onInit({ scene, camera, controls, renderer }) || {};
    const labelController =
      labelLayerRef.current && leaderSvgRef.current
        ? new SmartLabelController(labelLayerRef.current, leaderSvgRef.current)
        : null;

    let prevWidth = width;
    let prevHeight = height;
    let prevDistScale = getResponsiveMetrics(width, height).distScale;
    const handleViewportResize = (w: number, h: number) => {
      const nextW = Math.max(100, Math.floor(w));
      const nextH = Math.max(100, Math.floor(h));
      if (nextW === prevWidth && nextH === prevHeight) return;
      prevWidth = nextW;
      prevHeight = nextH;

      const { distScale: nextDistScale, fov: nextFov } = getResponsiveMetrics(nextW, nextH);
      camera.fov = nextFov;
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();

      // Preserve the user's exact viewing direction and target when panel expands/collapses or window resizes;
      // scale ONLY the radial distance along the current view ray so models stay centered & never clip.
      if (Math.abs(nextDistScale - prevDistScale) > 0.015) {
        const ratio = nextDistScale / Math.max(0.5, prevDistScale);
        const offset = camera.position.clone().sub(controls.target);
        const curLen = offset.length();
        if (curLen > 0.1) {
          const nextLen = THREE.MathUtils.clamp(
            curLen * ratio,
            controls.minDistance,
            controls.maxDistance
          );
          camera.position.copy(controls.target).addScaledVector(offset.normalize(), nextLen);
        }
        if (targetAnimRef.current) {
          const animOffset = targetAnimRef.current.endPos.clone().sub(targetAnimRef.current.endTarget);
          const animLen = animOffset.length();
          if (animLen > 0.1) {
            targetAnimRef.current.endPos
              .copy(targetAnimRef.current.endTarget)
              .addScaledVector(animOffset.normalize(), animLen * ratio);
          }
        }
        prevDistScale = nextDistScale;
      }

      renderer.setSize(nextW, nextH, false);
    };

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        handleViewportResize(entry.contentRect.width, entry.contentRect.height);
      }
    });
    resizeObserver.observe(container);

    const onOrientationChange = () => {
      window.setTimeout(() => {
        if (containerRef.current) {
          handleViewportResize(containerRef.current.clientWidth, containerRef.current.clientHeight);
        }
      }, 120);
    };
    window.addEventListener('orientationchange', onOrientationChange);

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const rawDt = Math.max(0, Math.min(0.05, (now - lastTime) / 1000));
      lastTime = now;

      if (targetAnimRef.current) {
        const anim = targetAnimRef.current;
        anim.progress = Math.min(1, anim.progress + rawDt * 3.4);
        const ease = 1 - Math.pow(1 - anim.progress, 3);
        camera.position.lerp(anim.endPos, ease * 0.28 + 0.08);
        controls.target.lerp(anim.endTarget, ease * 0.28 + 0.08);
        if (anim.progress >= 1) {
          camera.position.copy(anim.endPos);
          controls.target.copy(anim.endTarget);
          targetAnimRef.current = null;
        }
      }

      if (!pausedRef.current) {
        elapsed += rawDt;
        hooks.onFrame?.(rawDt, elapsed);
      }

      controls.update();
      renderer.render(scene, camera);

      // Adaptive pixel-ratio monitor: evaluate average fps over each ~2s window.
      fpsWindowFrames += 1;
      const windowElapsed = now - fpsWindowStart;
      if (windowElapsed >= 2000) {
        const avgFps = (fpsWindowFrames * 1000) / windowElapsed;
        if (avgFps < 45 && prStepIdx < prSteps.length) {
          applyPixelRatio(prSteps[prStepIdx]);
          prStepIdx += 1;
        }
        fpsWindowStart = now;
        fpsWindowFrames = 0;
      }

      labelController?.update(scene, camera, prevWidth, prevHeight, rawDt, {
        showLabels: showLabelsRef.current,
        theme: themeRef.current,
      });
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      labelController?.dispose();
      resizeObserver.disconnect();
      window.removeEventListener('orientationchange', onOrientationChange);
      domEl.removeEventListener('pointerdown', onPointerDownDual, true);
      window.removeEventListener('pointermove', onPointerMoveDual);
      window.removeEventListener('pointerup', onPointerUpDual);
      window.removeEventListener('pointercancel', onPointerCancelDual);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('selectstart', onWindowGuardWhileDragging);
      window.removeEventListener('dragstart', onWindowGuardWhileDragging);
      domEl.removeEventListener('dblclick', onDblClick);
      domEl.removeEventListener('gesturestart', onPreventNative);
      container.removeEventListener('contextmenu', onPreventNative);
      container.removeEventListener('selectstart', onPreventNative);
      container.removeEventListener('dragstart', onPreventNative);
      setStageDragging(false);
      controls.removeEventListener('start', onControlStart);
      hooks.onCleanup?.();
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webglOk]);

  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(THEME_BG[theme]);
    }
  }, [theme]);

  useEffect(() => {
    if (!cameraPreset || !cameraRef.current || !controlsRef.current || !containerRef.current) return;
    const w = Math.max(100, containerRef.current.clientWidth);
    const h = Math.max(100, containerRef.current.clientHeight);
    const fit = computeResponsiveCamera(cameraPreset, w, h);
    cameraRef.current.fov = fit.fov;
    cameraRef.current.updateProjectionMatrix();
    targetAnimRef.current = {
      endPos: fit.pos,
      endTarget: fit.target,
      progress: 0,
    };
  }, [cameraPreset, cameraTrigger]);

  if (!webglOk) {
    return (
      <div className={`em-viewport-fallback ${className}`} role="region" aria-label={ariaLabel}>
        <div className="em-fallback-banner">此裝置未啟用 WebGL，已自動切換為 2D 互動模式</div>
        {fallback2D}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`em-three-viewport ${className}`}
      role="region"
      aria-label={ariaLabel}
    >
      <svg
        ref={leaderSvgRef}
        className="em-label-leader-svg"
        aria-hidden="true"
      />
      <div
        ref={labelLayerRef}
        className="em-label-overlay"
        aria-hidden="true"
      />
    </div>
  );
};
