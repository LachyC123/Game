// Province -> district -> site planning. Pure and deterministic from the address.
import { Rng, streamSeed, hash01 } from '../core/rng';
import { V2, clamp, smoothstep, segDist2 } from '../core/math';
import type { WorldGen } from './worldgen';
import { SitePlan, Surface } from './types';
import { ProvinceCell } from './provinces';
import { RECIPES, PlanCtx, planFootbridge, districtHasQuarry } from './recipes';
import { reachSitePlans, reachRoutes } from './reachSites';

export const DISTRICT = 400;

export interface Motif { stone: string; plaster: string; roof: string; cloth: string; trim: string }
export interface Route { id: string; pts: V2[]; width: number; minX: number; minZ: number; maxX: number; maxZ: number }
export interface DistrictCore { i: number; j: number; province: ProvinceCell; motif: Motif; sites: SitePlan[]; hub: V2; reachCore: boolean; failures: string[] }
export interface District extends DistrictCore { routes: Route[] }

const coreCache = new WeakMap<WorldGen, Map<string, DistrictCore>>();

export function isReachCore(i: number, j: number) {
  const cx = (i + 0.5) * DISTRICT, cz = (j + 0.5) * DISTRICT;
  return Math.hypot(cx, cz) < 640;
}

function motifFor(w: WorldGen, i: number, j: number, prov: ProvinceCell, rng: Rng): Motif {
  const stones = prov.type.stone;
  const plasters = ['limeWhite', 'ochrePlaster', 'rosePlaster', 'greyPlaster'];
  const roofs = ['thatch', 'slate', 'turf', 'shingle'];
  const cloths = ['indigo', 'madder', 'weld', 'undyed'];
  return { stone: rng.pick(stones), plaster: rng.pick(plasters), roof: rng.pick(roofs), cloth: rng.pick(cloths), trim: rng.pick(['blue', 'red', 'green', 'none']) };
}

export function planCore(w: WorldGen, i: number, j: number): DistrictCore {
  let cache = coreCache.get(w);
  if (!cache) { cache = new Map(); coreCache.set(w, cache); }
  const key = i + ',' + j;
  const hit = cache.get(key);
  if (hit) return hit;
  const cx = (i + 0.5) * DISTRICT, cz = (j + 0.5) * DISTRICT;
  const prov = w.provinces.blend(cx, cz).dominant;
  const rng = new Rng(streamSeed(w.seed, 'sites', i, j));
  const motif = motifFor(w, i, j, prov, new Rng(streamSeed(w.seed, 'motif', i, j)));
  const reachCore = isReachCore(i, j);
  // Large-scale relationship: a quarry's blue-veined stone is used by every structure
  // in its own and the four neighbouring districts.
  const q = (a: number, b: number) => !isReachCore(a, b) && districtHasQuarry(w.seed, a, b, w.provinces.blend((a + 0.5) * DISTRICT, (b + 0.5) * DISTRICT).dominant.type.id);
  const hereQuarry = q(i, j);
  if (hereQuarry || q(i + 1, j) || q(i - 1, j) || q(i, j + 1) || q(i, j - 1)) motif.stone = 'blueVein';
  const sites: SitePlan[] = [];
  const failures: string[] = [];
  if (reachCore) {
    for (const s of reachSitePlans(w)) {
      if (Math.floor(s.x / DISTRICT) === i && Math.floor(s.z / DISTRICT) === j) sites.push(s);
    }
  } else {
    // How many places, and of what kind. Extraordinary places are kept sparse.
    const fam = prov.type.families;
    const entries = Object.entries(fam).filter(([f]) => RECIPES[f]);
    const extraordinary = entries.filter(([f]) => RECIPES[f].extraordinary);
    const ordinary = entries.filter(([f]) => !RECIPES[f].extraordinary);
    const wanted: string[] = [];
    if (extraordinary.length && rng.chance(0.62)) wanted.push(rng.weighted(extraordinary.map(([f, wt]) => ({ w: wt, v: f }))));
    if (hereQuarry) wanted.push('quarry');
    const nOrd = rng.int(1, 2);
    for (let k = 0; k < nOrd && ordinary.length; k++) wanted.push(rng.weighted(ordinary.map(([f, wt]) => ({ w: wt, v: f }))));
    let slot = 0;
    for (const family of wanted) {
      const recipe = RECIPES[family];
      let placed: SitePlan | null = null;
      for (let attempt = 0; attempt < 10 && !placed; attempt++) {
        const x = i * DISTRICT + 50 + rng.next() * (DISTRICT - 100);
        const z = j * DISTRICT + 50 + rng.next() * (DISTRICT - 100);
        // spacing from already placed sites
        if (sites.some(s => Math.hypot(s.x - x, s.z - z) < s.radius + recipe.radius + 25)) continue;
        const ctx: PlanCtx = { w, rng: new Rng(streamSeed(w.seed, 'site:' + family, i, j, slot, attempt)), x, z, id: `${family}@${i},${j}#${slot}`, motif, province: prov, fail: '' };
        const p = recipe.plan(ctx);
        if (p) placed = p; else failures.push(`${family}@${i},${j} attempt ${attempt}: ${ctx.fail}`);
      }
      if (!placed && family !== 'cairn') {
        // deterministic safe fallback: a small cairn/lookout that fits nearly anywhere
        const fb = RECIPES.cairn;
        for (let attempt = 0; attempt < 6 && !placed; attempt++) {
          const x = i * DISTRICT + 60 + rng.next() * (DISTRICT - 120), z = j * DISTRICT + 60 + rng.next() * (DISTRICT - 120);
          if (sites.some(s => Math.hypot(s.x - x, s.z - z) < s.radius + 30)) continue;
          const ctx: PlanCtx = { w, rng: new Rng(streamSeed(w.seed, 'site:fallback', i, j, slot, attempt)), x, z, id: `cairn@${i},${j}#${slot}`, motif, province: prov, fail: '' };
          placed = fb.plan(ctx);
          if (placed) placed.notes = [...(placed.notes ?? []), `fallback for ${family}`];
        }
      }
      if (placed) sites.push(placed);
      slot++;
    }
  }
  const hub = sites.length ? { x: sites[0].x, z: sites[0].z } : { x: cx + (hash01(w.seed, 77, i, j) - 0.5) * 200, z: cz + (hash01(w.seed, 78, i, j) - 0.5) * 200 };
  const core: DistrictCore = { i, j, province: prov, motif, sites, hub, reachCore, failures };
  cache.set(key, core);
  if (cache.size > 800) cache.delete(cache.keys().next().value as string);
  return core;
}

function makeRoute(w: WorldGen, id: string, a: V2, b: V2, seed: number): Route {
  const r = new Rng(seed);
  const pts: V2[] = [];
  const n = Math.max(4, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 30));
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
  const nx = -dz / L, nz = dx / L;
  const amp = r.range(10, 40), ph = r.range(0, 6.28), fq = r.range(1, 2.5);
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const off = Math.sin(t * Math.PI * fq + ph) * amp * Math.sin(t * Math.PI);
    pts.push({ x: a.x + dx * t + nx * off, z: a.z + dz * t + nz * off });
  }
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  return { id, pts, width: 1.3, minX: minX - 3, minZ: minZ - 3, maxX: maxX + 3, maxZ: maxZ + 3 };
}

export function planDistrict(w: WorldGen, i: number, j: number): District {
  const core = planCore(w, i, j);
  const routes: Route[] = [];
  const sites = core.sites.slice();
  if (core.reachCore) {
    for (const r of reachRoutes()) {
      const mid = r.pts[Math.floor(r.pts.length / 2)];
      if (Math.floor(mid.x / DISTRICT) === i && Math.floor(mid.z / DISTRICT) === j) routes.push(r);
    }
  } else {
    // a route from this district's hub to east and south neighbours (owned here, so both sides agree)
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const other = planCore(w, i + di, j + dj);
      if (other.reachCore) continue;
      const a = core.hub, b = other.hub;
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 760 || hash01(w.seed, 91, i, j, di) < 0.2) continue;
      const route = makeRoute(w, `route@${i},${j}>${di},${dj}`, a, b, streamSeed(w.seed, 'routes', i, j, di, dj));
      routes.push(route);
      // where a route meets a river too deep to wade, it needs a bridge
      let inRiver = false, enter: V2 | null = null;
      const steps = Math.ceil(dist / 2);
      for (let k = 0; k <= steps; k++) {
        const p = pointAlong(route.pts, k / steps);
        const hit = w.river(p.x, p.z);
        const wet = !!hit && hit.d < hit.halfW + 1.5 && hit.depth > 0.7;
        if (wet && !inRiver) { inRiver = true; enter = p; }
        if (!wet && inRiver && enter) {
          inRiver = false;
          const b2 = planFootbridge(w, `bridge@${route.id}#${k}`, enter, p, core.motif);
          if (b2) sites.push(b2);
          enter = null;
        }
      }
    }
  }
  return { ...core, sites, routes };
}

export function pointAlong(pts: V2[], t: number): V2 {
  const n = pts.length - 1;
  const f = clamp(t, 0, 1) * n, k = Math.min(n - 1, Math.floor(f)), u = f - k;
  return { x: pts[k].x + (pts[k + 1].x - pts[k].x) * u, z: pts[k].z + (pts[k + 1].z - pts[k].z) * u };
}

function routeDist(r: Route, x: number, z: number): number {
  if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) return Infinity;
  let best = Infinity;
  for (let k = 0; k < r.pts.length - 1; k++) {
    const a = r.pts[k], b = r.pts[k + 1];
    const d = segDist2(x, z, a.x, a.z, b.x, b.z).d;
    if (d < best) best = d;
  }
  return best;
}

export function routeSurface(r: Route, x: number, z: number, s: Surface) {
  const d = routeDist(r, x, z);
  if (d > 2.5) return;
  s.path += (1 - smoothstep(r.width * 0.4, r.width * 1.1, d)) * 3.5;
}

export function routeHeight(r: Route, x: number, z: number, h: number) {
  return h; // paths drape over the land; trampled rather than engineered
}
