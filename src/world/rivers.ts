// River network. Rivers live in a coarse grid of cells; whether a river crosses a
// cell edge (and where) is a hash of that EDGE, so both neighbouring cells agree
// no matter which loads first. Inside a cell the crossings are joined through a
// junction. The Bellwater Reach cell (0,0) uses an authored river with the same
// edge contract.
import { hashInts, hash01 } from '../core/rng';
import { V2, catmull, cumulative, polyDist, clamp, smoothstep } from '../core/math';

export const RIVER_CELL = 1600;
const BUCKET = 64;
const INFLUENCE = 70; // metres beyond half-width where the valley still feels the river

export interface River {
  id: string;
  pts: V2[]; cum: number[];
  width: number[]; depth: number[]; level: number[];
  minX: number; minZ: number; maxX: number; maxZ: number;
  authored: boolean;
  fordAt?: { s0: number; s1: number }[];
}

export interface RiverHit {
  river: River; d: number; s: number; halfW: number; depth: number; level: number; cx: number; cz: number; seg: number; side: number;
}

interface Crossing { x: number; z: number; w: number; depth: number; edge: string }

export class RiverNet {
  private cells = new Map<string, River[]>();
  private buckets = new Map<string, { r: River; seg: number }[]>();
  private bucketCells = new Set<string>();
  constructor(private seed: number, private low: (x: number, z: number) => number, private authored: (i: number, j: number) => River[] | null) {}

  /** Edge between cell (i,j) and (i+1,j) [vertical edge] */
  private vEdge(i: number, j: number): Crossing | null {
    if ((i === 0 || i === -1) && j === 0) return null; // Reach cell has authored ends only
    if (hash01(this.seed, 201, i, j) > 0.5) return null;
    const x = (i + 0.5) * RIVER_CELL;
    const z = j * RIVER_CELL + (hash01(this.seed, 202, i, j) - 0.5) * RIVER_CELL * 0.6;
    return { x, z, w: 10 + hash01(this.seed, 203, i, j) * 18, depth: 1.6 + hash01(this.seed, 204, i, j) * 1.2, edge: `v${i},${j}` };
  }
  /** Edge between cell (i,j) and (i,j+1) [horizontal edge] */
  private hEdge(i: number, j: number): Crossing | null {
    if (i === 0 && j === -1) return { x: 60, z: -0.5 * RIVER_CELL, w: 22, depth: 2.2, edge: 'h0,-1' };
    if (i === 0 && j === 0) return { x: 420, z: 0.5 * RIVER_CELL, w: 30, depth: 2.2, edge: 'h0,0' };
    if (hash01(this.seed, 205, i, j) > 0.45) return null;
    const z = (j + 0.5) * RIVER_CELL;
    const x = i * RIVER_CELL + (hash01(this.seed, 206, i, j) - 0.5) * RIVER_CELL * 0.6;
    return { x, z, w: 10 + hash01(this.seed, 207, i, j) * 18, depth: 1.6 + hash01(this.seed, 208, i, j) * 1.2, edge: `h${i},${j}` };
  }

  riversInCell(i: number, j: number): River[] {
    const key = i + ',' + j;
    const hit = this.cells.get(key);
    if (hit) return hit;
    const a = this.authored(i, j);
    let rivers: River[];
    if (a) rivers = a;
    else {
      const cr: Crossing[] = [];
      const e1 = this.vEdge(i - 1, j), e2 = this.vEdge(i, j), e3 = this.hEdge(i, j - 1), e4 = this.hEdge(i, j);
      for (const e of [e1, e2, e3, e4]) if (e) cr.push(e);
      rivers = [];
      if (cr.length > 0) {
        const cx = i * RIVER_CELL, cz = j * RIVER_CELL;
        const jx = cx + (hash01(this.seed, 210, i, j) - 0.5) * RIVER_CELL * 0.4;
        const jz = cz + (hash01(this.seed, 211, i, j) - 0.5) * RIVER_CELL * 0.4;
        const jw = cr.reduce((m, c) => Math.max(m, c.w), 0);
        for (let k = 0; k < cr.length; k++) {
          const c = cr[k];
          const mx = (c.x + jx) / 2, mz = (c.z + jz) / 2;
          const dx = jx - c.x, dz = jz - c.z, L = Math.hypot(dx, dz) || 1;
          const off = (hash01(this.seed, 212, i, j, k) - 0.5) * L * 0.5;
          const m2x = mx - dz / L * off, m2z = mz + dx / L * off;
          const q1 = { x: c.x + dx * 0.25 + (hash01(this.seed, 213, i, j, k) - 0.5) * 80, z: c.z + dz * 0.25 + (hash01(this.seed, 214, i, j, k) - 0.5) * 80 };
          const ctrl: V2[] = [{ x: c.x, z: c.z }, q1, { x: m2x, z: m2z }, { x: jx, z: jz }];
          const pts = catmull(ctrl, 14);
          rivers.push(this.finish(`r${i},${j},${k}`, pts, (t) => c.w + (jw - c.w) * t, () => c.depth, false, cr.length === 1));
        }
      }
    }
    this.cells.set(key, rivers);
    return rivers;
  }

  /** Compute cumulative length, bounds and levels (endpoint levels pinned to low()). */
  finish(id: string, pts: V2[], widthAt: (t: number) => number, depthAt: (t: number) => number, authored: boolean, springEnd = false, levelOverride?: (t: number, s: number) => number): River {
    const cum = cumulative(pts);
    const L = cum[cum.length - 1] || 1;
    const width = pts.map((_, i) => widthAt(cum[i] / L) * (springEnd ? 1 - 0.6 * smoothstep(0.7, 1, cum[i] / L) : 1));
    const depth = pts.map((_, i) => depthAt(cum[i] / L));
    let level: number[];
    if (levelOverride) level = pts.map((_, i) => levelOverride(cum[i] / L, cum[i]));
    else {
      const raw = pts.map(p => this.low(p.x, p.z));
      // smooth, keeping ends pinned for edge agreement
      level = raw.slice();
      for (let pass = 0; pass < 6; pass++) {
        const nx = level.slice();
        for (let k = 1; k < level.length - 1; k++) nx[k] = (level[k - 1] + level[k] * 2 + level[k + 1]) / 4;
        level = nx;
      }
      level[0] = raw[0]; level[level.length - 1] = raw[raw.length - 1];
    }
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
    return { id, pts, cum, width, depth, level, minX, minZ, maxX, maxZ, authored };
  }

  private ensureBuckets(i: number, j: number) {
    const key = i + ',' + j;
    if (this.bucketCells.has(key)) return;
    this.bucketCells.add(key);
    for (const r of this.riversInCell(i, j)) {
      for (let s = 0; s < r.pts.length - 1; s++) {
        const a = r.pts[s], b = r.pts[s + 1];
        const m = Math.max(r.width[s], r.width[s + 1]) / 2 + INFLUENCE;
        const x0 = Math.floor((Math.min(a.x, b.x) - m) / BUCKET), x1 = Math.floor((Math.max(a.x, b.x) + m) / BUCKET);
        const z0 = Math.floor((Math.min(a.z, b.z) - m) / BUCKET), z1 = Math.floor((Math.max(a.z, b.z) + m) / BUCKET);
        for (let bx = x0; bx <= x1; bx++) for (let bz = z0; bz <= z1; bz++) {
          const bk = bx + ',' + bz;
          let arr = this.buckets.get(bk);
          if (!arr) { arr = []; this.buckets.set(bk, arr); }
          arr.push({ r, seg: s });
        }
      }
    }
  }

  /** Nearest river (within influence) at a point. */
  query(x: number, z: number): RiverHit | null {
    const ci = Math.round(x / RIVER_CELL), cj = Math.round(z / RIVER_CELL);
    // a river reaching this bucket may belong to a neighbouring cell
    const fx = x / RIVER_CELL - ci, fz = z / RIVER_CELL - cj;
    this.ensureBuckets(ci, cj);
    if (Math.abs(fx) > 0.4) this.ensureBuckets(ci + Math.sign(fx), cj);
    if (Math.abs(fz) > 0.4) this.ensureBuckets(ci, cj + Math.sign(fz));
    if (Math.abs(fx) > 0.4 && Math.abs(fz) > 0.4) this.ensureBuckets(ci + Math.sign(fx), cj + Math.sign(fz));
    const arr = this.buckets.get(Math.floor(x / BUCKET) + ',' + Math.floor(z / BUCKET));
    if (!arr) return null;
    let best: RiverHit | null = null;
    let bestScore = Infinity;
    for (const { r, seg } of arr) {
      const a = r.pts[seg], b = r.pts[seg + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - a.x) * dx + (z - a.z) * dz) / l2 : 0;
      t = clamp(t, 0, 1);
      const cx = a.x + dx * t, cz = a.z + dz * t;
      const d = Math.hypot(x - cx, z - cz);
      const halfW = (r.width[seg] + (r.width[seg + 1] - r.width[seg]) * t) / 2;
      const score = d - halfW;
      if (score < bestScore) {
        bestScore = score;
        best = {
          river: r, d, s: r.cum[seg] + (r.cum[seg + 1] - r.cum[seg]) * t, halfW,
          depth: r.depth[seg] + (r.depth[seg + 1] - r.depth[seg]) * t,
          level: r.level[seg] + (r.level[seg + 1] - r.level[seg]) * t, cx, cz, seg,
          side: dx * (z - a.z) - dz * (x - a.x),
        };
      }
    }
    if (best && best.d > best.halfW + INFLUENCE) return null;
    return best;
  }

  /** Flow direction (unit, downstream = increasing s) */
  flowDir(h: RiverHit): V2 {
    const r = h.river, a = r.pts[h.seg], b = r.pts[h.seg + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / L, z: (b.z - a.z) / L };
  }
}

export const RIVER_INFLUENCE = INFLUENCE;
export { polyDist };
