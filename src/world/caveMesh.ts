// Cave meshing: sparse surface nets over the cave's signed distance field.
// Only blocks near the cave's primitives are sampled. The void is clipped just
// below the terrain except where the site opens the ground (sinkhole, rift, slit),
// so cave walls never poke through the surface and openings meet daylight.
import { CaveDef, CavePrim, caveSdf, primBox } from './shapes';
import { Noise } from '../core/rng';
import type { WorldGen } from './worldgen';
import { clamp } from '../core/math';

export interface CaveMesh { pos: Float32Array; nrm: Float32Array; col: Float32Array; uv: Float32Array; index: Uint32Array; blocks: number; cells: number }

export function caveField(w: WorldGen, def: CaveDef) {
  const n = new Noise(def.seed);
  const colCache = new Map<number, [number, boolean, boolean]>();
  /** ground clip: [top of the void, is this column an opening] */
  const clipAt = (x: number, z: number): [number, boolean, boolean] => {
    const k = Math.round(x * 4) * 100003 + Math.round(z * 4);
    let v = colCache.get(k);
    if (!v) {
      const h = w.height(x, z, true);
      const under = Number.isNaN(h) ? w.patchAt(x, z)?.under?.(x, z) : undefined;
      if (under !== undefined) v = [under - 0.04, true, false];
      else if (Number.isNaN(h)) {
        // an opening: walls rise to just above the surrounding rim
        let rim = Infinity;
        for (const rr of [0.6, 1.2, 2.0, 3.0, 4.5]) {
          for (let a = 0; a < 8; a++) { const hh = w.height(x + Math.cos(a * 0.785) * rr, z + Math.sin(a * 0.785) * rr, true); if (!Number.isNaN(hh)) rim = Math.min(rim, hh); }
          if (rim < Infinity) break;
        }
        v = [rim < Infinity ? rim - 0.04 : w.baseHeight(x, z) - 1, true, false];
      } else {
        // ground right at the edge of an opening: run the rock floor a little way under the turf
        // (just below it) so there is no crack between the two for a foot to catch in
        let edge = false;
        for (let a = 0; a < 8 && !edge; a++) if (Number.isNaN(w.height(x + Math.cos(a * 0.785) * 0.8, z + Math.sin(a * 0.785) * 0.8, true))) edge = true;
        v = edge ? [h - 0.06, true, true] : [h - 0.35, false, false];
      }
      if (colCache.size > 400000) colCache.clear();
      colCache.set(k, v);
    }
    return v;
  };
  const sub = (prims: CavePrim[]): CaveDef => ({ ...def, prims });
  // Under ordinary ground the cave is capped just below the terrain. In an opening the
  // rock gets its own floor at rim height (so the ground between the rim and the void is
  // solid underfoot), a band of air (wider than two cells, so sampling cannot miss it) above it, then a cap whose faces are dropped.
  const field = (d: CaveDef, x: number, y: number, z: number) => {
    const [top, hole] = clipAt(x, z);
    const c = caveSdf(d, n, x, y, z);
    if (!hole) return Math.max(c, y - top);
    return Math.max(Math.min(c, top - y), y - (top + 1.6));
  };
  return { n, clipAt, sub, d: field };
}

export function buildCaveMesh(w: WorldGen, def: CaveDef, cell = 0.6): CaveMesh {
  const F = caveField(w, def);
  const B = 8;
  const ox = def.min.x, oy = def.min.y, oz = def.min.z;
  const NX = Math.ceil((def.max.x - ox) / cell), NY = Math.ceil((def.max.y - oy) / cell), NZ = Math.ceil((def.max.z - oz) / cell);
  const BX = Math.ceil(NX / B), BY = Math.ceil(NY / B), BZ = Math.ceil(NZ / B);
  const margin = def.noiseAmp * 1.3 + cell * 2;
  const boxes = def.prims.map(p => primBox(p, margin));
  const samples = new Map<number, Float32Array>();
  const S = B + 2; // samples per axis per block (one extra on the + side for cell corners, one for gradients)
  const bkey = (bx: number, by: number, bz: number) => (bz * BY + by) * BX + bx;
  const subs = new Map<number, CaveDef>();
  const voidBlocks = new Set<number>();
  for (let bz = 0; bz < BZ; bz++) for (let by = 0; by < BY; by++) for (let bx = 0; bx < BX; bx++) {
    const x0 = ox + bx * B * cell, y0 = oy + by * B * cell, z0 = oz + bz * B * cell, x1 = x0 + B * cell, y1 = y0 + B * cell, z1 = z0 + B * cell;
    const prims: CavePrim[] = [];
    def.prims.forEach((p, i) => { const b = boxes[i]; if (b[0] <= x1 && b[3] >= x0 && b[1] <= y1 && b[4] >= y0 && b[2] <= z1 && b[5] >= z0) prims.push(p); });
    if (!prims.length) continue;
    const sd = F.sub(prims);
    const arr = new Float32Array(S * S * S);
    let neg = false, pos = false;
    for (let k = 0; k < S; k++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const v = F.d(sd, x0 + i * cell, y0 + j * cell, z0 + k * cell);
      arr[(k * S + j) * S + i] = v;
      if (v < 0) neg = true; else pos = true;
    }
    if (!pos) { voidBlocks.add(bkey(bx, by, bz)); continue; }
    if (!neg) continue;
    samples.set(bkey(bx, by, bz), arr);
    subs.set(bkey(bx, by, bz), sd);
  }
  // sample lookup by global grid coords
  const sample = (gi: number, gj: number, gk: number): number => {
    const bx = Math.floor(gi / B), by = Math.floor(gj / B), bz = Math.floor(gk / B);
    const a = samples.get(bkey(bx, by, bz));
    if (!a) {
      if (voidBlocks.has(bkey(bx, by, bz))) return -1;
      // the corner may live in the previous block's overlap
      for (const [dx, dy, dz] of [[-1, 0, 0], [0, -1, 0], [0, 0, -1], [-1, -1, 0], [-1, 0, -1], [0, -1, -1], [-1, -1, -1]]) {
        const b2 = samples.get(bkey(bx + dx, by + dy, bz + dz));
        if (!b2) continue;
        const li = gi - (bx + dx) * B, lj = gj - (by + dy) * B, lk = gk - (bz + dz) * B;
        if (li < S && lj < S && lk < S) return b2[(lk * S + lj) * S + li];
      }
      return 1; // solid
    }
    return a[((gk - bz * B) * S + (gj - by * B)) * S + (gi - bx * B)];
  };
  const pos: number[] = [], col: number[] = [];
  const vmap = new Map<number, number>();
  const ckey = (i: number, j: number, k: number) => (k * NY + j) * NX + i;
  let cells = 0;
  // vertices: one per sign-changing cell, at the mean of edge crossings
  for (const key of samples.keys()) {
    const bx = key % BX, by = Math.floor(key / BX) % BY, bz = Math.floor(key / (BX * BY));
    for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
      const gi = bx * B + i, gj = by * B + j, gk = bz * B + k;
      const c: number[] = [];
      for (let q = 0; q < 8; q++) c.push(sample(gi + (q & 1), gj + ((q >> 1) & 1), gk + ((q >> 2) & 1)));
      let mn = c[0], mx = c[0]; for (const v of c) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
      if (mn >= 0 || mx < 0) continue;
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
      for (const [a, b] of E) {
        if ((c[a] < 0) === (c[b] < 0)) continue;
        const t = c[a] / (c[a] - c[b]);
        const ax = a & 1, ay = (a >> 1) & 1, az = (a >> 2) & 1, bx2 = b & 1, by2 = (b >> 1) & 1, bz2 = (b >> 2) & 1;
        sx += ax + (bx2 - ax) * t; sy += ay + (by2 - ay) * t; sz += az + (bz2 - az) * t; cnt++;
      }
      const vx = ox + (gi + sx / cnt) * cell, vy = oy + (gj + sy / cnt) * cell, vz = oz + (gk + sz / cnt) * cell;
      vmap.set(ckey(gi, gj, gk), pos.length / 3);
      pos.push(vx, vy, vz);
      cells++;
    }
  }
  // faces: one quad per sign-changing grid edge, between the four cells sharing it
  const idx: number[] = [];
  const clipFace = (a: number, b: number, c: number, d: number, flat: boolean) => {
    const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3] + pos[d * 3]) / 4, cy = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1] + pos[d * 3 + 1]) / 4, cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2] + pos[d * 3 + 2]) / 4;
    const [top, hole, edge] = F.clipAt(cx, cz);
    if (!hole) return false;
    void edge;
    // in an opening: keep the rock floor (horizontal faces, whose vertices can sit a little
    // above the clip line) and the cave walls below the rim; drop the band's side walls (a
    // lip at the rim) and its cap
    return flat ? cy > top + 0.8 : cy > top + 0.05;
  };
  const quad = (a: number | undefined, b: number | undefined, c: number | undefined, d: number | undefined, flip: boolean, flat = false) => {
    if (a === undefined || b === undefined || c === undefined || d === undefined) return;
    if (clipFace(a, b, c, d, flat)) return;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
  for (const key of samples.keys()) {
    const bx = key % BX, by = Math.floor(key / BX) % BY, bz = Math.floor(key / (BX * BY));
    for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
      const gi = bx * B + i, gj = by * B + j, gk = bz * B + k;
      const s0 = sample(gi, gj, gk);
      // +x edge
      const sx = sample(gi + 1, gj, gk);
      if ((s0 < 0) !== (sx < 0) && gj > 0 && gk > 0)
        quad(vmap.get(ckey(gi, gj - 1, gk - 1)), vmap.get(ckey(gi, gj, gk - 1)), vmap.get(ckey(gi, gj, gk)), vmap.get(ckey(gi, gj - 1, gk)), s0 < 0);
      const sy = sample(gi, gj + 1, gk);
      if ((s0 < 0) !== (sy < 0) && gi > 0 && gk > 0)
        quad(vmap.get(ckey(gi - 1, gj, gk - 1)), vmap.get(ckey(gi - 1, gj, gk)), vmap.get(ckey(gi, gj, gk)), vmap.get(ckey(gi, gj, gk - 1)), s0 < 0, true);
      const sz = sample(gi, gj, gk + 1);
      if ((s0 < 0) !== (sz < 0) && gi > 0 && gj > 0)
        quad(vmap.get(ckey(gi - 1, gj - 1, gk)), vmap.get(ckey(gi, gj - 1, gk)), vmap.get(ckey(gi, gj, gk)), vmap.get(ckey(gi - 1, gj, gk)), s0 < 0);
    }
  }
  // normals from faces
  const nv = pos.length / 3;
  const nrm = new Float32Array(nv * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const q of [a, b, c]) { nrm[q * 3] += nx; nrm[q * 3 + 1] += ny; nrm[q * 3 + 2] += nz; }
  }
  const uv = new Float32Array(nv * 2);
  for (let v = 0; v < nv; v++) {
    let nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    nrm[v * 3] = nx; nrm[v * 3 + 1] = ny; nrm[v * 3 + 2] = nz;
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    if (ay > ax && ay > az) { uv[v * 2] = x / 4; uv[v * 2 + 1] = z / 4; } else if (ax > az) { uv[v * 2] = z / 4; uv[v * 2 + 1] = -y / 4; } else { uv[v * 2] = x / 4; uv[v * 2 + 1] = -y / 4; }
    // openness (cheap ambient occlusion), flood-line staining, damp floors
    const probe = F.d(def, x + nx * 1.6, y + ny * 1.6, z + nz * 1.6);
    const open = clamp(-probe / 1.4, 0, 1);
    let r = 0.55 + open * 0.5, g = 0.55 + open * 0.48, b = 0.58 + open * 0.45;
    const flood = Math.abs(y - (def.floodLine ?? -1000));
    if (flood < 0.35) { r *= 0.72; g *= 0.66; b *= 0.55; } else if (flood < 0.6) { r *= 1.12; g *= 1.08; b *= 0.95; }
    if (y < (def.floodLine ?? -1000) - 0.3) { r *= 0.86; g *= 0.84; b *= 0.8; }
    if (ny > 0.7) { r *= 0.92; g *= 0.9; b *= 0.85; }
    col.push(r, g, b);
  }
  return { pos: new Float32Array(pos), nrm, col: new Float32Array(col), uv, index: new Uint32Array(idx), blocks: samples.size, cells };
}
