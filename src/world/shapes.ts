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
  | { t: 'tunnel'; a: V3; b: V3; r: number; ry?: number; floor?: [number, number]; /** keep this much rock under the floor even inside other voids (a ramp ledge) */ ledge?: number }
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
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
  const f0 = p.floor ? p.floor[0] : a.y - ry * 0.55, f1 = p.floor ? p.floor[1] : b.y - ry * 0.55;
  // past either end the floor keeps its slope (within the rounded cap) instead of going flat,
  // so where two legs of different pitch meet there is no step at the edge of a flat disc
  const hr = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), -0.6, 1.6);
  const fy = f0 + (f1 - f0) * hr;
  return Math.max(d + NW, fy - py + NF);
}
// rock texture for the current sample: full on walls and ceilings (NW), gentle on floors (NF),
// so passages stay walkable while their walls stay rough
let NW = 0, NF = 0;

export function caveSdf(def: CaveDef, n: Noise, x: number, y: number, z: number): number {
  let d = 1e9;
  const rough = n.fbm3(x * 0.21, y * 0.21, z * 0.21, 3) * def.noiseAmp, fine = n.n3(x * 0.8, y * 0.8, z * 0.8) * def.noiseAmp * 0.18;
  NW = rough + fine; NF = rough * 0.12 + fine * 0.5;
  for (const p of def.prims) {
    let v: number;
    if (p.t === 'tunnel') v = sdTunnel(x, y, z, p);
    else if (p.t === 'room') {
      const dx = (x - p.c.x) / p.rx, dy = (y - p.c.y) / p.ry, dz = (z - p.c.z) / p.rz;
      v = (Math.sqrt(dx * dx + dy * dy + dz * dz) - 1) * Math.min(p.rx, p.ry, p.rz);
      v = Math.max(v + NW, p.floor - y + NF);
    } else if (p.t === 'shaft') {
      v = Math.hypot(x - p.c.x, z - p.c.z) - p.r;
      v = Math.max(Math.max(v, y - p.top) + NW, p.bottom - y + NF);
    } else {
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      const lx = (x - p.c.x) * c + (z - p.c.z) * s, lz = -(x - p.c.x) * s + (z - p.c.z) * c;
      v = Math.max(Math.max(Math.abs(lx) - p.hx, Math.abs(lz) - p.hz, y - p.top) + NW, p.bottom - y + NF);
    }
    if (v < d) d = v;
  }
  // ramp ledges: rock under a tunnel's floor that survives where the tunnel crosses a room or
  // shaft, so a spiral keeps a walkable shelf around a chamber wall instead of ending in air
  for (const p of def.prims) {
    if (p.t !== 'tunnel' || !p.ledge) continue;
    const bax = p.b.x - p.a.x, baz = p.b.z - p.a.z, L2 = bax * bax + baz * baz;
    const hr = ((x - p.a.x) * bax + (z - p.a.z) * baz) / L2, h = clamp(hr, 0, 1), he = clamp(hr, -0.6, 1.6);
    const ry = p.ry ?? p.r;
    const fy = p.floor ? p.floor[0] + (p.floor[1] - p.floor[0]) * he : p.a.y + (p.b.y - p.a.y) * he - ry * 0.55;
    const keep = Math.max(Math.hypot(x - p.a.x - bax * h, z - p.a.z - baz * h) - p.r * 0.9, y - fy, fy - p.ledge - y);
    d = Math.max(d, -keep);
  }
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

/**
 * Ground over the last legs of a cave passage that runs out to daylight. Wherever the hill is
 * too thin to roof the passage with standing room, the ground over it opens (null) with banks
 * easing down to the passage floor on either side; thick cover stays whole. `tail` are floor points along the passage, ending outside.
 */
export function passageCut(base: (x: number, z: number) => number, tail: V3[]) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const q of tail) { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z); }
  const near = (px: number, pz: number) => {
    let bd = Infinity, fy = 0;
    for (let k = 0; k < tail.length - 1; k++) {
      const a = tail[k], b = tail[k + 1], sx = b.x - a.x, sz = b.z - a.z;
      const t = clamp(((px - a.x) * sx + (pz - a.z) * sz) / (sx * sx + sz * sz), 0, 1);
      const d = Math.hypot(px - a.x - sx * t, pz - a.z - sz * t);
      if (d < bd) { bd = d; fy = a.y + (b.y - a.y) * t; }
    }
    return { d: bd, fy };
  };
  return {
    minX: Math.floor(minX - 4), maxX: Math.ceil(maxX + 4), minZ: Math.floor(minZ - 4), maxZ: Math.ceil(maxZ + 4),
    /** the passage floor under the opening */
    under(px: number, pz: number): number { return near(px, pz).fy; },
    /** 0..1: how much bare rock shows here (the cut and its banks, nowhere else) */
    rock(px: number, pz: number): number {
      const { d, fy } = near(px, pz);
      return base(px, pz) - fy < 4.2 ? 1 - smoothstep(1.5, 4, d) : 0;
    },
    height(px: number, pz: number): number | null {
      const b = base(px, pz);
      const { d, fy } = near(px, pz);
      if (d > 3) return b;
      const cover = b - fy;
      if (cover >= 4.2) return b;
      // over the passage itself the ground opens; the cave's own rock floor carries the way out
      if (d < 1.05) return null;
      return Math.min(b, fy + (b - fy) * smoothstep(1.05, 3, d));
    },
  };
}
