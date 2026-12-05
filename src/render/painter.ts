// Procedural pixel-art texture painter. Every texture is painted into palette-ramp
// indices (so clusters stay crisp and shading uses coloured, hue-shifted ramps),
// then orphan pixels are cleaned up and the result is resolved to RGBA.
import { tileFbm, valueNoise2, hash01, Rng } from '../core/rng';
import { clamp } from '../core/math';

export type Ramp = string[];
const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export const RAMPS: Record<string, Ramp> = {
  sedge: ['#3b4229', '#525a2c', '#6f6f30', '#8f8236', '#ad963f', '#c7ab52', '#dcc475'],
  olive: ['#26331f', '#344427', '#47552d', '#5b6834', '#727c3c', '#8b9048', '#a5a65c'],
  mud: ['#221f1b', '#332c25', '#463b2f', '#5a4b3a', '#6f5d48', '#887459', '#a08d74'],
  gravel: ['#34302b', '#4a453d', '#635c51', '#7d7565', '#988e7a', '#b2a890', '#cbc2a9'],
  rock: ['#2f2a24', '#453b31', '#5e4f3f', '#78654f', '#927c61', '#ab9576', '#c6b08f'],
  path: ['#3c3127', '#524333', '#6a5741', '#826c51', '#9a8363', '#b09a7a'],
  bronze: ['#1d1611', '#33241a', '#4d3422', '#6a472b', '#8a5f34', '#ad7c3e', '#cf9f52', '#e8c477'],
  verdigris: ['#1f3a33', '#2b5246', '#3a6b5a', '#4f8770', '#6aa48a', '#8dc2a6', '#b7dcc2'],
  wood: ['#211b17', '#352b24', '#4a3d33', '#615144', '#7a6756', '#93806b', '#ad9b84', '#c7b8a0'],
  darkwood: ['#1a1411', '#2a201a', '#3d2e24', '#52402f', '#6a523c', '#82684c'],
  plaster: ['#6f6658', '#8a8070', '#a39985', '#bbb09b', '#d0c6b0', '#e2d9c4', '#efe8d6'],
  stone: ['#2f2b25', '#45403a', '#5f584d', '#7a7062', '#958a77', '#afa38d', '#c8bda4'],
  ochreStone: ['#3a3026', '#54452f', '#6f5b3c', '#8b734b', '#a68b5c', '#bea36f', '#d4bb88'],
  blueVein: ['#30333b', '#464a54', '#5f6470', '#7a808b', '#959ba4', '#b0b5bb', '#cdd0d2'],
  vein: ['#23365a', '#2f4a7a', '#40629c', '#5880b8', '#7aa0cf'],
  basalt: ['#16181c', '#212429', '#2d3137', '#3a3f46', '#4a5058', '#5d646c', '#737a80'],
  whiteLime: ['#7d786d', '#999386', '#b4ae9f', '#ccc6b6', '#dfdacb', '#eeeadd', '#f8f5ec'],
  greyGranite: ['#2e2f30', '#444546', '#5d5d5b', '#777671', '#918f88', '#aba89f', '#c4c1b6'],
  indigo: ['#11141f', '#1a2136', '#252f4f', '#323f66', '#43517c', '#5a6990', '#7887a8'],
  indigoDeep: ['#0c0e17', '#131828', '#1b2239', '#252e4b', '#313c5c', '#3f4b6c'],
  indigoPale: ['#465464', '#5b6a7c', '#728294', '#8d9cab', '#aab6c2', '#c6cfd7'],
  madder: ['#2c1716', '#45201c', '#5f2c24', '#7a3b2e', '#93503d', '#a86b56', '#bd8a74'],
  weld: ['#3a3519', '#56502a', '#706939', '#8a8249', '#a39b5f', '#bab37c', '#cfca9c'],
  undyed: ['#5b5448', '#766e60', '#918878', '#aaa08e', '#c1b8a4', '#d5cdb9', '#e6dfcd'],
  thatch: ['#2f2619', '#463823', '#5f4c2e', '#7a6238', '#957a44', '#ae9254', '#c6aa6b'],
  slate: ['#1d2026', '#2a2e36', '#383d47', '#474d58', '#585f6b', '#6c7380'],
  turf: ['#1f2a19', '#2c3a21', '#3b4b29', '#4c5d31', '#5f703b', '#748447'],
  shingle: ['#2a211b', '#3e3127', '#544334', '#6c5644', '#846b55', '#9c8267'],
  cave: ['#151716', '#1f2220', '#2a2e2a', '#373c36', '#454b43', '#565d52', '#6b7264', '#848a7b'],
  fur: ['#3a2d23', '#523f30', '#6d553f', '#896d50', '#a38763', '#bca17a', '#d2b993'],
  bone: ['#4a4336', '#655c4b', '#827863', '#9f947c', '#bab096', '#d2c9ae', '#e7dfc6'],
  rope: ['#3a2f22', '#58472f', '#76613f', '#937a51', '#ad9465'],
  iron: ['#16171a', '#24262a', '#34373c', '#464a50', '#5b6067'],
  birch: ['#2a2826', '#4b4843', '#8f8a80', '#b8b3a7', '#d6d1c4', '#ebe7dc', '#f6f3ea'],
  tile: ['#1d3a4a', '#25506a', '#2f6888', '#4384a2', '#68a4ba', '#9cc6cf', '#d6e6df'],
  terracotta: ['#3d1e14', '#5a2c1c', '#783c24', '#954e2e', '#b0653b', '#c7804e'],
  salt: ['#8f8a85', '#a8a39d', '#bfbab4', '#d3cfca', '#e4e1dc', '#f2f0ec'],
  hay: ['#4a3b1c', '#6b5726', '#8e7631', '#ad933f', '#c8ad55', '#dcc775'],
  moss: ['#1c2615', '#26341b', '#324422', '#40562a', '#506a33', '#627e3e'],
  skin: ['#4a2f24', '#6b4434', '#8a5a45', '#a87357', '#c28e6d', '#d8a985'],
  sleeve: ['#1f2224', '#2c3134', '#3b4245', '#4c5457', '#5f686a'],
  paper: ['#8a7d65', '#a49779', '#bdb08f', '#d1c6a6', '#e2d9bc', '#efe8d2'],
};

export class Canvas2 {
  idx: Uint8Array; // ramp index (0..255) per pixel
  ramp: Uint8Array; // which ramp (palette id) per pixel
  constructor(public w: number, public h: number) { this.idx = new Uint8Array(w * h); this.ramp = new Uint8Array(w * h); }
  set(x: number, y: number, ramp: number, i: number) {
    x = ((x % this.w) + this.w) % this.w; y = ((y % this.h) + this.h) % this.h;
    const k = y * this.w + x; this.ramp[k] = ramp; this.idx[k] = i;
  }
  get(x: number, y: number) { x = ((x % this.w) + this.w) % this.w; y = ((y % this.h) + this.h) % this.h; return this.idx[y * this.w + x]; }
  getR(x: number, y: number) { x = ((x % this.w) + this.w) % this.w; y = ((y % this.h) + this.h) % this.h; return this.ramp[y * this.w + x]; }
  bump(x: number, y: number, d: number, maxI: number) {
    x = ((x % this.w) + this.w) % this.w; y = ((y % this.h) + this.h) % this.h;
    const k = y * this.w + x; this.idx[k] = clamp(this.idx[k] + d, 0, maxI);
  }
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16 - 0.5);

/** Painter bound to a set of ramps (ids are positions in `ramps`). */
export class Painter {
  c: Canvas2;
  rmp: [number, number, number][][];
  constructor(public w: number, public h: number, ramps: string[]) {
    this.c = new Canvas2(w, h);
    this.rmp = ramps.map(r => RAMPS[r].map(hex));
  }
  len(r: number) { return this.rmp[r].length; }
  /** Fill with tileable noise mapped onto a ramp, ordered-dithered for crisp clusters. */
  noise(r: number, seed: number, scale: number, lo: number, hi: number, contrast = 1, dither = 0.6, oct = 4) {
    const { w, h } = this; const n = this.len(r);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = tileFbm(x / w * scale, y / h * scale, seed, scale, oct);
      v = clamp((v - 0.5) * contrast + 0.5, 0, 1);
      const t = lo + (hi - lo) * v + BAYER[(y & 3) * 4 + (x & 3)] * dither / n * (hi - lo) * 1.6;
      this.c.set(x, y, r, clamp(Math.round(t * (n - 1)), 0, n - 1));
    }
  }
  /** Modulate existing indices with additional noise (keeping ramp). */
  shade(seed: number, scale: number, amount: number, oct = 3) {
    const { w, h } = this;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = tileFbm(x / w * scale, y / h * scale, seed, scale, oct) - 0.5;
      const d = Math.round(v * amount + BAYER[(y & 3) * 4 + (x & 3)] * 0.8);
      if (d) this.c.bump(x, y, d, this.len(this.c.getR(x, y)) - 1);
    }
  }
  /** Remove orphan pixels so clusters read crisply. */
  cleanup(passes = 1) {
    const { w, h, c } = this;
    for (let p = 0; p < passes; p++) {
      const ni = c.idx.slice(), nr = c.ramp.slice();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const me = c.get(x, y), mr = c.getR(x, y);
        const a = c.get(x - 1, y), b = c.get(x + 1, y), d = c.get(x, y - 1), e = c.get(x, y + 1);
        const ar = c.getR(x - 1, y);
        if (a !== me && b !== me && d !== me && e !== me && a === b && (a === d || a === e) && ar === mr) { ni[y * w + x] = a; nr[y * w + x] = ar; }
      }
      c.idx = ni; c.ramp = nr;
    }
  }
  rect(x0: number, y0: number, x1: number, y1: number, r: number, i: number) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.c.set(x, y, r, i);
  }
  toRGBA(alphaMask?: Uint8Array): Uint8ClampedArray {
    const { w, h, c } = this;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let k = 0; k < w * h; k++) {
      const col = this.rmp[c.ramp[k]][Math.min(c.idx[k], this.rmp[c.ramp[k]].length - 1)];
      out[k * 4] = col[0]; out[k * 4 + 1] = col[1]; out[k * 4 + 2] = col[2]; out[k * 4 + 3] = alphaMask ? alphaMask[k] : 255;
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Material recipes. Each returns RGBA pixels. Sizes chosen for ~32 texels/m.
// ---------------------------------------------------------------------------
export interface Tex { w: number; h: number; data: Uint8ClampedArray }

function grassLike(ramp: string, seed: number, size = 128, blades = 900, flowers = 0): Tex {
  const p = new Painter(size, size, [ramp, 'olive', 'weld', 'plaster']);
  p.noise(0, seed, 4, 0.12, 0.62, 1.4, 0.7);
  p.shade(seed + 9, 10, 2.2);
  const r = new Rng(seed);
  const n = p.len(0);
  // blade strokes: short vertical dabs, light tops / dark roots
  for (let k = 0; k < blades; k++) {
    const x = r.int(0, size - 1), y = r.int(0, size - 1), len = r.int(2, 5);
    const lean = r.chance(0.5) ? 1 : -1;
    const base = p.c.get(x, y);
    for (let i = 0; i < len; i++) {
      const xx = x + (i > len / 2 ? lean : 0), yy = y - i;
      p.c.set(xx, yy, 0, clamp(base + 1 + Math.floor(i / 2), 0, n - 1));
    }
    p.c.set(x, y + 1, 0, clamp(base - 2, 0, n - 1));
  }
  for (let k = 0; k < flowers; k++) {
    const x = r.int(0, size - 1), y = r.int(0, size - 1);
    p.c.set(x, y, 2, 5); p.c.set(x + 1, y, 2, 4); p.c.set(x, y + 1, 2, 3);
  }
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}

export function texSedge(seed = 1): Tex { return grassLike('sedge', seed, 128, 1400, 14); }
export function texOlive(seed = 2): Tex { return grassLike('olive', seed, 128, 1300, 6); }

export function texMud(seed = 3): Tex {
  const p = new Painter(128, 128, ['mud', 'salt']);
  p.noise(0, seed, 5, 0.1, 0.75, 1.3, 0.6);
  p.shade(seed + 1, 14, 2);
  const r = new Rng(seed);
  // pale reflective puddle specks and hoof dimples
  for (let k = 0; k < 40; k++) {
    const x = r.int(0, 127), y = r.int(0, 127), l = r.int(2, 6);
    for (let i = 0; i < l; i++) p.c.set(x + i, y, 1, 3 + (i % 2));
    p.c.set(x, y + 1, 0, 0);
  }
  for (let k = 0; k < 30; k++) {
    const x = r.int(0, 127), y = r.int(0, 127);
    p.c.set(x, y, 0, 1); p.c.set(x + 1, y, 0, 1); p.c.set(x, y - 1, 0, 5);
  }
  p.cleanup(1);
  return { w: 128, h: 128, data: p.toRGBA() };
}

export function pebbles(p: Painter, r: Rng, ramp: number, count: number, rmin: number, rmax: number) {
  const n = p.len(ramp);
  for (let k = 0; k < count; k++) {
    const cx = r.int(0, p.w - 1), cy = r.int(0, p.h - 1), rx = r.range(rmin, rmax), ry = rx * r.range(0.6, 1);
    const tone = r.int(2, n - 2);
    for (let y = -Math.ceil(ry); y <= Math.ceil(ry); y++) for (let x = -Math.ceil(rx); x <= Math.ceil(rx); x++) {
      const d = (x * x) / (rx * rx) + (y * y) / (ry * ry);
      if (d > 1) continue;
      let t = tone;
      if (y < -ry * 0.35 && x < rx * 0.3) t = Math.min(n - 1, tone + 1);
      if (y > ry * 0.4 || d > 0.75 && y > 0) t = Math.max(0, tone - 1);
      p.c.set(cx + x, cy + y, ramp, t);
    }
    p.c.set(cx + Math.round(rx * 0.2), cy + Math.ceil(ry) + 1, ramp, 0);
  }
}

export function texGravel(seed = 4): Tex {
  const p = new Painter(128, 128, ['gravel', 'mud']);
  p.noise(1, seed, 6, 0.2, 0.6, 1, 0.6);
  const r = new Rng(seed);
  pebbles(p, r, 0, 260, 1.2, 3.6);
  p.cleanup(1);
  return { w: 128, h: 128, data: p.toRGBA() };
}

/** Fractured rock: angular facets lit from above-left, dark cracks, broken highlights, faint strata. */
export function texRock(seed = 5, ramp = 'rock', size = 128): Tex {
  const p = new Painter(size, size, [ramp, 'moss']);
  const n = p.len(0);
  const r = new Rng(seed);
  const G = 5, cell = size / G;
  const pts: { x: number; y: number; v: number; ax: number; ay: number }[] = [];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const a = r.range(0, Math.PI * 2);
    pts.push({ x: (i + r.range(0.15, 0.85)) * cell, y: (j + r.range(0.15, 0.85)) * cell, v: r.range(0.25, 0.75), ax: Math.cos(a), ay: Math.sin(a) });
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let d1 = 1e9, d2 = 1e9, best = pts[0], bx = 0, by = 0;
    const ci = Math.floor(x / cell), cj = Math.floor(y / cell);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = (ci + di + G) % G, jj = (cj + dj + G) % G;
      const q = pts[jj * G + ii];
      const qx = q.x + (ci + di - ii) * cell + (ii - (ci + di + G) % G) * 0, qy = q.y + (cj + dj - jj) * cell;
      const ex = Math.abs(x - qx) * 0.75, ey = Math.abs(y - qy) * 1.25;
      const d = Math.max(ex, ey) * 0.55 + (ex + ey) * 0.3;
      if (d < d1) { d2 = d1; d1 = d; best = q; bx = qx; by = qy; } else if (d < d2) d2 = d;
    }
    // facet: tilted plane lit from upper-left
    const tilt = ((x - bx) * best.ax + (y - by) * best.ay) / cell;
    const light = (-(x - bx) - (y - by)) / cell;
    let v = best.v + tilt * 0.18 + light * 0.22;
    const warp = tileFbm(x / size * 3, y / size * 3, seed, 3, 3) * 14;
    v += Math.sin(((y + warp) / size) * Math.PI * 2 * 3) * 0.06;
    v += (tileFbm(x / size * 16, y / size * 16, seed + 3, 16, 2) - 0.5) * 0.28;
    const edge = d2 - d1;
    if (edge < 1.1) v = 0.06;
    else if (edge < 3 && light > 0.05) v += 0.28; // broken highlight on the lit lip
    else if (edge < 3) v -= 0.12;
    const t = clamp(v + BAYER[(y & 3) * 4 + (x & 3)] * 0.1, 0, 0.999);
    p.c.set(x, y, 0, Math.floor(t * n));
  }
  // moss and lichen in sheltered cracks
  for (let k = 0; k < 60; k++) { const x = r.int(0, size - 1), y = r.int(0, size - 1); if (p.c.get(x, y) < 2) { p.c.set(x, y - 1, 1, r.int(2, 4)); p.c.set(x + 1, y - 1, 1, 3); } }
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}

export function texPath(seed = 6): Tex {
  const p = new Painter(128, 128, ['path', 'gravel', 'sedge']);
  p.noise(0, seed, 5, 0.15, 0.7, 1.2, 0.6);
  p.shade(seed + 4, 12, 1.6);
  const r = new Rng(seed);
  pebbles(p, r, 1, 50, 0.8, 1.8);
  // trodden footprints (oval dimples)
  for (let k = 0; k < 18; k++) {
    const x = r.int(0, 127), y = r.int(0, 127);
    for (let i = 0; i < 5; i++) { p.c.set(x, y + i, 0, 1); p.c.set(x + 1, y + i, 0, 1); }
    p.c.set(x + 2, y, 0, 4);
  }
  for (let k = 0; k < 60; k++) { const x = r.int(0, 127), y = r.int(0, 127); p.c.set(x, y, 2, r.int(2, 4)); p.c.set(x, y - 1, 2, 4); }
  p.cleanup(1);
  return { w: 128, h: 128, data: p.toRGBA() };
}

/** Bronze: dark patina, verdigris drip streaks, warm worn highlights on terraces. */
export function texBronze(seed = 7, inner = false): Tex {
  const S = 128;
  const p = new Painter(S, S, ['bronze', 'verdigris']);
  const n = p.len(0);
  p.noise(0, seed, 4, inner ? 0.05 : 0.15, inner ? 0.45 : 0.7, 1.3, 0.5);
  p.shade(seed + 2, 16, 1.5);
  const r = new Rng(seed);
  // verdigris runs downward (texture v = down the bell's side)
  for (let k = 0; k < (inner ? 30 : 70); k++) {
    let x = r.int(0, S - 1); let y = r.int(0, S - 1);
    const L = r.int(10, 46), wdt = r.int(1, 3);
    for (let i = 0; i < L; i++) {
      const fade = 1 - i / L;
      for (let q = 0; q < wdt; q++) if (r.chance(0.55 + fade * 0.45)) p.c.set(x + q, y + i, 1, clamp(Math.round(2 + fade * 3 + r.range(-1, 1)), 0, 6));
      if (r.chance(0.12)) x += r.chance(0.5) ? 1 : -1;
    }
  }
  // patchy verdigris blooms
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = tileFbm(x / S * 6, y / S * 6, seed + 9, 6, 3);
    if (inner ? v > 0.62 : v > 0.4) p.c.set(x, y, 1, clamp(Math.round(inner ? (v - 0.6) * 18 + 1 : (v - 0.4) * 12 + 3 + (tileFbm(x / S * 24, y / S * 24, seed + 3, 24, 2) > 0.5 ? 1 : 0)), 0, 6));
  }
  // casting seams / hammered dimples with a warm glint
  for (let k = 0; k < 90; k++) {
    const x = r.int(0, S - 1), y = r.int(0, S - 1);
    if (p.c.getR(x, y) === 0) { p.c.set(x, y, 0, Math.min(n - 1, p.c.get(x, y) + 3)); p.c.set(x + 1, y + 1, 0, 1); }
  }
  p.cleanup(1);
  return { w: S, h: S, data: p.toRGBA() };
}

/** Weathered planks running horizontally (u), with grain, knots and nail heads. */
export function texPlanks(seed = 8, ramp = 'wood', size = 64, plankH = 8): Tex {
  const p = new Painter(size, size, [ramp, 'iron']);
  const n = p.len(0);
  const r = new Rng(seed);
  for (let y0 = 0; y0 < size; y0 += plankH) {
    const tone = r.range(0.3, 0.7), off = r.int(0, size);
    const seam = r.int(size / 3, size - 4);
    for (let y = y0; y < y0 + plankH; y++) for (let x = 0; x < size; x++) {
      const g = valueNoise2((x + off) / 9, y * 1.3, seed + y0, 0);
      let v = tone + (g - 0.5) * 0.35 + Math.sin((x + off) * 0.25 + y * 2.1) * 0.05;
      if (y === y0) v += 0.22; // top edge catches light
      if (y === y0 + plankH - 1) v = 0.02; // gap
      if (((x - seam) % size + size) % size === 0) v = 0.05;
      const t = clamp(v + BAYER[(y & 3) * 4 + (x & 3)] * 0.1, 0, 0.999);
      p.c.set(x, y, 0, Math.floor(t * n));
    }
    // knots and nails
    if (r.chance(0.6)) { const kx = r.int(0, size - 1), ky = y0 + r.int(2, plankH - 3); p.c.set(kx, ky, 0, 1); p.c.set(kx + 1, ky, 0, 2); p.c.set(kx - 1, ky, 0, 3); }
    for (const nx of [((seam + 2) % size), ((seam - 3 + size) % size)]) { p.c.set(nx, y0 + 2, 1, 3); p.c.set(nx, y0 + plankH - 3, 1, 2); }
  }
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}

/** Coursed stone wall with mortar, top-left lit blocks and moss at the base. */
export function texStoneWall(seed = 9, ramp = 'ochreStone', size = 128, rowH = 10): Tex {
  const p = new Painter(size, size, [ramp, 'mud', 'moss', 'vein']);
  const n = p.len(0);
  const r = new Rng(seed);
  p.noise(1, seed, 8, 0.25, 0.55, 1, 0.4); // mortar
  let y0 = 0;
  while (y0 < size) {
    const hgt = Math.min(rowH + r.int(-2, 2), size - y0);
    let x0 = r.int(0, 10);
    const start = x0;
    while (x0 < start + size) {
      const wdt = r.int(rowH, rowH * 2 + 6);
      const tone = r.range(0.25, 0.75);
      for (let y = y0 + 1; y < y0 + hgt - 1; y++) for (let x = x0 + 1; x < x0 + wdt - 1; x++) {
        const fy = (y - y0) / hgt, fx = (x - x0) / wdt;
        let v = tone + (valueNoise2(x / 4, y / 4, seed + x0, 0) - 0.5) * 0.3;
        if (fy < 0.22 || fx < 0.1) v += 0.18; // lit edges
        if (fy > 0.78 || fx > 0.92) v -= 0.18;
        const t = clamp(v + BAYER[(y & 3) * 4 + (x & 3)] * 0.12, 0, 0.999);
        p.c.set(x, y, 0, Math.floor(t * n));
      }
      x0 += wdt;
    }
    y0 += hgt;
  }
  if (ramp === 'blueVein') {
    // the district's signature: blue veins running diagonally through every block
    for (let k = 0; k < 10; k++) {
      let x = r.int(0, size - 1), y = r.int(0, size - 1);
      const L = r.int(20, 60);
      for (let i = 0; i < L; i++) { if (p.c.getR(x, y) === 0) p.c.set(x, y, 3, r.int(1, 4)); x += 1; if (r.chance(0.6)) y += r.chance(0.7) ? 1 : -1; }
    }
  }
  for (let x = 0; x < size; x++) for (let y = size - 6; y < size; y++) if (valueNoise2(x / 3, y / 2, seed + 77, 0) > 0.55) p.c.set(x, y, 2, r.int(1, 4));
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}

/** Lime plaster with visible brushwork, stains and a hint of the stone beneath. */
export function texPlaster(seed = 10, ramp = 'plaster', size = 128): Tex {
  const p = new Painter(size, size, [ramp, 'ochreStone', 'mud']);
  const n = p.len(0);
  p.noise(0, seed, 3, 0.45, 0.85, 1, 0.4);
  const r = new Rng(seed);
  // brush strokes: short arcs of +/-1 tone
  for (let k = 0; k < 220; k++) {
    const x = r.int(0, size - 1), y = r.int(0, size - 1), L = r.int(4, 10), d = r.chance(0.5) ? 1 : -1, slope = r.range(-0.5, 0.5);
    for (let i = 0; i < L; i++) { const xx = x + i, yy = Math.round(y + i * slope + Math.sin(i * 0.6) * 0.8); const cur = p.c.get(xx, yy); if (p.c.getR(xx, yy) === 0) p.c.set(xx, yy, 0, clamp(cur + d, 0, n - 1)); }
  }
  // spalled patches showing stone
  for (let k = 0; k < 4; k++) {
    const cx = r.int(0, size - 1), cy = r.int(0, size - 1), R = r.range(3, 8);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const v = (x * x + y * y) / (R * R) + (valueNoise2(x / 2, y / 2, seed + k, 0) - 0.5) * 0.8;
      if (v < 0.6) p.c.set(cx + x, cy + y, 1, clamp(3 + Math.round(-y / R * 2), 0, 6));
      else if (v < 0.8) p.c.set(cx + x, cy + y, 0, 1);
    }
  }
  // rain stains from the top
  for (let k = 0; k < 18; k++) {
    const x = r.int(0, size - 1), L = r.int(8, 40);
    for (let i = 0; i < L; i++) if (r.chance(0.7) && p.c.getR(x, i) === 0) p.c.set(x, i, 0, clamp(p.c.get(x, i) - 1, 0, n - 1));
  }
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}

export function texCloth(seed = 11, ramp = 'indigo', size = 64): Tex {
  const p = new Painter(size, size, [ramp]);
  const n = p.len(0);
  p.noise(0, seed, 3, 0.25, 0.75, 1.3, 0.5);
  // weave + mottled dye blotches + darker hem
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let d = 0;
    if ((x + y) % 4 === 0) d -= 1;
    if (tileFbm(x / size * 5, y / size * 5, seed + 3, 5, 2) > 0.62) d -= 1;
    if (y < 3 || y > size - 3) d -= 2;
    // dip line: dye pools darker toward the hem
    if (y > size * 0.62 + Math.sin(x * 0.4 + seed) * 2) d -= 1;
    if (d) p.c.bump(x, y, d, n - 1);
  }
  // fold lines
  const r = new Rng(seed);
  for (let k = 0; k < 4; k++) { const x0 = r.int(0, size - 1); for (let y = 0; y < size; y++) { p.c.bump(x0 + Math.round(Math.sin(y * 0.2) * 2), y, 1, n - 1); p.c.bump(x0 + 1 + Math.round(Math.sin(y * 0.2) * 2), y, -2, n - 1); } }
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}

export function texThatch(seed = 12, ramp = 'thatch', size = 64): Tex {
  const p = new Painter(size, size, [ramp, 'moss']);
  const n = p.len(0);
  const r = new Rng(seed);
  p.noise(0, seed, 4, 0.2, 0.5, 1, 0.3);
  for (let k = 0; k < 900; k++) {
    const x = r.int(0, size - 1), y = r.int(0, size - 1), L = r.int(3, 9), t = r.int(2, n - 1);
    for (let i = 0; i < L; i++) p.c.set(x + (i > 5 ? 1 : 0), y + i, 0, clamp(t - Math.floor(i / 3), 0, n - 1));
  }
  // course lines
  for (let y = 0; y < size; y += 8) for (let x = 0; x < size; x++) p.c.set(x, y, 0, 1);
  for (let k = 0; k < 50; k++) { const x = r.int(0, size - 1), y = r.int(0, size - 1); p.c.set(x, y, 1, r.int(2, 5)); p.c.set(x + 1, y, 1, 3); }
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}

export function texSlate(seed = 13, ramp = 'slate', size = 64): Tex {
  const p = new Painter(size, size, [ramp, 'moss']);
  const n = p.len(0);
  const r = new Rng(seed);
  for (let y0 = 0; y0 < size; y0 += 8) {
    const off = (y0 / 8) % 2 ? 5 : 0;
    for (let x0 = -off; x0 < size; x0 += 10) {
      const tone = r.int(1, n - 2);
      for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 10; x++) {
        let t = tone;
        if (y === y0 + 7) t = 0; else if (x === x0) t = Math.max(0, tone - 1); else if (y === y0) t = Math.min(n - 1, tone + 1);
        p.c.set(x, y, 0, t);
      }
      if (r.chance(0.25)) p.c.set(x0 + r.int(1, 8), y0 + r.int(1, 6), 1, r.int(2, 5));
    }
  }
  return { w: size, h: size, data: p.toRGBA() };
}

export function texFur(seed = 14, ramp = 'fur', size = 64): Tex {
  // matted locks: long vertical strands in clumps, dark partings between them,
  // lighter tips where the coat catches the sky
  const p = new Painter(size, size, [ramp]);
  const n = p.len(0);
  const r = new Rng(seed);
  p.noise(0, seed, 2, 0.3, 0.6, 1, 0.3);
  const cols = 9;
  for (let c = 0; c < cols; c++) {
    const cx = (c + r.range(-0.2, 0.2)) * size / cols;
    const tone = r.int(2, n - 2);
    for (let k = 0; k < 40; k++) {
      const x0 = Math.round(cx + r.range(-3, 3)), y0 = r.int(0, size - 1), L = r.int(4, 12);
      for (let i = 0; i < L; i++) {
        const x = ((x0 + Math.round(i * 0.15)) % size + size) % size;
        const y = (y0 + i) % size;
        const t = i === L - 1 ? tone + 1 : i < 2 ? tone - 1 : tone;
        p.c.set(x, y, 0, clamp(t + (r.next() < 0.15 ? 1 : 0), 0, n - 1));
      }
    }
    // parting
    const px = Math.round(cx + size / cols / 2);
    for (let y = 0; y < size; y++) if (r.next() < 0.7) p.c.set(((px + (y >> 4)) % size + size) % size, y, 0, 0);
  }
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}

export function texSimple(seed: number, ramp: string, size = 32, lo = 0.2, hi = 0.8, scale = 4): Tex {
  const p = new Painter(size, size, [ramp]);
  p.noise(0, seed, scale, lo, hi, 1.2, 0.6);
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}

export function texRope(seed = 15): Tex {
  const p = new Painter(16, 32, ['rope']);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) {
    const s = ((x + y) % 6);
    p.c.set(x, y, 0, s < 2 ? 4 : s < 4 ? 2 : 1);
  }
  return { w: 16, h: 32, data: p.toRGBA() };
}

export function texBark(seed = 16): Tex {
  const p = new Painter(32, 64, ['birch']);
  const n = p.len(0);
  const r = new Rng(seed);
  p.noise(0, seed, 3, 0.62, 0.95, 1, 0.3);
  for (let k = 0; k < 26; k++) {
    const x = r.int(0, 31), y = r.int(0, 63), L = r.int(2, 9);
    for (let i = 0; i < L; i++) { p.c.set(x + i, y, 0, r.chance(0.8) ? 0 : 1); if (r.chance(0.3)) p.c.set(x + i, y + 1, 0, 1); }
  }
  // left side shaded
  for (let y = 0; y < 64; y++) for (let x = 0; x < 6; x++) p.c.bump(x, y, -2, n - 1);
  return { w: 32, h: 64, data: p.toRGBA() };
}

export function texTile(seed = 17, size = 64): Tex {
  const p = new Painter(size, size, ['tile', 'whiteLime', 'mud']);
  const r = new Rng(seed);
  for (let y0 = 0; y0 < size; y0 += 8) for (let x0 = 0; x0 < size; x0 += 8) {
    const t = r.int(2, 5);
    for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 8; x++) {
      if (x === x0 || y === y0) p.c.set(x, y, 1, 3);
      else p.c.set(x, y, 0, (x - x0 + y - y0) % 7 === 0 ? t + 1 : t);
    }
    if (r.chance(0.3)) p.c.set(x0 + 3, y0 + 3, 0, 6);
    if (r.chance(0.2)) for (let y = y0 + 1; y < y0 + 8; y++) p.c.set(x0 + 1 + r.int(0, 5), y, 2, 2);
  }
  return { w: size, h: size, data: p.toRGBA() };
}

export function texBone(seed = 18, ramp = 'bone', size = 64): Tex {
  const p = new Painter(size, size, [ramp, 'moss']);
  const n = p.len(0);
  p.noise(0, seed, 3, 0.35, 0.85, 1.1, 0.5);
  const r = new Rng(seed);
  // porous pits and growth lines
  for (let k = 0; k < 160; k++) { const x = r.int(0, size - 1), y = r.int(0, size - 1); p.c.set(x, y, 0, 1); p.c.set(x + 1, y - 1, 0, n - 1); }
  for (let y = 0; y < size; y += r.int(5, 9)) for (let x = 0; x < size; x++) if (r.chance(0.8)) p.c.bump(x, y, -1, n - 1);
  for (let k = 0; k < 20; k++) { const x = r.int(0, size - 1), y = r.int(size - 16, size - 1); p.c.set(x, y, 1, r.int(1, 4)); }
  p.cleanup(1);
  return { w: size, h: size, data: p.toRGBA() };
}
