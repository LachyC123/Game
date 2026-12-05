// Pure geometry shared by planners, builders and structural tests.
import { Noise } from '../core/rng';
import { clamp, smoothstep } from '../core/math';

// ------------------------------------------------------------------- bell
// Local frame: origin at mouth centre, floor level. +x = out of the mouth. Axis at y = AX.
export const BELL_AX = 2.4;
export const BELL_LEN = 16.8;
const OUT: [number, number][] = [
  [-16.8, 0], [-16.65, 2.4], [-16.35, 3.5], [-16.0, 4.15], [-15.2, 4.45], [-13.15, 4.5], [-12.9, 4.78], [-10.0, 4.82],
  [-8.65, 4.88], [-8.4, 5.22], [-6.0, 5.32], [-4.0, 5.72], [-2.5, 6.3], [-1.2, 6.98], [-0.4, 7.42], [0.05, 7.62],
];
export const BELL_THICK = 0.5;
export const BELL_LIP_R = 7.25, BELL_LIP_MINOR = 0.72;

export function bellOuterR(lx: number): number {
  if (lx <= OUT[0][0] || lx > 0.05) return -1;
  for (let i = 1; i < OUT.length; i++) {
    if (lx <= OUT[i][0]) {
      const [x0, r0] = OUT[i - 1], [x1, r1] = OUT[i];
      const t = (lx - x0) / (x1 - x0);
      return r0 + (r1 - r0) * t;
    }
  }
  return OUT[OUT.length - 1][1];
}
export function bellInnerR(lx: number): number {
  if (lx < -16.25 || lx > 0.05) return -1;
  const o = bellOuterR(lx);
  if (lx < -15.6) return Math.max(0, o - BELL_THICK - (lx + 15.6) * -1.6);
  return o - BELL_THICK;
}
export const BELL_OUTER_PROFILE = OUT;

/** Interior earth floor height (local) along the axis. */
export function bellFloorY(lx: number): number {
  const t = clamp(-lx / 13, 0, 1);
  return Math.pow(t, 1.25) * 3.1 + smoothstep(-13, -16, lx) * 1.1;
}
/** Crack runs along the top from the lip back to here (local x). */
export const BELL_CRACK_END = -9.2;
export function bellCrackPhi(lx: number) { return 0.08 * Math.sin(lx * 1.7) + 0.03 * Math.sin(lx * 5.1); }
export const BELL_HOLE = { x: -11.6, w: 1.7, phiW: 0.26 }; // ladder hole in the upper shell
export const LOFT = { x0: -17.4, x1: -8.6, z0: -2.7, z1: 2.7, floor: 7.45, wall: 2.35 };

/** Topmost outer shell height above local (lx,lz), or -Infinity if the column misses the shell. */
export function bellOuterTop(lx: number, lz: number): number {
  if (lx > 0.8) return -Infinity;
  const r = lx > -0.2 ? BELL_LIP_R + BELL_LIP_MINOR : bellOuterR(lx);
  if (r <= 0 || Math.abs(lz) >= r) return -Infinity;
  return BELL_AX + Math.sqrt(r * r - lz * lz);
}
export function bellInnerTop(lx: number, lz: number): number {
  const r = bellInnerR(lx);
  if (r <= 0 || Math.abs(lz) >= r) return -Infinity;
  return BELL_AX + Math.sqrt(r * r - lz * lz);
}

// ------------------------------------------------------------------- caves
export interface V3 { x: number; y: number; z: number }
export type CavePrim =
  | { t: 'tunnel'; a: V3; b: V3; r: number; ry?: number; floor?: [number, number] }
  | { t: 'room'; c: V3; rx: number; ry: number; rz: number; floor: number }
  | { t: 'shaft'; c: V3; r: number; top: number; bottom: number }
  | { t: 'slot'; c: V3; hx: number; hz: number; rot: number; bottom: number; top: number };

export interface CaveDef {
  id: string;
  prims: CavePrim[];
  min: V3; max: V3;
  noiseAmp: number;
  seed: number;
  /** promised walkable route (sampled) between entrances */
  route: V3[];
  entrances: { name: string; p: V3 }[];
  /** height of an old flood line stained on the walls */
  floodLine?: number;
}

function sdTunnel(px: number, py: number, pz: number, p: Extract<CavePrim, { t: 'tunnel' }>): number {
  const { a, b, r } = p;
  const ry = p.ry ?? r;
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const pax = px - a.x, pay = py - a.y, paz = pz - a.z;
  const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
  const dx = pax - bax * h, dy = (pay - bay * h) * (r / ry), dz = paz - baz * h;
  let d = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
  const f0 = p.floor ? p.floor[0] : a.y - ry * 0.55, f1 = p.floor ? p.floor[1] : b.y - ry * 0.55;
  const fy = f0 + (f1 - f0) * h;
  d = Math.max(d, fy - py);
  return d;
}

export function caveSdf(def: CaveDef, n: Noise, x: number, y: number, z: number): number {
  let d = 1e9;
  for (const p of def.prims) {
    let v: number;
    if (p.t === 'tunnel') v = sdTunnel(x, y, z, p);
    else if (p.t === 'room') {
      const dx = (x - p.c.x) / p.rx, dy = (y - p.c.y) / p.ry, dz = (z - p.c.z) / p.rz;
      v = (Math.sqrt(dx * dx + dy * dy + dz * dz) - 1) * Math.min(p.rx, p.ry, p.rz);
      v = Math.max(v, p.floor - y);
    } else if (p.t === 'shaft') {
      v = Math.hypot(x - p.c.x, z - p.c.z) - p.r;
      v = Math.max(v, p.bottom - y, y - p.top);
    } else {
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      const lx = (x - p.c.x) * c + (z - p.c.z) * s, lz = -(x - p.c.x) * s + (z - p.c.z) * c;
      v = Math.max(Math.abs(lx) - p.hx, Math.abs(lz) - p.hz, p.bottom - y, y - p.top);
    }
    if (v < d) d = v;
  }
  // rock texture: stronger on walls/ceilings, gentle on floors
  d += n.fbm3(x * 0.21, y * 0.21, z * 0.21, 3) * def.noiseAmp + n.n3(x * 0.8, y * 0.8, z * 0.8) * def.noiseAmp * 0.18;
  return d;
}

/** Points of a helix descending around a vertical axis (for spiral descents). */
export function helix(c: V3, radius: number, top: number, bottom: number, turns: number, startAng: number, steps: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, a = startAng + t * turns * Math.PI * 2;
    out.push({ x: c.x + Math.cos(a) * radius, y: top + (bottom - top) * t, z: c.z + Math.sin(a) * radius });
  }
  return out;
}

/** Axis-aligned bounds of a primitive, grown by a margin: [minX,minY,minZ,maxX,maxY,maxZ]. */
export function primBox(p: CavePrim, m: number): [number, number, number, number, number, number] {
  if (p.t === 'tunnel') { const r = Math.max(p.r, p.ry ?? p.r) + m; return [Math.min(p.a.x, p.b.x) - r, Math.min(p.a.y, p.b.y) - r, Math.min(p.a.z, p.b.z) - r, Math.max(p.a.x, p.b.x) + r, Math.max(p.a.y, p.b.y) + r, Math.max(p.a.z, p.b.z) + r]; }
  if (p.t === 'room') return [p.c.x - p.rx - m, p.c.y - p.ry - m, p.c.z - p.rz - m, p.c.x + p.rx + m, p.c.y + p.ry + m, p.c.z + p.rz + m];
  if (p.t === 'shaft') return [p.c.x - p.r - m, p.bottom - m, p.c.z - p.r - m, p.c.x + p.r + m, p.top + m, p.c.z + p.r + m];
  const R = Math.hypot(p.hx, p.hz) + m;
  return [p.c.x - R, p.bottom - m, p.c.z - R, p.c.x + R, p.top + m, p.c.z + R];
}

/** Underground volumes for the safety net: one box per primitive. */
export function caveVolumes(def: CaveDef, m = 1.5) {
  return def.prims.map(p => { const b = primBox(p, m); return { minX: b[0], minY: b[1], minZ: b[2], maxX: b[3], maxY: b[4], maxZ: b[5] }; });
}
