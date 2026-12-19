export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const VEC_ZERO: Vec3 = { x: 0, y: 0, z: 0 };
export const VEC_X: Vec3 = { x: 1, y: 0, z: 0 };
export const VEC_Y: Vec3 = { x: 0, y: 1, z: 0 };
export const VEC_Z: Vec3 = { x: 0, y: 0, z: 1 };

export function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function negate(v: Vec3): Vec3 {
  return { x: -v.x, y: -v.y, z: -v.z };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function lengthSq(v: Vec3): number {
  return v.x * v.x + v.y * v.y + v.z * v.z;
}

export function length(v: Vec3): number {
  return Math.sqrt(lengthSq(v));
}

export function normalize(v: Vec3): Vec3 {
  const len = length(v);
  if (len < 1e-10) return { x: 0, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function angleBetweenDeg(a: Vec3, b: Vec3): number {
  const la = length(a);
  const lb = length(b);
  if (la < 1e-10 || lb < 1e-10) return 0;
  const c = Math.max(-1, Math.min(1, dot(a, b) / (la * lb)));
  return (Math.acos(c) * 180) / Math.PI;
}

export function rotateAroundAxis(v: Vec3, axis: Vec3, angleRad: number): Vec3 {
  const u = normalize(axis);
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const uCrossV = cross(u, v);
  const uDotV = dot(u, v);
  return {
    x: v.x * cosA + uCrossV.x * sinA + u.x * uDotV * (1 - cosA),
    y: v.y * cosA + uCrossV.y * sinA + u.y * uDotV * (1 - cosA),
    z: v.z * cosA + uCrossV.z * sinA + u.z * uDotV * (1 - cosA),
  };
}

/** Determinant of 3x3 matrix whose columns are (c1, c2, c3). +1 for right-handed orthonormal basis. */
export function determinant3x3(c1: Vec3, c2: Vec3, c3: Vec3): number {
  return dot(c1, cross(c2, c3));
}

export type CardinalDir = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';

export const CARDINAL_VECTORS: Record<CardinalDir, Vec3> = {
  '+x': { x: 1, y: 0, z: 0 },
  '-x': { x: -1, y: 0, z: 0 },
  '+y': { x: 0, y: 1, z: 0 },
  '-y': { x: 0, y: -1, z: 0 },
  '+z': { x: 0, y: 0, z: 1 },
  '-z': { x: 0, y: 0, z: -1 },
};

export const CARDINAL_LABELS_ZH: Record<CardinalDir, string> = {
  '+x': '向右（→）',
  '-x': '向左（←）',
  '+y': '向上（↑）',
  '-y': '向下（↓）',
  '+z': '射出紙面（⊙）',
  '-z': '射入紙面（⊗）',
};

export const CARDINAL_SHORT_ZH: Record<CardinalDir, string> = {
  '+x': '向右',
  '-x': '向左',
  '+y': '向上',
  '-y': '向下',
  '+z': '出紙面 ⊙',
  '-z': '入紙面 ⊗',
};

export function vectorToCardinal(v: Vec3): CardinalDir | null {
  const n = normalize(v);
  if (length(n) < 0.5) return null;
  let best: CardinalDir | null = null;
  let bestDot = 0.9;
  for (const key of Object.keys(CARDINAL_VECTORS) as CardinalDir[]) {
    const d = dot(n, CARDINAL_VECTORS[key]);
    if (d > bestDot) {
      bestDot = d;
      best = key;
    }
  }
  return best;
}
