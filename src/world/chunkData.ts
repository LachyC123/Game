// Pure chunk generation (worker-friendly): terrain mesh arrays incl. site ground
// patches, surface weights, static water and vegetation placements.
import type { WorldGen } from './worldgen';
import { emptySurface, Surface, GroundPatch, ClearZone } from './types';
import { hash01, hashInts } from '../core/rng';
import { clamp, smoothstep } from '../core/math';

export const CHUNK = 64;

export interface MeshArrays { pos: Float32Array; nrm: Float32Array; w0: Float32Array; w1: Float32Array; col: Float32Array; uv: Float32Array; hh: Float32Array; index: Uint32Array }
export interface WaterArrays { pos: Float32Array; depth: Float32Array; flow: Float32Array; tint: Float32Array; uv: Float32Array; index: Uint32Array }
export interface ChunkData {
  cx: number; cz: number; lod: number; res: number;
  terrain: MeshArrays;
  collide: { pos: Float32Array; index: Uint32Array } | null;
  water: WaterArrays | null;
  veg: { off: Float32Array; spr: Float32Array } | null;
  trunks: Float32Array | null; // x,y,z,h,r,kind
  minY: number; maxY: number;
}

// Sprite ids must match SPRITES order in render/sprites.ts
export const SPR = { reedA: 0, reedB: 1, reedC: 2, cattail: 3, spikes: 4, sedgeA: 5, sedgeB: 6, grassA: 7, heather: 8, fern: 9, flowerW: 10, flowerY: 11, glow: 12, figure: 13, figureB: 14, gorse: 15, gorseB: 16, thorn: 17, birchLeaf: 18, birchLeafY: 19, pineClump: 20, hayTuft: 21, saltReed: 22 };

class Builder {
  pos: number[] = []; nrm: number[] = []; w0: number[] = []; w1: number[] = []; col: number[] = []; uv: number[] = []; hh: number[] = []; idx: number[] = [];
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, s: Surface, tint: [number, number, number], u: number, v: number) {
    this.pos.push(x, y, z); this.nrm.push(nx, ny, nz);
    const t = s.sedge + s.olive + s.mud + s.gravel + s.rock + s.path + 1e-6;
    this.w0.push(s.sedge / t, s.olive / t, s.mud / t); this.w1.push(s.gravel / t, s.rock / t, s.path / t);
    this.col.push(tint[0], tint[1], tint[2]); this.uv.push(u, v); this.hh.push(y);
    return this.pos.length / 3 - 1;
  }
  arrays(): MeshArrays {
    return { pos: new Float32Array(this.pos), nrm: new Float32Array(this.nrm), w0: new Float32Array(this.w0), w1: new Float32Array(this.w1), col: new Float32Array(this.col), uv: new Float32Array(this.uv), hh: new Float32Array(this.hh), index: new Uint32Array(this.idx) };
  }
}

function tintFor(w: WorldGen, x: number, z: number, s: Surface): [number, number, number] {
  const t = w.tint(x, z);
  const tot = s.sedge + s.olive + s.mud + s.gravel + s.rock + s.path + 1e-6;
  const a = s.sedge / tot, b = s.olive / tot, r = s.rock / tot, m = (s.mud + s.gravel + s.path) / tot;
  const v = 1 + (hash01(Math.floor(x / 3), Math.floor(z / 3), 5) - 0.5) * 0.06 + w.nd.n2(x / 60, z / 60) * 0.06;
  return [
    (t.dry[0] * a + t.grass[0] * b + t.rock[0] * r + t.mud[0] * m) * v,
    (t.dry[1] * a + t.grass[1] * b + t.rock[1] * r + t.mud[1] * m) * v,
    (t.dry[2] * a + t.grass[2] * b + t.rock[2] * r + t.mud[2] * m) * v,
  ];
}

export function buildChunk(w: WorldGen, cx: number, cz: number, lod: number, vegDensity = 1): ChunkData {
  const res = [1, 2, 4, 8][lod];
  const n = CHUNK / res + 1;
  const ox = cx * CHUNK, oz = cz * CHUNK;
  const uvOx = ((ox % 256) + 256) % 256, uvOz = ((oz % 256) + 256) % 256;
  const sites = w.sitesNear(ox + CHUNK / 2, oz + CHUNK / 2, CHUNK * 0.75 + 30);
  const patches: GroundPatch[] = [];
  const clear: ClearZone[] = [];
  for (const s of sites) { for (const p of s.patches) if (p.maxX > ox && p.minX < ox + CHUNK && p.maxZ > oz && p.minZ < oz + CHUNK) patches.push(p); clear.push(...s.clear); }
  const inPatch = (x: number, z: number) => { for (const p of patches) if (x > p.minX && x < p.maxX && z > p.minZ && z < p.maxZ) return true; return false; };

  // heights with a border ring for normals
  const N2 = n + 2;
  const H = new Float32Array(N2 * N2);
  let minY = Infinity, maxY = -Infinity;
  for (let j = 0; j < N2; j++) for (let i = 0; i < N2; i++) {
    const x = ox + (i - 1) * res, z = oz + (j - 1) * res;
    const h = w.height(x, z, false);
    H[j * N2 + i] = h;
    if (i > 0 && j > 0 && i < N2 - 1 && j < N2 - 1) { minY = Math.min(minY, h); maxY = Math.max(maxY, h); }
  }
  const B = new Builder();
  const s = emptySurface();
  const vid = new Int32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ox + i * res, z = oz + j * res;
    const h = H[(j + 1) * N2 + i + 1];
    const hx = H[(j + 1) * N2 + i + 2] - H[(j + 1) * N2 + i], hz = H[(j + 2) * N2 + i + 1] - H[j * N2 + i + 1];
    let nx = -hx, ny = 2 * res, nz = -hz; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const slope = Math.hypot(hx, hz) / (2 * res);
    w.surface(x, z, h, slope, s);
    vid[j * n + i] = B.vert(i * res, h, j * res, nx, ny, nz, s, tintFor(w, x, z, s), uvOx + i * res, uvOz + j * res);
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    if (lod === 0 && patches.length && inPatch(ox + (i + 0.5) * res, oz + (j + 0.5) * res)) continue;
    const a = vid[j * n + i], b = vid[j * n + i + 1], c = vid[(j + 1) * n + i], d = vid[(j + 1) * n + i + 1];
    // alternate diagonal for less directional artefacts
    if ((i + j) % 2 === 0) B.idx.push(a, c, b, b, c, d); else B.idx.push(a, c, d, a, d, b);
  }
  // skirts hide LOD cracks
  if (lod > 0) {
    const edge = (i0: number, j0: number, di: number, dj: number) => {
      for (let k = 0; k < n - 1; k++) {
        const i = i0 + di * k, j = j0 + dj * k;
        const a = vid[j * n + i], b = vid[(j + dj) * n + i + di];
        const pa = B.pos.slice(a * 3, a * 3 + 3), pb = B.pos.slice(b * 3, b * 3 + 3);
        const na = B.vert(pa[0], pa[1] - res * 1.5, pa[2], 0, 1, 0, s, [0.8, 0.8, 0.8], uvOx + pa[0], uvOz + pa[2]);
        const nb = B.vert(pb[0], pb[1] - res * 1.5, pb[2], 0, 1, 0, s, [0.8, 0.8, 0.8], uvOx + pb[0], uvOz + pb[2]);
        B.idx.push(a, na, b, b, na, nb, a, b, na, b, nb, na);
      }
    };
    edge(0, 0, 1, 0); edge(0, n - 1, 1, 0); edge(0, 0, 0, 1); edge(n - 1, 0, 0, 1);
  }
  // site ground patches at their own resolution (LOD0 only)
  if (lod === 0) for (const p of patches) {
    const x0 = Math.max(p.minX, ox), x1 = Math.min(p.maxX, ox + CHUNK), z0 = Math.max(p.minZ, oz), z1 = Math.min(p.maxZ, oz + CHUNK);
    const pr = p.res;
    const ni = Math.round((x1 - x0) / pr) + 1, nj = Math.round((z1 - z0) / pr) + 1;
    const ph = new Float32Array((ni + 2) * (nj + 2));
    for (let j = -1; j <= nj; j++) for (let i = -1; i <= ni; i++) {
      const v = p.height(x0 + i * pr, z0 + j * pr);
      ph[(j + 1) * (ni + 2) + i + 1] = v === null ? NaN : v;
    }
    const pv = new Int32Array(ni * nj).fill(-1);
    const at = (i: number, j: number) => ph[(j + 1) * (ni + 2) + i + 1];
    for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
      const h = at(i, j);
      if (Number.isNaN(h)) continue;
      let hx = at(i + 1, j) - at(i - 1, j), hz = at(i, j + 1) - at(i, j - 1);
      if (Number.isNaN(hx)) hx = 0; if (Number.isNaN(hz)) hz = 0;
      let nx = -hx, ny = 2 * pr, nz = -hz; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const x = x0 + i * pr, z = z0 + j * pr;
      w.surface(x, z, h, Math.hypot(hx, hz) / (2 * pr), s);
      p.surface?.(x, z, s);
      pv[j * ni + i] = B.vert(x - ox, h, z - oz, nx, ny, nz, s, tintFor(w, x, z, s), uvOx + x - ox, uvOz + z - oz);
      minY = Math.min(minY, h); maxY = Math.max(maxY, h);
    }
    for (let j = 0; j < nj - 1; j++) for (let i = 0; i < ni - 1; i++) {
      const a = pv[j * ni + i], b = pv[j * ni + i + 1], c = pv[(j + 1) * ni + i], d = pv[(j + 1) * ni + i + 1];
      if (a < 0 || b < 0 || c < 0 || d < 0) {
        if (a >= 0 && c >= 0 && d >= 0) B.idx.push(a, c, d);
        else if (a >= 0 && d >= 0 && b >= 0) B.idx.push(a, d, b);
        continue;
      }
      if ((i + j) % 2 === 0) B.idx.push(a, c, b, b, c, d); else B.idx.push(a, c, d, a, d, b);
    }
    // skirts around the patch piece hide cracks against the coarser chunk grid
    const skirt = (i0: number, j0: number, di: number, dj: number, cnt: number) => {
      for (let k = 0; k < cnt - 1; k++) {
        const a = pv[(j0 + dj * k) * ni + i0 + di * k], b2 = pv[(j0 + dj * (k + 1)) * ni + i0 + di * (k + 1)];
        if (a < 0 || b2 < 0) continue;
        const pa = B.pos.slice(a * 3, a * 3 + 3), pb = B.pos.slice(b2 * 3, b2 * 3 + 3);
        const na = B.vert(pa[0], pa[1] - 0.8, pa[2], 0, 1, 0, s, [0.7, 0.7, 0.6], uvOx + pa[0], uvOz + pa[2]);
        const nb = B.vert(pb[0], pb[1] - 0.8, pb[2], 0, 1, 0, s, [0.7, 0.7, 0.6], uvOx + pb[0], uvOz + pb[2]);
        B.idx.push(a, na, b2, b2, na, nb, a, b2, na, b2, nb, na);
      }
    };
    skirt(0, 0, 1, 0, ni); skirt(0, nj - 1, 1, 0, ni); skirt(0, 0, 0, 1, nj); skirt(ni - 1, 0, 0, 1, nj);
  }
  const terrain = B.arrays();
  const collide = lod === 0 ? { pos: terrain.pos.slice(), index: terrain.index.slice() } : null;

  // ---------------------------------------------------------------- water
  let water: WaterArrays | null = null;
  if (lod <= 2) {
    const wr = res;
    const wpos: number[] = [], wd: number[] = [], wf: number[] = [], wt: number[] = [], wuv: number[] = [], wi: number[] = [];
    const cache = new Map<number, ReturnType<WorldGen['staticWater']>>();
    const waterAtV = (i: number, j: number) => {
      const k = j * 1000 + i;
      if (cache.has(k)) return cache.get(k)!;
      const r = w.staticWater(ox + i * wr, oz + j * wr);
      cache.set(k, r); return r;
    };
    const groundAt = (i: number, j: number) => {
      const x = ox + i * wr, z = oz + j * wr;
      if (lod === 0 && patches.length && inPatch(x, z)) { const v = w.height(x, z, true); return Number.isNaN(v) ? H[(j + 1) * N2 + i + 1] : v; }
      return H[(j + 1) * N2 + i + 1];
    };
    const m = CHUNK / wr;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const c = [waterAtV(i, j), waterAtV(i + 1, j), waterAtV(i, j + 1), waterAtV(i + 1, j + 1)];
      const any = c.find(v => v);
      if (!any) continue;
      const g = [groundAt(i, j), groundAt(i + 1, j), groundAt(i, j + 1), groundAt(i + 1, j + 1)];
      const lv = c.map(v => (v ? v.level : any.level));
      if (!(g[0] < lv[0] + 0.02 || g[1] < lv[1] + 0.02 || g[2] < lv[2] + 0.02 || g[3] < lv[3] + 0.02)) continue;
      // underground water (cave pools) is rendered by its site
      if (lv[0] < g[0] - 6) continue;
      const base = wpos.length / 3;
      const corners = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]];
      corners.forEach(([a, b], k) => {
        const v = c[k] ?? any;
        wpos.push(a * wr, lv[k], b * wr); wd.push(Math.max(0, lv[k] - g[k]));
        wf.push(v.flow.x * v.speed, v.flow.z * v.speed);
        const t = v.tint ?? [1, 1, 1]; wt.push(t[0], t[1], t[2]);
        wuv.push(uvOx + a * wr, uvOz + b * wr);
      });
      wi.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
    if (wi.length) water = { pos: new Float32Array(wpos), depth: new Float32Array(wd), flow: new Float32Array(wf), tint: new Float32Array(wt), uv: new Float32Array(wuv), index: new Uint32Array(wi) };
  }

  // ----------------------------------------------------------- vegetation
  let veg: ChunkData['veg'] = null, trunks: Float32Array | null = null;
  if (lod <= 1 && vegDensity > 0) {
    const prov = w.provinceAt(ox + 32, oz + 32);
    const V = { reeds: 0, sedge: 0, gorse: 0, flowers: 0, heather: 0, birch: 0, pine: 0, thorn: 0, grass: 0 };
    for (let k = 0; k < prov.cells.length; k++) for (const key of Object.keys(V) as (keyof typeof V)[]) V[key] += prov.cells[k].type.veg[key] * prov.weights[k];
    const off: number[] = [], spr: number[] = [];
    const tr: number[] = [];
    const step = lod === 0 ? 0.85 / Math.sqrt(vegDensity) : 3.2;
    const cnt = Math.floor(CHUNK / step);
    const sampleH = (x: number, z: number) => {
      const fi = (x - ox) / res, fj = (z - oz) / res;
      const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j;
      const g = (a: number, b: number) => H[(clamp(b, -1, n) + 1) * N2 + clamp(a, -1, n) + 1];
      return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
    };
    const cleared = (x: number, z: number) => { for (const c of clear) if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) return true; return false; };
    for (let j = 0; j < cnt; j++) for (let i = 0; i < cnt; i++) {
      const hsh = hashInts(w.seed, 777, cx * 1000 + i, cz * 1000 + j);
      const r1 = (hsh & 0xffff) / 65536, r2 = (hsh >>> 16) / 65536;
      const x = ox + (i + r1) * step, z = oz + (j + r2) * step;
      if (patches.length && inPatch(x, z)) {
        // sites own their ground: allow sparse planting where the patch has ground
        const ph = w.height(x, z, true);
        if (Number.isNaN(ph)) continue;
      }
      if (cleared(x, z)) continue;
      const h = patches.length && inPatch(x, z) ? w.height(x, z, true) : sampleH(x, z);
      const sl = Math.abs(sampleH(x + 1, z) - sampleH(x - 1, z)) + Math.abs(sampleH(x, z + 1) - sampleH(x, z - 1));
      w.surface(x, z, h, sl / 2, s);
      const tot = s.sedge + s.olive + s.mud + s.gravel + s.rock + s.path + 1e-6;
      if (s.path / tot > 0.3 || s.rock / tot > 0.4) continue;
      const wat = w.staticWater(x, z);
      const depth = wat ? wat.level - h : -1;
      if (depth > 0.75) continue;
      const nn = w.nd.n2(x / 14, z / 14), nb = w.nd.n2(x / 41 + 7, z / 41 - 3);
      const pick = (hsh >>> 8) % 1000 / 1000;
      const wet = (depth > -0.25 ? 1 : 0) + s.mud / tot;
      let sp = -1; let scale = 0.8 + ((hsh >>> 4) & 255) / 255 * 0.5;
      if (wet > 0.35 && V.reeds > 0.05) {
        if (pick < 0.55 * V.reeds + nn * 0.2) sp = [SPR.reedA, SPR.reedB, SPR.reedC, SPR.cattail, SPR.reedA][(hsh >>> 3) % 5];
        else if (pick < 0.7) sp = SPR.sedgeA;
        if (prov.dominant.type.id === 'saltFlats' && sp >= 0 && pick < 0.3) sp = SPR.saltReed;
      } else if (depth < -0.1) {
        const dryness = s.sedge / tot;
        if (pick < 0.012 * V.gorse && nb > 0.15) { sp = (hsh & 1) ? SPR.gorse : SPR.gorseB; scale *= 1.2; }
        else if (pick < 0.02 * V.thorn + 0.012 * V.gorse && nb > 0.3) sp = SPR.thorn;
        else if (pick < 0.08 * V.flowers && nn > 0.2) sp = (hsh & 2) ? SPR.flowerW : SPR.flowerY;
        else if (pick < 0.1 * V.flowers && nn < -0.35 && V.reeds > 0.3) sp = SPR.spikes;
        else if (pick < 0.15 * V.heather + 0.02) { if (V.heather > 0.3) sp = SPR.heather; }
        else if (pick < 0.62 * (V.sedge * 0.6 + V.grass * 0.4)) sp = dryness > 0.5 ? ((hsh & 4) ? SPR.sedgeA : SPR.sedgeB) : SPR.grassA;
      }
      if (sp < 0) continue;
      if (lod === 1 && !(sp === SPR.gorse || sp === SPR.gorseB || sp === SPR.thorn || sp <= SPR.cattail)) continue;
      off.push(x - ox, h - 0.05, z - oz, scale); spr.push(sp, (pick - 0.5) * 2);
    }
    // trees: birch groves and pine stands in clumps
    const ts = 7;
    for (let j = 0; j < CHUNK / ts; j++) for (let i = 0; i < CHUNK / ts; i++) {
      const hsh = hashInts(w.seed, 778, cx * 100 + i, cz * 100 + j);
      const x = ox + (i + (hsh & 255) / 255) * ts, z = oz + (j + ((hsh >>> 8) & 255) / 255) * ts;
      const grove = w.nd.n2(x / 90 + 30, z / 90 - 11);
      const kindBirch = V.birch * smoothstep(0.15, 0.5, grove), kindPine = V.pine * smoothstep(0.1, 0.45, -grove + 0.2);
      const p = ((hsh >>> 16) & 255) / 255;
      let kind = -1;
      if (p < kindBirch * 0.8) kind = 0; else if (p < kindBirch * 0.8 + kindPine * 0.8) kind = 1;
      if (kind < 0 || cleared(x, z) || (patches.length && inPatch(x, z))) continue;
      const h = sampleH(x, z);
      const wat = w.staticWater(x, z);
      if (wat && wat.level > h - 0.4) continue;
      const sl = Math.abs(sampleH(x + 1, z) - sampleH(x - 1, z)) + Math.abs(sampleH(x, z + 1) - sampleH(x, z - 1));
      if (sl > 1.2) continue;
      w.surface(x, z, h, sl / 2, s);
      if (s.path > 1) continue;
      const th = kind === 0 ? 7 + ((hsh >>> 24) & 15) * 0.5 : 9 + ((hsh >>> 24) & 15) * 0.6;
      tr.push(x - ox, h, z - oz, th, kind === 0 ? 0.14 : 0.22, kind);
      // canopy clumps as sprites
      const nc = kind === 0 ? 6 : 5;
      for (let k = 0; k < nc; k++) {
        const a = k * 2.4 + (hsh & 7), rr = kind === 0 ? 0.5 + (k % 3) * 0.35 : 0.6 + (nc - k) * 0.25;
        const yy = h + th * (kind === 0 ? 0.45 + k * 0.09 : 0.3 + k * 0.15);
        off.push(x - ox + Math.cos(a) * rr, yy, z - oz + Math.sin(a) * rr, (kind === 0 ? 0.8 : 1.0 - k * 0.12) * (th / 8));
        spr.push(kind === 0 ? (k % 2 ? SPR.birchLeafY : SPR.birchLeaf) : SPR.pineClump, ((hsh >>> k) & 3) / 3 - 0.5);
      }
    }
    if (off.length) veg = { off: new Float32Array(off), spr: new Float32Array(spr) };
    if (tr.length) trunks = new Float32Array(tr);
  }
  return { cx, cz, lod, res, terrain, collide, water, veg, trunks, minY, maxY };
}

/** Far-field terrain ring for distant silhouettes. */
export function buildFar(w: WorldGen, cxW: number, czW: number, step: number, cells: number, hole: number): { terrain: MeshArrays; ox: number; oz: number } {
  const n = cells + 1;
  const ox = cxW - (cells / 2) * step, oz = czW - (cells / 2) * step;
  const B = new Builder();
  const s = emptySurface();
  const H = new Float32Array((n + 2) * (n + 2));
  for (let j = -1; j <= n; j++) for (let i = -1; i <= n; i++) H[(j + 1) * (n + 2) + i + 1] = w.height(ox + i * step, oz + j * step, false);
  const vid = new Int32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ox + i * step, z = oz + j * step;
    const at = (a: number, b: number) => H[(b + 1) * (n + 2) + a + 1];
    const h = at(i, j);
    const hx = at(i + 1, j) - at(i - 1, j), hz = at(i, j + 1) - at(i, j - 1);
    let nx = -hx, ny = 2 * step, nz = -hz; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    w.surface(x, z, h, Math.hypot(hx, hz) / (2 * step), s);
    const wat = w.staticWater(x, z);
    let hh = h - 1.5;
    if (wat && wat.level > h) { s.mud = 0; s.gravel = 3; hh = wat.level - 1.6; }
    vid[j * n + i] = B.vert(i * step, hh, j * step, nx, ny, nz, s, tintFor(w, x, z, s), ((ox % 256) + 256) % 256 + i * step, ((oz % 256) + 256) % 256 + j * step);
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const mx = ox + (i + 0.5) * step - cxW, mz = oz + (j + 0.5) * step - czW;
    if (Math.abs(mx) < hole && Math.abs(mz) < hole) continue;
    const a = vid[j * n + i], b = vid[j * n + i + 1], c = vid[(j + 1) * n + i], d = vid[(j + 1) * n + i + 1];
    B.idx.push(a, c, b, b, c, d);
  }
  return { terrain: B.arrays(), ox, oz };
}
