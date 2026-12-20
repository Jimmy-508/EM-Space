import * as THREE from 'three';

/**
 * Unified 3D Smart Label & Dynamic Screen-Space Avoidance Engine
 *
 * Visual Hierarchy: Direction Arrows > Core Teaching Apparatus > Auxiliary Labels.
 * - Fixed screen-space typography bounds (never balloons when zoomed in).
 * - Avoids arrow tips, GLB right-hand fingers/palm, coils, compasses, commutators, UI bars, and other labels.
 * - Uses smooth exponential interpolation + hysteresis to avoid jitter during 3D orbiting.
 * - Draws delicate thin leader lines whenever a label shifts away from its 3D anchor.
 */

export type LabelCategory = 'essential' | 'vector' | 'aux';

export interface SmartLabelSpec {
  id: string;
  text: string;
  shortText?: string;
  category: LabelCategory;
  priority: number;
  color: string;
  bgColor: string;
  borderColor: string;
  minOffsetPx: number;
  preferAngleRad?: number;
}

export interface KeepOutSpec {
  radiusPx: number;
  weight?: number;
}

export interface LabelAnchorUserData {
  __emLabel: SmartLabelSpec;
}

export interface ObstacleUserData {
  __emObstacle: KeepOutSpec;
}

let labelSeq = 0;

/**
 * Attaches a screen-space managed smart label anchor to the Three.js scene graph.
 * Moves automatically with any parent Object3D (magnets, hands, rotors, coils).
 */
export function createSmartLabelAnchor(
  text: string,
  options: {
    shortText?: string;
    category?: LabelCategory;
    priority?: number;
    color?: string;
    bgColor?: string;
    borderColor?: string;
    minOffsetPx?: number;
    preferAngleRad?: number;
  } = {}
): THREE.Object3D {
  const category = options.category ?? 'aux';
  const defaultPriority = category === 'essential' ? 100 : category === 'vector' ? 75 : 45;
  const anchor = new THREE.Object3D();
  anchor.userData.__emLabel = {
    id: `lbl_${++labelSeq}`,
    text,
    shortText: options.shortText,
    category,
    priority: options.priority ?? defaultPriority,
    color: options.color ?? '#F8FAFC',
    bgColor: options.bgColor ?? 'rgba(15, 23, 42, 0.9)',
    borderColor: options.borderColor ?? 'rgba(148, 163, 184, 0.4)',
    minOffsetPx: options.minOffsetPx ?? (category === 'essential' ? 18 : 30),
    preferAngleRad: options.preferAngleRad,
  } satisfies SmartLabelSpec;
  return anchor;
}

/**
 * Registers an invisible 3D keep-out point (e.g. arrow tip, finger, palm, commutator, compass)
 * so smart labels actively steer away from critical teaching geometry.
 */
export function createKeepOutAnchor(radiusPx = 28, weight = 1.0): THREE.Object3D {
  const obj = new THREE.Object3D();
  obj.userData.__emObstacle = { radiusPx, weight } satisfies KeepOutSpec;
  return obj;
}

interface ProjectedObstacle {
  x: number;
  y: number;
  r: number;
  w: number;
}

interface PlacedRect {
  x: number; // center X
  y: number; // center Y
  hw: number;
  hh: number;
}

interface SmoothTrack {
  x: number;
  y: number;
  visible: boolean;
  el: HTMLDivElement;
  line: SVGLineElement;
  dot: SVGCircleElement;
}

const CANDIDATE_ANGLES = [
  -Math.PI / 2,      // top
  -Math.PI / 4,      // top-right
  0,                 // right
  Math.PI / 4,       // bottom-right
  Math.PI / 2,       // bottom
  (3 * Math.PI) / 4, // bottom-left
  Math.PI,           // left
  (-3 * Math.PI) / 4,// top-left
];

function rectOverlapArea(a: PlacedRect, b: PlacedRect, pad = 6): number {
  const ox = Math.max(0, a.hw + b.hw + pad - Math.abs(a.x - b.x));
  const oy = Math.max(0, a.hh + b.hh + pad - Math.abs(a.y - b.y));
  return ox * oy;
}

function rectCirclePenalty(rect: PlacedRect, obs: ProjectedObstacle): number {
  const dx = Math.max(0, Math.abs(obs.x - rect.x) - rect.hw);
  const dy = Math.max(0, Math.abs(obs.y - rect.y) - rect.hh);
  const dist = Math.hypot(dx, dy);
  if (dist >= obs.r) return 0;
  const pen = (obs.r - dist) / Math.max(1, obs.r);
  return pen * pen * 6000 * obs.w;
}

function estimatePillSize(text: string, isCompact: boolean): { w: number; h: number } {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    units += text.charCodeAt(i) > 255 ? 1.0 : 0.58;
  }
  const charPx = isCompact ? 11.2 : 12.6;
  const h = isCompact ? 22 : 25;
  const w = Math.max(26, Math.ceil(units * charPx + (isCompact ? 14 : 18)));
  return { w, h };
}

/**
 * Per-viewport controller that projects, resolves collisions, smooths, and renders
 * all Smart Labels + thin SVG leader lines directly via DOM refs (zero React re-renders per frame).
 */
export class SmartLabelController {
  private layerEl: HTMLDivElement;
  private svgEl: SVGSVGElement;
  private tracks = new Map<string, SmoothTrack>();
  private worldPos = new THREE.Vector3();
  private ndcPos = new THREE.Vector3();

  constructor(layerEl: HTMLDivElement, svgEl: SVGSVGElement) {
    this.layerEl = layerEl;
    this.svgEl = svgEl;
  }

  private getOrCreateTrack(spec: SmartLabelSpec, isLight: boolean): SmoothTrack {
    let tr = this.tracks.get(spec.id);
    if (!tr) {
      const el = document.createElement('div');
      el.className = 'em-smart-label';
      el.style.position = 'absolute';
      el.style.left = '0';
      el.style.top = '0';
      el.style.pointerEvents = 'none';
      el.style.userSelect = 'none';
      const webkitStyle = el.style as CSSStyleDeclaration & {
        webkitUserSelect?: string;
        webkitTouchCallout?: string;
      };
      webkitStyle.webkitUserSelect = 'none';
      webkitStyle.webkitTouchCallout = 'none';
      el.style.whiteSpace = 'nowrap';
      el.style.fontWeight = '700';
      el.style.borderRadius = '6px';
      el.style.borderStyle = 'solid';
      el.style.borderWidth = '1.25px';
      el.style.willChange = 'transform, opacity';
      el.style.transition = 'opacity 0.14s ease';
      el.textContent = spec.text;
      this.layerEl.appendChild(el);

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('stroke-width', '1.25');
      line.setAttribute('stroke-linecap', 'round');
      this.svgEl.appendChild(line);

      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', '2.6');
      this.svgEl.appendChild(dot);

      tr = { x: 0, y: 0, visible: false, el, line, dot };
      this.tracks.set(spec.id, tr);
    }

    // Apply theme-legible contrast styling
    tr.el.style.color = spec.color;
    tr.el.style.backgroundColor = isLight && spec.bgColor.includes('15, 23, 42')
      ? 'rgba(15, 23, 42, 0.90)'
      : spec.bgColor;
    tr.el.style.borderColor = spec.borderColor;
    tr.line.setAttribute('stroke', spec.borderColor);
    tr.dot.setAttribute('fill', spec.borderColor);
    return tr;
  }

  public update(
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    dtSec: number,
    options: { showLabels: boolean; theme: 'cosmic' | 'dark' | 'light' }
  ): void {
    const isLight = options.theme === 'light';
    const isCompact = width < 560;
    const seenIds = new Set<string>();

    // Safe viewport margins avoiding top legend chips, camera buttons, and bottom status pill
    const safeTop = width < 640 ? 74 : 50;
    const safeBottom = height - 48;
    const safeLeft = 10;
    const safeRight = width - 12;

    // 1. Collect all visible obstacles & label anchors from the live scene graph
    const obstacles: ProjectedObstacle[] = [];
    const anchors: {
      spec: SmartLabelSpec;
      ax: number;
      ay: number;
      depth: number;
    }[] = [];

    scene.updateMatrixWorld(false);

    scene.traverseVisible((obj) => {
      const obs = obj.userData.__emObstacle as KeepOutSpec | undefined;
      if (obs) {
        obj.getWorldPosition(this.worldPos);
        this.ndcPos.copy(this.worldPos).project(camera);
        if (this.ndcPos.z >= -1 && this.ndcPos.z <= 1) {
          const ox = (this.ndcPos.x * 0.5 + 0.5) * width;
          const oy = (-this.ndcPos.y * 0.5 + 0.5) * height;
          if (ox >= -80 && ox <= width + 80 && oy >= -80 && oy <= height + 80) {
            obstacles.push({
              x: ox,
              y: oy,
              r: obs.radiusPx * (isCompact ? 0.85 : 1.0),
              w: obs.weight ?? 1.0,
            });
          }
        }
      }

      const spec = obj.userData.__emLabel as SmartLabelSpec | undefined;
      if (spec) {
        // When global "顯示標籤" is OFF, hide floating aux/vector labels while preserving essential polarity/cardinal symbols
        if (!options.showLabels && spec.category !== 'essential') {
          return;
        }
        obj.getWorldPosition(this.worldPos);
        this.ndcPos.copy(this.worldPos).project(camera);
        if (this.ndcPos.z >= -1 && this.ndcPos.z <= 1) {
          const ax = (this.ndcPos.x * 0.5 + 0.5) * width;
          const ay = (-this.ndcPos.y * 0.5 + 0.5) * height;
          if (ax >= -40 && ax <= width + 40 && ay >= -40 && ay <= height + 40) {
            anchors.push({ spec, ax, ay, depth: this.ndcPos.z });
          }
        }
      }
    });

    // Sort highest priority first (essential > vector > aux), then front-to-back
    anchors.sort((a, b) => b.spec.priority - a.spec.priority || a.depth - b.depth);

    const placedRects: PlacedRect[] = [];
    const smoothAlpha = 1 - Math.exp(-Math.min(0.05, Math.max(0.004, dtSec)) * 13);

    for (const item of anchors) {
      const { spec, ax, ay } = item;
      seenIds.add(spec.id);
      const tr = this.getOrCreateTrack(spec, isCompact && isLight ? true : isLight);

      let displayText = spec.text;
      if (isCompact && spec.shortText && anchors.length >= 6) {
        displayText = spec.shortText;
      }
      if (tr.el.textContent !== displayText) {
        tr.el.textContent = displayText;
      }
      tr.el.style.fontSize = isCompact ? '11.5px' : '12.5px';
      tr.el.style.padding = isCompact ? '2px 6px' : '3px 8px';

      const est = estimatePillSize(displayText, isCompact);
      let w = Math.max(est.w, tr.el.offsetWidth || 0);
      let h = Math.max(est.h, tr.el.offsetHeight || 0);

      const hw = w / 2;
      const hh = h / 2;

      // Essential single-letter badges (N, S, +, -) can sit close to anchor; vector/aux step cleanly outward
      const baseDist = spec.minOffsetPx * (isCompact ? 0.82 : 1.0);
      const distTiers =
        spec.category === 'essential' ? [0, baseDist, baseDist * 1.7] : [baseDist, baseDist * 1.65, baseDist * 2.35];

      let bestX = ax;
      let bestY = ay;
      let bestCost = Number.POSITIVE_INFINITY;

      const evaluateCandidate = (cx: number, cy: number, distPenalty: number) => {
        // Strictly clamp inside safe viewport bounds (never clipped, never over top/bottom UI!)
        const clampedX = Math.max(safeLeft + hw, Math.min(safeRight - hw, cx));
        const clampedY = Math.max(safeTop + hh, Math.min(safeBottom - hh, cy));
        const clampShift = Math.hypot(clampedX - cx, clampedY - cy);

        const rect: PlacedRect = { x: clampedX, y: clampedY, hw, hh };
        let cost = distPenalty + clampShift * 28;

        // Avoid all arrow tips, GLB hands, coils, commutators
        for (let i = 0; i < obstacles.length; i++) {
          cost += rectCirclePenalty(rect, obstacles[i]);
        }

        // Strongly avoid any already-placed higher-priority label
        for (let i = 0; i < placedRects.length; i++) {
          const area = rectOverlapArea(rect, placedRects[i], 7);
          if (area > 0) cost += 12000 + area * 18;
        }

        // Hysteresis continuity bias toward previous frame position to prevent flickering while orbiting
        if (tr.visible) {
          cost += Math.hypot(clampedX - tr.x, clampedY - tr.y) * 1.35;
        }

        if (cost < bestCost) {
          bestCost = cost;
          bestX = clampedX;
          bestY = clampedY;
        }
      };

      for (let t = 0; t < distTiers.length; t++) {
        const d = distTiers[t];
        if (d === 0) {
          evaluateCandidate(ax, ay, 0);
          continue;
        }
        for (let k = 0; k < CANDIDATE_ANGLES.length; k++) {
          const ang = CANDIDATE_ANGLES[k];
          const preferBonus =
            spec.preferAngleRad !== undefined
              ? Math.abs(Math.atan2(Math.sin(ang - spec.preferAngleRad), Math.cos(ang - spec.preferAngleRad))) * 14
              : 0;
          evaluateCandidate(
            ax + Math.cos(ang) * (d + hw * 0.55),
            ay + Math.sin(ang) * (d + hh * 0.65),
            t * 55 + preferBonus
          );
        }
      }

      // If screen is extremely tight and a low-priority aux label still heavily collides, shorten or hide gracefully
      if (bestCost > 13000 && spec.category === 'aux') {
        if (spec.shortText && displayText !== spec.shortText) {
          displayText = spec.shortText;
          ({ w, h } = estimatePillSize(displayText, isCompact));
        } else {
          tr.el.style.opacity = '0';
          tr.line.setAttribute('opacity', '0');
          tr.dot.setAttribute('opacity', '0');
          tr.visible = false;
          continue;
        }
      }

      placedRects.push({ x: bestX, y: bestY, hw: w / 2, hh: h / 2 });

      // Smooth temporal interpolation (snap on first appearance, smooth thereafter)
      if (!tr.visible) {
        tr.x = bestX;
        tr.y = bestY;
        tr.visible = true;
      } else {
        tr.x += (bestX - tr.x) * smoothAlpha;
        tr.y += (bestY - tr.y) * smoothAlpha;
      }

      if (tr.el.textContent !== displayText) {
        tr.el.textContent = displayText;
      }
      tr.el.style.fontSize = isCompact ? '11.5px' : '12.5px';
      tr.el.style.padding = isCompact ? '2px 6px' : '3px 8px';
      tr.el.style.opacity = '1';
      tr.el.style.transform = `translate3d(${(tr.x - w / 2).toFixed(1)}px, ${(tr.y - h / 2).toFixed(1)}px, 0)`;

      // Draw crisp thin leader line when label is offset from its 3D anchor
      const distFromAnchor = Math.hypot(tr.x - ax, tr.y - ay);
      if (distFromAnchor > Math.max(w, h) * 0.45 + 10) {
        // Connect from anchor to nearest point on pill box edge
        const dx = tr.x - ax;
        const dy = tr.y - ay;
        const scaleEdge = Math.min(
          Math.abs(dx) > 1e-3 ? (w / 2) / Math.abs(dx) : 1,
          Math.abs(dy) > 1e-3 ? (h / 2) / Math.abs(dy) : 1
        );
        const ex = tr.x - dx * scaleEdge;
        const ey = tr.y - dy * scaleEdge;

        tr.line.setAttribute('x1', ax.toFixed(1));
        tr.line.setAttribute('y1', ay.toFixed(1));
        tr.line.setAttribute('x2', ex.toFixed(1));
        tr.line.setAttribute('y2', ey.toFixed(1));
        tr.line.setAttribute('opacity', '0.62');

        tr.dot.setAttribute('cx', ax.toFixed(1));
        tr.dot.setAttribute('cy', ay.toFixed(1));
        tr.dot.setAttribute('opacity', '0.78');
      } else {
        tr.line.setAttribute('opacity', '0');
        tr.dot.setAttribute('opacity', '0');
      }
    }

    // Remove stale DOM nodes for labels no longer present in the scene
    for (const [id, tr] of this.tracks.entries()) {
      if (!seenIds.has(id)) {
        tr.el.remove();
        tr.line.remove();
        tr.dot.remove();
        this.tracks.delete(id);
      }
    }
  }

  public dispose(): void {
    for (const tr of this.tracks.values()) {
      tr.el.remove();
      tr.line.remove();
      tr.dot.remove();
    }
    this.tracks.clear();
  }
}
