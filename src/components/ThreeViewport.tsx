import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { disposeObject3D, isWebGLAvailable } from '../three/webgl';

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

export const ThreeViewport: React.FC<ThreeViewportProps> = ({
  theme,
  paused = false,
  cameraPreset,
  cameraTrigger = 0,
  onInit,
  fallback2D,
  ariaLabel = '3D 互動電磁模型',
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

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

    const computeResponsiveFov = (w: number, h: number) => {
      const aspect = w / Math.max(1, h);
      return aspect < 1.15 ? Math.min(64, 42 / Math.max(0.68, aspect / 1.15)) : 42;
    };

    const camera = new THREE.PerspectiveCamera(computeResponsiveFov(width, height), width / height, 0.1, 120);
    const initPos = cameraPreset?.position ?? [0, 3.2, 7.6];
    camera.position.set(initPos[0], initPos[1], initPos[2]);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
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
    controls.maxDistance = 22;
    if (cameraPreset?.target) {
      controls.target.set(...cameraPreset.target);
    }
    controls.update();
    controlsRef.current = controls;

    // Support simultaneous Left + Right mouse button drag (滑鼠雙鍵平移模型)
    let dualPanActive = false;
    let lastPanX = 0;
    let lastPanY = 0;
    const panOffset = new THREE.Vector3();
    const panXAxis = new THREE.Vector3();
    const panYAxis = new THREE.Vector3();

    const domEl = renderer.domElement;
    const onPointerDownDual = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.buttons === 3) {
        dualPanActive = true;
        lastPanX = e.clientX;
        lastPanY = e.clientY;
        controls.enableRotate = false;
        targetAnimRef.current = null;
      }
    };
    const onPointerMoveDual = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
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
        const worldPerPixel = (2 * targetDist * Math.tan(halfFovRad)) / Math.max(1, domEl.clientHeight);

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
      if (dualPanActive && (e.buttons & 3) !== 3) {
        dualPanActive = false;
        controls.enableRotate = true;
      }
    };
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    domEl.addEventListener('pointerdown', onPointerDownDual, true);
    window.addEventListener('pointermove', onPointerMoveDual);
    window.addEventListener('pointerup', onPointerUpDual);
    domEl.addEventListener('contextmenu', onContextMenu);

    // Cancel camera preset tween when user manually orbits
    const onControlStart = () => {
      targetAnimRef.current = null;
    };
    controls.addEventListener('start', onControlStart);

    // Balanced scientific lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.72);
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.45);
    const dir1 = new THREE.DirectionalLight(0xffffff, 0.95);
    dir1.position.set(6, 10, 8);
    const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.42);
    dir2.position.set(-7, -4, -6);
    scene.add(ambient, hemi, dir1, dir2);

    const hooks = onInit({ scene, camera, controls, renderer }) || {};

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(100, Math.floor(entry.contentRect.width));
        const h = Math.max(100, Math.floor(entry.contentRect.height));
        camera.fov = computeResponsiveFov(w, h);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const rawDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      // Smooth camera preset transition
      if (targetAnimRef.current) {
        const anim = targetAnimRef.current;
        anim.progress = Math.min(1, anim.progress + rawDt * 3.2);
        const ease = 1 - Math.pow(1 - anim.progress, 3);
        camera.position.lerp(anim.endPos, ease * 0.25 + 0.08);
        controls.target.lerp(anim.endTarget, ease * 0.25 + 0.08);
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
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      domEl.removeEventListener('pointerdown', onPointerDownDual, true);
      window.removeEventListener('pointermove', onPointerMoveDual);
      window.removeEventListener('pointerup', onPointerUpDual);
      domEl.removeEventListener('contextmenu', onContextMenu);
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

  // Update background smoothly on theme change without recreating renderer
  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(THEME_BG[theme]);
    }
  }, [theme]);

  // Apply camera preset transitions
  useEffect(() => {
    if (!cameraPreset || !cameraRef.current || !controlsRef.current) return;
    targetAnimRef.current = {
      endPos: new THREE.Vector3(...cameraPreset.position),
      endTarget: new THREE.Vector3(...(cameraPreset.target ?? [0, 0, 0])),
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
    />
  );
};
