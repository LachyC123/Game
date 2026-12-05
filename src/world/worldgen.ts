// WorldGen: the single deterministic description of the world. Pure (no rendering),
// usable in the main thread, in workers and in node tools.
import { Noise, streamSeed, hash01, Rng, hashInts } from '../core/rng';
import { smoothstep, clamp, V2 } from '../core/math';
import { Provinces, provinceRelief, blendNum, blendRGB, ProvinceBlend } from './provinces';
import { RiverNet, River, RiverHit, RIVER_CELL } from './rivers';
import { reachRelief, REACH_RIVER_PTS, reachRiverWidth, reachRiverDepth, reachLevelAt, reachPoolLevel, L } from './reach';
import { Surface, SitePlan, WaterDef, GroundPatch, inRect } from './types';
import { planDistrict, DISTRICT, District, routeSurface, routeHeight } from './planner';

export const GENERATOR_VERSION = 5;
/** No site's radius exceeds this (checked by tools/sample-sites.ts). */
export const MAX_SITE_RADIUS = 160;
export const DEFAULT_SEED = 1717;

export class WorldGen {
  readonly seed: number;
  readonly n: Noise;      // relief
  readonly nd: Noise;     // detail / surface
  readonly provinces: Provinces;
  readonly rivers: RiverNet;
  private districts = new Map<string, District>();
  private planning = new Set<string>();

  constructor(seed = DEFAULT_SEED) {
    this.seed = seed;
    this.n = new Noise(streamSeed(seed, 'terrain'));
    this.nd = new Noise(streamSeed(seed, 'surface'));
    this.provinces = new Provinces(streamSeed(seed, 'provinces'), new Noise(streamSeed(seed, 'province-warp')));
    this.rivers = new RiverNet(streamSeed(seed, 'routes-rivers'), (x, z) => this.low(x, z), (i, j) => this.authoredRivers(i, j));
  }

  // ------------------------------------------------------------------ relief
  /** Very low frequency datum used for river levels. */
  low(x: number, z: number): number {
    const b = this.provinces.blend(x, z);
    let base = blendNum(b.cells, b.weights, t => t.base);
    base += this.n.n2(x / 2600, z / 2600) * 3;
    const r = Math.hypot(x, z);
    const reach = 1 - smoothstep(500, 1100, r);
    return base * (1 - reach) + L * reach;
  }

  natural(x: number, z: number, b?: ProvinceBlend): number {
    b = b ?? this.provinces.blend(x, z);
    let h = 0;
    for (let i = 0; i < b.cells.length; i++) h += provinceRelief(b.cells[i].type, this.n, x, z) * b.weights[i];
    if (Math.abs(x) < 950 && Math.abs(z) < 950) h = reachRelief(x, z, this.n, h);
    return h;
  }

  private authoredRivers(i: number, j: number): River[] | null {
    if (i !== 0 || j !== 0) return null;
    const pts = REACH_RIVER_PTS;
    const e = pts[0], x = pts[pts.length - 1];
    const lowA = this.low(e.x, e.z), lowB = this.low(x.x, x.z);
    const r = this.rivers.finish('reach', pts, () => 0, () => 0, true, false, (t) => reachLevelAt(t, lowA, lowB));
    r.width = pts.map(p => reachRiverWidth(p.z) * (p.z > 400 ? 1.0 : 1));
    r.depth = pts.map(p => reachRiverDepth(p.z));
    return [r];
  }

  river(x: number, z: number): RiverHit | null { return this.rivers.query(x, z); }

  private carve(h: number, hit: RiverHit | null): number {
    if (!hit) return h;
    const { d, halfW, depth, level } = hit;
    let f: number;
    if (d < halfW) {
      const t = d / halfW;
      f = level - 0.12 - depth * Math.pow(1 - t * t, 0.65);
    } else f = level - 0.12 + (d - halfW) * 0.16;
    const valleyW = 8 + halfW * 1.2;
    const k = smoothstep(halfW + 1, halfW + valleyW, d);
    let out = f * (1 - k) + h * k;
    if (d >= halfW + 1.5) out = Math.max(out, level + 0.12);
    return out;
  }

  /** Height before sites (used by planners). */
  baseHeight(x: number, z: number): number {
    return this.carve(this.natural(x, z), this.river(x, z));
  }

  // ------------------------------------------------------------ districts
  district(i: number, j: number): District {
    const k = i + ',' + j;
    let d = this.districts.get(k);
    if (d) return d;
    if (this.planning.has(k)) throw new Error('district planning cycle ' + k);
    this.planning.add(k);
    d = planDistrict(this, i, j);
    this.planning.delete(k);
    this.districts.set(k, d);
    if (this.districts.size > 400) {
      // evict oldest (Map preserves insertion order)
      const first = this.districts.keys().next().value as string;
      this.districts.delete(first);
    }
    return d;
  }

  /** Districts whose sites could influence (x,z). */
  nearbyDistricts(x: number, z: number): District[] {
    const i = Math.floor(x / DISTRICT), j = Math.floor(z / DISTRICT);
    const fx = x / DISTRICT - i, fz = z / DISTRICT - j;
    const out: District[] = [this.district(i, j)];
    const si = fx < 0.5 ? -1 : 1, sj = fz < 0.5 ? -1 : 1;
    out.push(this.district(i + si, j), this.district(i, j + sj), this.district(i + si, j + sj));
    return out;
  }

  sitesNear(x: number, z: number, r: number): SitePlan[] {
    const out: SitePlan[] = [];
    // a site belongs to the district holding its centre but can reach across the border,
    // so scan far enough to catch the widest site whose footprint touches the query
    const m = r + MAX_SITE_RADIUS;
    const i0 = Math.floor((x - m) / DISTRICT), i1 = Math.floor((x + m) / DISTRICT);
    const j0 = Math.floor((z - m) / DISTRICT), j1 = Math.floor((z + m) / DISTRICT);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      for (const s of this.district(i, j).sites) if (Math.hypot(s.x - x, s.z - z) < r + s.radius) out.push(s);
    }
    return out;
  }

  // --------------------------------------------------------- final height
  patchAt(x: number, z: number): GroundPatch | null {
    for (const d of this.nearbyDistricts(x, z)) for (const s of d.sites) {
      for (const p of s.patches) if (inRect(p, x, z)) return p;
    }
    return null;
  }

  /** Final ground height (NaN where a site opening means 'no ground here'). */
  height(x: number, z: number, usePatches = true): number {
    let h = this.baseHeight(x, z);
    const ds = this.nearbyDistricts(x, z);
    for (const d of ds) {
      for (const r of d.routes) h = routeHeight(r, x, z, h);
    }
    for (const d of ds) for (const s of d.sites) {
      for (const m of s.mods) if (inRect(m, x, z)) h = m.apply(x, z, h);
    }
    if (usePatches) for (const d of ds) for (const s of d.sites) for (const p of s.patches) {
      if (inRect(p, x, z)) { const v = p.height(x, z); return v === null ? NaN : v; }
    }
    return h;
  }

  /** Surface weights (normalised later by the renderer). */
  surface(x: number, z: number, h: number, slope: number, out: Surface) {
    const b = this.provinces.blend(x, z);
    const wet = blendNum(b.cells, b.weights, t => t.wetness);
    const rocky = blendNum(b.cells, b.weights, t => t.rockiness);
    const nd = this.nd;
    const m1 = nd.fbm2(x / 37, z / 37, 3), m2 = nd.n2(x / 11, z / 11);
    out.sedge = clamp(0.55 + m1 * 0.9 + wet * 0.3, 0, 1.5);
    out.olive = clamp(0.5 - m1 * 0.9 + m2 * 0.25, 0, 1.5);
    out.mud = 0; out.gravel = 0; out.path = 0;
    out.rock = smoothstep(0.55 / rocky, 1.05 / rocky, slope) * 4 + smoothstep(0.5, 0.9, nd.n2(x / 19, z / 19)) * 0.6 * rocky * smoothstep(0.25, 0.5, slope);
    // rivers: gravel bed, muddy shoreline
    const hit = this.river(x, z);
    if (hit) {
      const above = h - hit.level;
      if (hit.d < hit.halfW + 0.5) out.gravel += 2.5;
      out.mud += (1 - smoothstep(0.1, 1.2, above)) * 2.2 * (0.6 + 0.4 * m2);
      out.gravel += (1 - smoothstep(0.0, 0.5, above)) * 1.2;
    }
    const pool = this.poolLevel(x, z);
    if (pool !== null) out.mud += (1 - smoothstep(0, 0.35, h - pool)) * 2.0;
    for (const d of this.nearbyDistricts(x, z)) {
      for (const r of d.routes) routeSurface(r, x, z, out);
      for (const s of d.sites) {
        for (const m of s.mods) if (m.surface && inRect(m, x, z)) m.surface(x, z, out);
        for (const p of s.patches) if (p.surface && inRect(p, x, z)) p.surface(x, z, out);
      }
    }
  }

  tint(x: number, z: number) {
    const b = this.provinces.blend(x, z);
    return { grass: blendRGB(b.cells, b.weights, 'grassTint'), dry: blendRGB(b.cells, b.weights, 'drygrassTint'), rock: blendRGB(b.cells, b.weights, 'rockTint'), mud: blendRGB(b.cells, b.weights, 'mudTint') };
  }

  // ----------------------------------------------------------------- water
  poolLevel(x: number, z: number): number | null {
    if (Math.abs(x) < 700 && Math.abs(z) < 700) {
      const r = reachPoolLevel(x, z);
      if (r !== null) return r;
      return null;
    }
    const b = this.provinces.blend(x, z);
    const wet = blendNum(b.cells, b.weights, t => t.wetness);
    if (wet < 0.45) return null;
    return this.low(x, z) - 1.2 + (wet - 0.45) * 5;
  }

  /** Static water surface (rivers, pools, static site water). */
  staticWater(x: number, z: number): { level: number; kind: string; flow: V2; speed: number; tint?: [number, number, number] } | null {
    let best: { level: number; kind: string; flow: V2; speed: number; tint?: [number, number, number] } | null = null;
    const hit = this.river(x, z);
    if (hit && hit.d < hit.halfW + 3) {
      const f = this.rivers.flowDir(hit);
      best = { level: hit.level, kind: 'river', flow: f, speed: 0.6 + 1.2 / Math.max(0.5, hit.depth) * 0.3 };
    }
    const p = this.poolLevel(x, z);
    if (p !== null && (!best || p > best.level)) best = { level: p, kind: 'pool', flow: { x: 0, z: 0 }, speed: 0 };
    for (const d of this.nearbyDistricts(x, z)) for (const s of d.sites) for (const w of s.waters) {
      if (w.dynamic || !inRect(w, x, z)) continue;
      const lv = w.level(x, z, 0);
      if (lv === null) continue;
      if (!best || lv > best.level) {
        const fl = w.flow?.(x, z, 0);
        best = { level: lv, kind: w.kind, flow: fl ? { x: fl.x, z: fl.z } : { x: 0, z: 0 }, speed: fl ? fl.speed : 0, tint: w.tint };
      }
    }
    return best;
  }

  /** All water at a point including dynamic (tide, sluice) water at a time. */
  waterAt(x: number, z: number, time: number): { level: number; kind: string; flow: V2; speed: number } | null {
    let best = this.staticWater(x, z);
    for (const d of this.nearbyDistricts(x, z)) for (const s of d.sites) for (const w of s.waters) {
      if (!w.dynamic || !inRect(w, x, z)) continue;
      const lv = w.level(x, z, time);
      if (lv === null) continue;
      if (!best || lv > best.level) {
        const fl = w.flow?.(x, z, time);
        best = { level: lv, kind: w.kind, flow: fl ? { x: fl.x, z: fl.z } : { x: 0, z: 0 }, speed: fl ? fl.speed : 0 };
      }
    }
    return best;
  }

  /** Is (x,y,z) inside a site's declared underground volume? */
  underground(x: number, y: number, z: number): boolean {
    for (const d of this.nearbyDistricts(x, z)) for (const s of d.sites) {
      if (!s.underground) continue;
      for (const u of s.underground) if (inRect(u, x, z) && y >= u.minY && y <= u.maxY) return true;
    }
    return false;
  }

  provinceAt(x: number, z: number) { return this.provinces.blend(x, z); }
  rng(stream: string, ...addr: number[]) { return new Rng(streamSeed(this.seed, stream, ...addr)); }
  h01(...v: number[]) { return hash01(this.seed, ...v); }
  hi(...v: number[]) { return hashInts(this.seed, ...v); }
}

export { RIVER_CELL, DISTRICT };
