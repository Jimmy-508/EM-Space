import React from 'react';
import { PHYSICS_COLORS } from '../physics/constants';

export interface Coil2DSegment {
  d: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  midX: number;
  midY: number;
  /** Angle in SVG degrees (+X = 0°, +Y down = +90°, -Y up = -90°) pointing from bottom->top along front wire */
  upAngleDeg: number;
}

export interface ContinuousCoil2DGeometry {
  leadLeft: { x: number; y: number };
  leadRight: { x: number; y: number };
  tubeLeft: number;
  tubeRight: number;
  frontSegments: Coil2DSegment[];
  backSegments: Coil2DSegment[];
}

/**
 * Computes a single continuous helical coil path projected into 2D side view:
 * - Each turn k starts at bottom (x_k, botY), travels UP across the FRONT (solid line)
 *   to top (x_k + pitch/2, topY), then travels DOWN behind the BACK (dashed line)
 *   to bottom (x_k + pitch, botY) which connects seamlessly to turn k+1.
 * - Matches `generateCoilHelixPoints()` in `src/physics/solenoid.ts` chirality:
 *   current entering Left lead (+1) flows UP the front face (=> Left end = N, Right end = S).
 */
export function buildContinuousCoil2DPaths(params: {
  centerX: number;
  spanWidth: number;
  midY: number;
  halfH: number;
  turns: number;
}): ContinuousCoil2DGeometry {
  const turns = Math.max(1, Math.round(params.turns));
  const { centerX, midY, halfH } = params;
  // Single turn uses a clean circular-helix aspect width so front solid + back dashed loop is unmistakable
  const effectiveSpan =
    turns === 1 ? Math.min(params.spanWidth, halfH * 1.1) : params.spanWidth;
  const x0 = centerX - effectiveSpan / 2;
  const xN = centerX + effectiveSpan / 2;
  const pitch = effectiveSpan / turns;
  const topY = midY - halfH;
  const botY = midY + halfH;

  const frontSegments: Coil2DSegment[] = [];
  const backSegments: Coil2DSegment[] = [];

  for (let k = 0; k < turns; k++) {
    const startX = x0 + k * pitch;
    const topX = startX + pitch * 0.5;
    const endX = startX + pitch;

    // Gentle S-curve bow matching cylindrical perspective of a real helix
    const bow = Math.min(pitch * 0.14, 10);
    const fC1x = startX + bow;
    const fC1y = midY + halfH * 0.42;
    const fC2x = topX - bow;
    const fC2y = midY - halfH * 0.42;
    const fMidX = (startX + topX) * 0.5;
    const upAngleDeg = (Math.atan2(topY - botY, topX - startX) * 180) / Math.PI;

    frontSegments.push({
      d: `M ${startX.toFixed(2)} ${botY.toFixed(2)} C ${fC1x.toFixed(2)} ${fC1y.toFixed(2)}, ${fC2x.toFixed(2)} ${fC2y.toFixed(2)}, ${topX.toFixed(2)} ${topY.toFixed(2)}`,
      startX,
      startY: botY,
      endX: topX,
      endY: topY,
      midX: fMidX,
      midY,
      upAngleDeg,
    });

    const bC1x = topX + bow;
    const bC1y = midY - halfH * 0.42;
    const bC2x = endX - bow;
    const bC2y = midY + halfH * 0.42;
    const bMidX = (topX + endX) * 0.5;
    const downAngleDeg = (Math.atan2(botY - topY, endX - topX) * 180) / Math.PI;

    backSegments.push({
      d: `M ${topX.toFixed(2)} ${topY.toFixed(2)} C ${bC1x.toFixed(2)} ${bC1y.toFixed(2)}, ${bC2x.toFixed(2)} ${bC2y.toFixed(2)}, ${endX.toFixed(2)} ${botY.toFixed(2)}`,
      startX: topX,
      startY: topY,
      endX,
      endY: botY,
      midX: bMidX,
      midY,
      upAngleDeg: downAngleDeg,
    });
  }

  return {
    leadLeft: { x: x0, y: botY },
    leadRight: { x: xN, y: botY },
    tubeLeft: x0 - 10,
    tubeRight: xN + 10,
    frontSegments,
    backSegments,
  };
}

interface CoilBackLayerProps {
  geo: ContinuousCoil2DGeometry;
  strokeColor?: string;
  strokeWidth?: number;
}

/** Back half-turns drawn as clear dashed curves connecting each turn's top to the next turn's bottom. */
export const CoilBackLayer: React.FC<CoilBackLayerProps> = ({
  geo,
  strokeColor = PHYSICS_COLORS.copper,
  strokeWidth = 3.2,
}) => (
  <g fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray="5 4" strokeLinecap="round" opacity={0.72}>
    {geo.backSegments.map((seg, i) => (
      <path key={`back-${i}`} d={seg.d} />
    ))}
  </g>
);

interface CoilFrontLayerProps {
  geo: ContinuousCoil2DGeometry;
  strokeColor?: string;
  strokeWidth?: number;
  /** 'up' | 'down' | 'none' — renders detached directional arrowheads along front wires */
  currentDir: 'up' | 'down' | 'none';
  arrowColor?: string;
  /** Optional vertical shift (px) for arrowheads so they never overlap a magnet inside the coil */
  arrowOffsetY?: number;
  /** Maximum number of arrowheads to show evenly across front turns (prevents clutter on dense turns) */
  maxArrows?: number;
}

/** Front half-turns drawn as solid curves with crisp tangent-aligned directional arrows. */
export const CoilFrontLayer: React.FC<CoilFrontLayerProps> = ({
  geo,
  strokeColor = PHYSICS_COLORS.current,
  strokeWidth = 4.4,
  currentDir,
  arrowColor = '#FEF08A',
  arrowOffsetY = 0,
  maxArrows = 6,
}) => {
  const n = geo.frontSegments.length;
  const arrowIndices = new Set<number>();
  if (currentDir !== 'none') {
    if (n <= maxArrows) {
      for (let i = 0; i < n; i++) arrowIndices.add(i);
    } else {
      for (let k = 0; k < maxArrows; k++) {
        arrowIndices.add(Math.round((k / (maxArrows - 1)) * (n - 1)));
      }
    }
  }

  return (
    <g>
      <g fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeLinecap="round">
        {geo.frontSegments.map((seg, i) => (
          <path key={`front-${i}`} d={seg.d} />
        ))}
      </g>
      {currentDir !== 'none' &&
        geo.frontSegments.map((seg, i) => {
          if (!arrowIndices.has(i)) return null;
          const rotDeg = currentDir === 'up' ? seg.upAngleDeg : seg.upAngleDeg + 180;
          // Shift slightly along wire slope when arrowOffsetY is non-zero
          const dy = arrowOffsetY;
          const segDy = seg.endY - seg.startY;
          const slopeDx = Math.abs(segDy) > 1e-3 ? ((seg.endX - seg.startX) / segDy) * dy : 0;
          // Slight perpendicular offset (+10px right of wire center) so arrow is cleanly readable and never looks like a bead
          const rad = (seg.upAngleDeg * Math.PI) / 180;
          const nx = -Math.sin(rad) * 10;
          const ny = Math.cos(rad) * 10;
          return (
            <g
              key={`arr-${i}`}
              transform={`translate(${(seg.midX + slopeDx + nx).toFixed(1)},${(seg.midY + dy + ny).toFixed(1)}) rotate(${rotDeg.toFixed(1)})`}
            >
              <line x1={-8} y1={0} x2={4} y2={0} stroke={arrowColor} strokeWidth={2.4} strokeLinecap="round" />
              <polygon points="10,0 1,-5 1,5" fill={arrowColor} />
            </g>
          );
        })}
    </g>
  );
};
