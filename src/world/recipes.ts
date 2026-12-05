// Generated discovery families — the PLANNING half (pure). Each recipe starts from
// a process, decides geometry (footprint, voids, water, access) and records its
// signature so the offline sampler can tell genuinely different experiences apart.
// Builders (rendering) live in src/sites and are looked up by family name.
import { Rng, hash01 } from '../core/rng';
import { V2, clamp, smoothstep, lerp } from '../core/math';
import type { WorldGen } from './worldgen';
import type { Motif } from './planner';
import type { ProvinceCell } from './provinces';
import { SitePlan, TerrainMod, Surface, WaterDef, GroundPatch } from './types';
import { CaveDef, CavePrim, V3, helix, caveVolumes, passageCut } from './shapes';

export interface PlanCtx { w: WorldGen; rng: Rng; x: number; z: number; id: string; motif: Motif; province: ProvinceCell; fail: string }
export interface Recipe { family: string; extraordinary: boolean; radius: number; plan(ctx: PlanCtx): SitePlan | null }

// ------------------------------------------------------------- helpers
export function slopeAt(w: WorldGen, x: number, z: number, r = 6): number {
  const a = w.baseHeight(x + r, z), b = w.baseHeight(x - r, z), c = w.baseHeight(x, z + r), d = w.baseHeight(x, z - r);
  return Math.hypot(a - b, c - d) / (2 * r);
}
function wetAt(w: WorldGen, x: number, z: number) {
  const h = w.river(x, z);
  return h ? h.d - h.halfW : Infinity;
}
/** Oriented flatten pad with smooth skirt. */
export function pad(x: number, z: number, hw: number, hd: number, rot: number, y: number, skirt = 6, surf?: (s: Surface, k: number) => void): TerrainMod {
  const c = Math.cos(rot), s = Math.sin(rot);
  const R = Math.hypot(hw, hd) + skirt + 1;
  return {
    minX: x - R, maxX: x + R, minZ: z - R, maxZ: z + R,
    apply(px, pz, h) {
      const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
      const dx = Math.max(0, Math.abs(lx) - hw), dz = Math.max(0, Math.abs(lz) - hd);
      const k = 1 - smoothstep(0, skirt, Math.hypot(dx, dz));
      return h * (1 - k) + y * k;
    },
    surface: surf ? (px, pz, so) => {
      const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
      const dx = Math.max(0, Math.abs(lx) - hw), dz = Math.max(0, Math.abs(lz) - hd);
      const k = 1 - smoothstep(0, skirt * 0.6, Math.hypot(dx, dz));
      if (k > 0) surf(so, k);
    } : undefined,
  };
}
function base(ctx: PlanCtx, family: string, radius: number, extra: Partial<SitePlan>): SitePlan {
  return {
    id: ctx.id, family, x: ctx.x, z: ctx.z, y: ctx.w.baseHeight(ctx.x, ctx.z), rot: ctx.rng.range(0, Math.PI * 2), radius,
    seed: Math.floor(ctx.rng.next() * 1e9), mods: [], patches: [], waters: [], clear: [], loadRadius: 420, params: { motif: ctx.motif },
    sig: { family, topology: 'open', access: ['walk'], silhouette: family, relation: '', scale: 'small' }, name: family,
    ...extra,
  } as SitePlan;
}
function relationOf(ctx: PlanCtx): string {
  const r = wetAt(ctx.w, ctx.x, ctx.z);
  if (r < 30) return 'riverside';
  const h = ctx.w.baseHeight(ctx.x, ctx.z);
  let higher = 0;
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; if (ctx.w.baseHeight(ctx.x + Math.cos(a) * 60, ctx.z + Math.sin(a) * 60) > h) higher++; }
  return higher <= 1 ? 'summit' : higher >= 5 ? 'hollow' : 'slope';
}

// ------------------------------------------------------------- recipes
const cairn: Recipe = {
  family: 'cairn', extraordinary: false, radius: 8,
  plan(ctx) {
    const { w, x, z, rng } = ctx;
    if (wetAt(w, x, z) < 6) { ctx.fail = 'in river'; return null; }
    const sl = slopeAt(w, x, z, 4);
    if (sl > 0.55) { ctx.fail = 'too steep ' + sl.toFixed(2); return null; }
    const rel = relationOf(ctx);
    const kind = rel === 'summit' ? (rng.chance(0.7) ? 'tower' : 'cairn') : rng.pick(['cairn', 'stone', 'cairn', 'tower']);
    const y = w.baseHeight(x, z);
    const h = kind === 'tower' ? rng.range(8, 12) : rng.range(2, 4);
    const p = base(ctx, 'cairn', kind === 'tower' ? 6 : 3, {
      y, mods: kind === 'tower' ? [pad(x, z, 3.4, 3.4, 0, y, 4, (s, k) => { s.gravel += k; s.path += k * 0.5; })] : [],
      clear: [{ x, z, r: kind === 'tower' ? 6 : 3 }],
      name: kind === 'tower' ? 'A ruined lookout' : kind === 'stone' ? 'A standing stone' : 'A cairn',
    });
    p.params = { ...p.params, kind, h, door: rng.range(0, Math.PI * 2) };
    p.sig = { family: 'cairn', topology: kind === 'tower' ? 'spiral' : 'dead-end', access: kind === 'tower' ? ['climb-stair', 'look-out'] : ['look-out'], silhouette: kind, relation: rel, scale: 'small' };
    return p;
  },
};

const shepherdHut: Recipe = {
  family: 'shepherdHut', extraordinary: false, radius: 12,
  plan(ctx) {
    const { w, x, z, rng, motif } = ctx;
    if (wetAt(w, x, z) < 14) { ctx.fail = 'too close to river'; return null; }
    const sl = slopeAt(w, x, z, 6);
    if (sl > 0.3) { ctx.fail = 'slope ' + sl.toFixed(2); return null; }
    const y = w.baseHeight(x, z) + 0.1;
    const rot = rng.range(0, Math.PI * 2);
    const hw = rng.range(2.0, 2.6), hd = rng.range(2.4, 3.2);
    const pen = rng.chance(0.65), lean = rng.chance(0.4);
    const p = base(ctx, 'shepherdHut', 12, {
      y, rot, mods: [pad(x, z, hw + 4, hd + 4, rot, y, 6, (s, k) => { s.path += k * 0.6; s.mud += k * 0.3; })],
      clear: [{ x, z, r: 7 }], name: 'A shepherd\'s hut',
    });
    p.params = { ...p.params, hw, hd, pen, lean, penR: rng.range(4, 6), roof: motif.roof, stone: motif.stone, hearth: rng.chance(0.8), bunk: rng.chance(0.7) };
    p.sig = { family: 'shepherdHut', topology: 'dead-end', access: ['open-door', 'enter', 'sit'].concat(pen ? ['open-gate'] : []), silhouette: 'hut', relation: relationOf(ctx), scale: 'small' };
    return p;
  },
};

const hamlet: Recipe = {
  family: 'hamlet', extraordinary: false, radius: 30,
  plan(ctx) {
    const { w, x, z, rng, motif } = ctx;
    if (wetAt(w, x, z) < 28) { ctx.fail = 'river'; return null; }
    const sl = slopeAt(w, x, z, 18);
    if (sl > 0.16) { ctx.fail = 'slope ' + sl.toFixed(2); return null; }
    const rot = rng.range(0, Math.PI * 2);
    const c = Math.cos(rot), s = Math.sin(rot);
    const n = rng.int(3, 5);
    const houses: any[] = [];
    const mods: TerrainMod[] = [];
    let along = -((n - 1) / 2) * 9;
    for (let k = 0; k < n; k++) {
      const side = k % 2 === 0 ? 1 : -1;
      const lx = along + rng.range(-1, 1), lz = side * rng.range(6.5, 8.5);
      const hx = x + lx * c - lz * s, hz = z + lx * s + lz * c;
      const hw = rng.range(2.4, 3.4), hd = rng.range(3.0, 4.2);
      const hy = w.baseHeight(hx, hz) + 0.12;
      const two = rng.chance(0.35);
      houses.push({ x: hx, z: hz, y: hy, rot: rot + (side > 0 ? Math.PI : 0) + rng.range(-0.12, 0.12), hw, hd, enter: rng.chance(0.75), two, lived: rng.chance(0.6) });
      mods.push(pad(hx, hz, hw + 1.2, hd + 1.2, rot, hy, 4));
      along += rng.range(8, 11);
    }
    const y = w.baseHeight(x, z);
    mods.unshift(pad(x, z, Math.abs(along) + 4, 3, rot, y, 8, (s, k) => { s.path += k * 2.2; s.mud += k * 0.4; }));
    const p = base(ctx, 'hamlet', 30, { y, rot, mods, clear: houses.map(h => ({ x: h.x, z: h.z, r: Math.max(h.hw, h.hd) + 2 })), name: 'A hamlet' });
    p.params = { ...p.params, houses, well: rng.chance(0.7), lines: rng.int(0, 2), lane: { len: Math.abs(along) + 4 } };
    p.sig = { family: 'hamlet', topology: 'loop', access: ['walk-lane', 'open-door', 'enter'].concat(houses.some(h => h.two) ? ['climb-ladder'] : []), silhouette: 'roofs', relation: relationOf(ctx), scale: 'medium' };
    return p;
  },
};

const cranePool: Recipe = {
  family: 'cranePool', extraordinary: false, radius: 18,
  plan(ctx) {
    const { w, x, z, rng } = ctx;
    const r = wetAt(w, x, z);
    if (r < 10) { ctx.fail = 'in river'; return null; }
    const sl = slopeAt(w, x, z, 10);
    if (sl > 0.12) { ctx.fail = 'slope'; return null; }
    const y = w.baseHeight(x, z);
    const R = rng.range(9, 15), lvl = y - 0.35;
    const mod: TerrainMod = {
      minX: x - R - 6, maxX: x + R + 6, minZ: z - R - 6, maxZ: z + R + 6,
      apply(px, pz, h) {
        const d = Math.hypot((px - x) / R, (pz - z) / (R * 0.75)) + Math.sin(Math.atan2(pz - z, px - x) * 3) * 0.08;
        if (d > 1.4) return h;
        const bed = lvl - 0.75 * (1 - Math.min(1, d) ** 2);
        return lerp(bed, h, smoothstep(0.9, 1.4, d));
      },
      surface(px, pz, s) { const d = Math.hypot((px - x) / R, (pz - z) / (R * 0.75)); if (d < 1.3) s.mud += (1 - smoothstep(0.8, 1.3, d)) * 2.5; },
    };
    const water: WaterDef = { kind: 'pool', dynamic: false, minX: x - R - 2, maxX: x + R + 2, minZ: z - R - 2, maxZ: z + R + 2, level: (px, pz) => (Math.hypot((px - x) / R, (pz - z) / (R * 0.75)) < 1.2 ? lvl : null) };
    const p = base(ctx, 'cranePool', R + 4, { y, mods: [mod], waters: [water], name: 'A pool where cranes feed' });
    p.params = { ...p.params, R, lvl, cranes: rng.int(2, 6), post: rng.chance(0.6) };
    p.sig = { family: 'cranePool', topology: 'open', access: ['wade', 'watch'], silhouette: 'birds', relation: 'wetland', scale: 'small' };
    return p;
  },
};

const ferryPost: Recipe = {
  family: 'ferryPost', extraordinary: true, radius: 30,
  plan(ctx) {
    const { w, rng } = ctx;
    // ferries go where a deep river is: look around the proposed spot before giving up
    let hit = w.river(ctx.x, ctx.z);
    for (let k = 0; k < 24 && (!hit || hit.d > hit.halfW + 60 || hit.halfW < 6 || hit.depth < 0.9); k++) {
      const a = rng.range(0, Math.PI * 2), r = rng.range(30, 170);
      hit = w.river(ctx.x + Math.cos(a) * r, ctx.z + Math.sin(a) * r);
    }
    if (!hit || hit.d > hit.halfW + 60 || hit.halfW < 6 || hit.depth < 0.9) { ctx.fail = 'no deep river near'; return null; }
    const f = w.rivers.flowDir(hit);
    const nx = -f.z, nz = f.x;
    const a = { x: hit.cx + nx * (hit.halfW + 2.5), z: hit.cz + nz * (hit.halfW + 2.5) };
    const b = { x: hit.cx - nx * (hit.halfW + 2.5), z: hit.cz - nz * (hit.halfW + 2.5) };
    const ya = w.baseHeight(a.x, a.z), yb = w.baseHeight(b.x, b.z);
    if (ya < hit.level || yb < hit.level || ya > hit.level + 6 || yb > hit.level + 6) { ctx.fail = 'banks unsuitable'; return null; }
    const rot = Math.atan2(nz, nx);
    const p = base(ctx, 'ferryPost', hit.halfW + 14, {
      x: hit.cx, z: hit.cz, y: hit.level, rot,
      mods: [pad(a.x + nx * 3, a.z + nz * 3, 3, 3, rot, Math.max(ya, hit.level + 0.5), 5, (s, k) => { s.path += k * 2; }), pad(b.x - nx * 3, b.z - nz * 3, 3, 3, rot, Math.max(yb, hit.level + 0.5), 5, (s, k) => { s.path += k * 2; })],
      clear: [{ x: a.x, z: a.z, r: 5 }, { x: b.x, z: b.z, r: 5 }], name: 'A ferry post',
    });
    p.params = { ...p.params, a, b, level: hit.level, halfW: hit.halfW, period: rng.range(110, 160), hut: rng.chance(0.7), lines: rng.int(0, 3) };
    p.sig = { family: 'ferryPost', topology: 'moving-circuit', access: ['board', 'ride', 'dismount', 'hear-ferryman'], silhouette: 'raft', relation: 'river crossing', scale: 'medium' };
    p.loadRadius = 500;
    return p;
  },
};

const millHouse: Recipe = {
  family: 'millHouse', extraordinary: false, radius: 22,
  plan(ctx) {
    const { w, x, z, rng, motif } = ctx;
    if (wetAt(w, x, z) < 25) { ctx.fail = 'river'; return null; }
    const sl = slopeAt(w, x, z, 12);
    if (sl < 0.03 || sl > 0.3) { ctx.fail = 'slope ' + sl.toFixed(2); return null; }
    // the race runs downhill
    const gx = w.baseHeight(x + 4, z) - w.baseHeight(x - 4, z), gz = w.baseHeight(x, z + 4) - w.baseHeight(x, z - 4);
    const rot = Math.atan2(-gz, -gx); // downhill direction
    const c = Math.cos(rot), s = Math.sin(rot);
    const y = w.baseHeight(x, z) + 0.2;
    const len = 34, chW = 1.4, chDepth = 1.6;
    const raceY = (t: number) => y - 0.6 - t * 0.9; // gently falling water surface
    const mod: TerrainMod = {
      minX: x - 26, maxX: x + 26, minZ: z - 26, maxZ: z + 26,
      apply(px, pz, h) {
        const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
        // house platform
        const kp = 1 - smoothstep(0, 5, Math.hypot(Math.max(0, Math.abs(lx) - 6), Math.max(0, Math.abs(lz) - 6)));
        h = h * (1 - kp) + y * kp;
        if (Math.abs(lx) < len / 2) {
          const t = (lx + len / 2) / len;
          const surf = raceY(t);
          const al = Math.abs(lz);
          if (al < chW / 2 + 0.05) return surf - chDepth + 0.5;
          if (al < chW / 2 + 0.6) return Math.max(surf + 0.3, Math.min(h, surf + 0.6));
          // undercroft beside the race (downhill side of the house)
          if (lz > 0 && lz < 3.4 && lx > -2.5 && lx < 3.5) return surf + 0.25;
        }
        return h;
      },
      surface(px, pz, so) {
        const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
        if (Math.abs(lx) < len / 2 && Math.abs(lz) < 1.6) so.rock += 2;
        if (Math.abs(lz + 5.2) < 1.2 && Math.abs(lx) < 9) so.path += 2.5;
      },
    };
    const water: WaterDef = {
      kind: 'channel', dynamic: false, minX: x - 20, maxX: x + 20, minZ: z - 20, maxZ: z + 20,
      level(px, pz) {
        const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
        if (Math.abs(lx) < len / 2 && Math.abs(lz) < chW / 2 + 0.05) return raceY((lx + len / 2) / len);
        return null;
      },
      flow: () => ({ x: c, z: s, speed: 1.8 }),
    };
    const p = base(ctx, 'millHouse', 22, { y, rot, mods: [mod], waters: [water], clear: [{ x, z, r: 9 }], name: 'A kitchen over a millrace' });
    p.params = { ...p.params, len, chW, raceY0: raceY(0), raceY1: raceY(1), hw: 3.6, hd: 4.2, roof: motif.roof, stone: motif.stone, plaster: motif.plaster };
    p.sig = { family: 'millHouse', topology: 'span', access: ['enter', 'step-below-floor', 'open-shutter', 'sit'], silhouette: 'house-over-water', relation: 'its own race', scale: 'small' };
    return p;
  },
};

const walker: Recipe = {
  family: 'walker', extraordinary: true, radius: 140,
  plan(ctx) {
    const { w, x, z, rng } = ctx;
    const ang = rng.range(0, Math.PI * 2), len = rng.range(140, 220);
    const a = { x: x - Math.cos(ang) * len / 2, z: z - Math.sin(ang) * len / 2 };
    const b = { x: x + Math.cos(ang) * len / 2, z: z + Math.sin(ang) * len / 2 };
    // the beast's road bends around obstacles: sample a gentle arc and test footing
    const bend = rng.range(-0.35, 0.35) * len;
    const pts: V2[] = [];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      const off = Math.sin(t * Math.PI) * bend;
      const px = a.x + (b.x - a.x) * t - Math.sin(ang) * off, pz = a.z + (b.z - a.z) * t + Math.cos(ang) * off;
      if (wetAt(w, px, pz) < 4) { ctx.fail = 'road crosses deep river'; return null; }
      if (slopeAt(w, px, pz, 8) > 0.22) { ctx.fail = 'road too steep'; return null; }
      pts.push({ x: px, z: pz });
    }
    const licks = [pts[0], pts[pts.length - 1]];
    const mods: TerrainMod[] = licks.map(l => pad(l.x, l.z, 7, 7, 0, w.baseHeight(l.x, l.z), 9, (s, k) => { s.gravel += k * 2.5; s.mud += k; }));
    mods.push({
      minX: Math.min(a.x, b.x) - Math.abs(bend) - 10, maxX: Math.max(a.x, b.x) + Math.abs(bend) + 10, minZ: Math.min(a.z, b.z) - Math.abs(bend) - 10, maxZ: Math.max(a.z, b.z) + Math.abs(bend) + 10,
      apply: (px, pz, h) => h,
      surface(px, pz, s) {
        let best = Infinity;
        for (let k = 0; k < pts.length - 1; k++) { const dx = pts[k + 1].x - pts[k].x, dz = pts[k + 1].z - pts[k].z; const l2 = dx * dx + dz * dz; const t = clamp(((px - pts[k].x) * dx + (pz - pts[k].z) * dz) / l2, 0, 1); best = Math.min(best, Math.hypot(px - pts[k].x - dx * t, pz - pts[k].z - dz * t)); }
        if (best < 5) { s.path += (1 - smoothstep(2, 5, best)) * 1.6; s.mud += (1 - smoothstep(1, 4, best)) * 0.8; }
      },
    });
    const p = base(ctx, 'walker', len / 2 + 30, { mods, clear: licks.map(l => ({ x: l.x, z: l.z, r: 12 })), name: 'A walking village' });
    p.params = { ...p.params, pts, period: rng.range(520, 720), huts: rng.int(2, 4), species: rng.pick(['moss', 'shell']), scale: rng.range(0.9, 1.15) };
    p.sig = { family: 'walker', topology: 'moving-circuit', access: ['board', 'ride', 'walk-on-back', 'enter-hut', 'dismount'], silhouette: 'walking-hill', relation: 'salt licks ' + Math.round(len) + 'm apart', scale: 'large' };
    p.loadRadius = 1100;
    return p;
  },
};

const drownedLane: Recipe = {
  family: 'drownedLane', extraordinary: true, radius: 60,
  plan(ctx) {
    const { w, x, z, rng } = ctx;
    if (wetAt(w, x, z) < 50) { ctx.fail = 'river too close'; return null; }
    const sl = slopeAt(w, x, z, 20);
    if (sl > 0.14) { ctx.fail = 'slope'; return null; }
    const y = w.baseHeight(x, z);
    const R = rng.range(42, 56);
    const floor = y - 3.2;
    const hi = floor + 3.1, lo = floor - 0.6;
    const rot = rng.range(0, Math.PI * 2);
    const c = Math.cos(rot), s = Math.sin(rot);
    const mod: TerrainMod = {
      minX: x - R - 14, maxX: x + R + 14, minZ: z - R - 14, maxZ: z + R + 14,
      apply(px, pz, h) {
        const d = Math.hypot(px - x, pz - z) / R + 0.06 * Math.sin(Math.atan2(pz - z, px - x) * 4);
        if (d > 1.3) return h;
        const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
        let bed = floor + d * d * 0.9;
        if (Math.abs(lz) < 2.2 && Math.abs(lx) < R * 0.8) bed = floor + 0.05; // the old lane
        return lerp(bed, Math.max(h, hi + 0.6), smoothstep(0.85, 1.3, d));
      },
      surface(px, pz, so) {
        const d = Math.hypot(px - x, pz - z) / R;
        if (d < 1.1) { so.mud += 2.2 * (1 - smoothstep(0.9, 1.1, d)); so.gravel += 0.6; so.olive *= 0.2; so.sedge *= 0.3; }
        const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
        if (d < 1 && Math.abs(lz) < 2.0) { so.path += 3; so.mud *= 0.4; }
      },
    };
    const period = rng.range(420, 600);
    const phase = rng.range(0, 1);
    const tide = (time: number) => {
      const t = ((time / period + phase) % 1 + 1) % 1;
      // high (0–0.35), ebb (0.35–0.5), low (0.5–0.85), flood (0.85–1)
      let k: number;
      if (t < 0.35) k = 1; else if (t < 0.5) k = 1 - smoothstep(0.35, 0.5, t); else if (t < 0.85) k = 0; else k = smoothstep(0.85, 1, t);
      return lo + (hi - lo) * k;
    };
    const water: WaterDef = {
      kind: 'tide', dynamic: true, minX: x - R * 1.25, maxX: x + R * 1.25, minZ: z - R * 1.25, maxZ: z + R * 1.25,
      level: (px, pz, time) => (Math.hypot(px - x, pz - z) < R * 1.22 ? tide(time) : null),
    };
    const houses: any[] = [];
    const n = rng.int(4, 6);
    for (let k = 0; k < n; k++) {
      const lx = (k - (n - 1) / 2) * 11 + rng.range(-1.5, 1.5), side = k % 2 ? 1 : -1, lz = side * rng.range(5.4, 6.6);
      houses.push({ lx, lz, hw: rng.range(2.4, 3.2), hd: rng.range(2.8, 3.6), wallH: rng.range(1.6, 3.8), roof: rng.chance(0.35) });
    }
    const bathAt = rng.int(0, n - 1);
    const tavern = (bathAt + 1 + rng.int(0, n - 2)) % n;
    const p = base(ctx, 'drownedLane', R + 12, { y: floor, rot, mods: [mod], waters: [water], clear: [{ x, z, r: R }], name: 'A lane the water leaves' });
    p.params = { ...p.params, R, floor, hi, lo, period, phase, houses, bathAt, tavern, causeway: { from: -R * 1.05, to: houses[tavern].lx } };
    p.sig = { family: 'drownedLane', topology: 'cyclical', access: ['walk-when-drained', 'enter-bath', 'climb-stair', 'causeway'], silhouette: 'roofs-in-water', relation: 'salt tide', scale: 'large' };
    p.loadRadius = 600;
    return p;
  },
};

const SPIRAL_R = 6.4;
function sinkholeCave(ctx: PlanCtx, top: number, exit: V2, exitY: number, depth: number, style: string): CaveDef {
  const { x, z, rng } = ctx;
  const prims: CaveDef['prims'] = [];
  const bottom = top - depth;
  const route: V3[] = [];
  if (style === 'spiral') {
    prims.push({ t: 'shaft', c: { x, y: 0, z }, r: 2.8, top: top + 6, bottom: bottom - 0.2 });
    const turns = depth / 13;
    // the spiral ends facing the way out, so you step off the ramp toward the passage instead
    // of having to walk round its low last turn
    void rng.range(0, 6);
    const endAng = Math.atan2(exit.z - z, exit.x - x), startAng = endAng - turns * Math.PI * 2;
    // and it starts at the height of the actual (sagging) ground at the rim where you step in
    const ca = Math.cos(startAng), sa = Math.sin(startAng);
    const ground = (r: number) => ctx.w.baseHeight(x + ca * r, z + sa * r) - (1 - smoothstep(SPIRAL_R, SPIRAL_R + 6, r)) * 1.4;
    const outY = ground(SPIRAL_R + 1.4), rimY = ground(SPIRAL_R);
    const hx = helix({ x, y: 0, z }, 4.6, rimY + 0.7, bottom + 0.6, turns, startAng, Math.ceil(turns * 18));
    for (let i = 0; i < hx.length - 1; i++) prims.push({ t: 'tunnel', a: hx[i], b: hx[i + 1], r: 2.0, ry: 2.0, ledge: 1.6 });
    const ent: V3 = { x: x + ca * (SPIRAL_R + 1.4), y: outY + 1.1, z: z + sa * (SPIRAL_R + 1.4) };
    prims.push({ t: 'tunnel', a: ent, b: hx[0], r: 1.9, floor: [outY - 0.05, hx[0].y - 1.1] });
    route.push({ x: ent.x, y: outY, z: ent.z }, ...hx.map(p => ({ x: p.x, y: p.y - 1.1, z: p.z })));
  } else {
    // a sloping cleft: a straight descending gallery from a collapsed doline
    const ang = rng.range(0, Math.PI * 2);
    const a: V3 = { x: x + Math.cos(ang) * 6, y: top + 1, z: z + Math.sin(ang) * 6 };
    prims.push({ t: 'shaft', c: { x, y: 0, z }, r: 4.2, top: top + 6, bottom: bottom - 0.2 });
    prims.push({ t: 'tunnel', a, b: { x: x - Math.cos(ang) * 4, y: bottom + 1.5, z: z - Math.sin(ang) * 4 }, r: 2.4, ry: 2.6 });
    route.push({ x: a.x, y: a.y - 0.8, z: a.z }, { x: x - Math.cos(ang) * 4, y: bottom + 0.2, z: z - Math.sin(ang) * 4 });
  }
  const room: V3 = { x: x + (exit.x - x) * 0.15, y: bottom + 3, z: z + (exit.z - z) * 0.15 };
  prims.push({ t: 'room', c: room, rx: rng.range(6, 9), ry: rng.range(4.5, 6.5), rz: rng.range(6, 9), floor: bottom - 0.2 });
  if (style !== 'spiral') route.push({ x: room.x, y: bottom + 0.2, z: room.z });
  // passage to daylight: a level run from the middle of the room to its wall at the room's
  // own floor height (so there is no ledge where the room's curved wall meets the passage),
  // then a climb in five legs
  const steps = 5;
  const roomPrim = prims[prims.length - 1] as Extract<CavePrim, { t: 'room' }>;
  const edx = exit.x - room.x, edz = exit.z - room.z, eL = Math.hypot(edx, edz);
  const edge = Math.min(roomPrim.rx, roomPrim.rz) * 0.85;
  const startY = bottom + 0.9; // axis height whose default floor (axis − 0.55·ry) meets the room floor
  const door: V3 = { x: room.x + edx / eL * edge, y: startY, z: room.z + edz / eL * edge };
  prims.push({ t: 'tunnel', a: { x: room.x, y: startY, z: room.z }, b: door, r: 1.9, ry: 2.0, floor: [bottom - 0.2, bottom - 0.2] });
  route.push({ x: door.x, y: bottom - 0.1, z: door.z });
  let prev: V3 = door;
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    const off = Math.sin(t * Math.PI) * rng.range(-6, 6);
    const dx = exit.x - door.x, dz = exit.z - door.z, L = Math.hypot(dx, dz);
    const p: V3 = { x: door.x + dx * t - dz / L * off, y: lerp(startY, exitY + 1.3, smoothstep(0, 1, t)), z: door.z + dz * t + dx / L * off };
    prims.push({ t: 'tunnel', a: prev, b: p, r: 1.8, ry: 2.0 });
    route.push({ x: p.x, y: p.y - 1.1, z: p.z });
    prev = p;
  }
  // push out past the hillside so the slit is open
  const dx = exit.x - room.x, dz = exit.z - room.z, L = Math.hypot(dx, dz);
  const out: V3 = { x: exit.x + dx / L * 5, y: exitY + 1.3, z: exit.z + dz / L * 5 };
  prims.push({ t: 'tunnel', a: prev, b: out, r: 1.5, ry: 1.9 });
  route.push({ x: out.x, y: exitY + 0.2, z: out.z });
  const min = { x: Math.min(x, exit.x) - 16, y: bottom - 6, z: Math.min(z, exit.z) - 16 };
  const max = { x: Math.max(x, exit.x) + 16, y: top + 4, z: Math.max(z, exit.z) + 16 };
  return { id: ctx.id, prims, min, max, noiseAmp: 0.75, seed: Math.floor(rng.next() * 1e6), route, entrances: [{ name: 'shaft', p: route[0] }, { name: 'daylight', p: route[route.length - 1] }] };
}

const sinkhole: Recipe = {
  family: 'sinkhole', extraordinary: true, radius: 40,
  plan(ctx) {
    const { w, x, z, rng } = ctx;
    if (wetAt(w, x, z) < 50) { ctx.fail = 'river'; return null; }
    if (slopeAt(w, x, z, 8) > 0.3) { ctx.fail = 'steep'; return null; }
    const top = w.baseHeight(x, z);
    // look for a lower hillside within reach for the daylight exit
    let best: { p: V2; y: number } | null = null;
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2, r = 50 + (k % 3) * 10;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const y = w.baseHeight(px, pz);
      if (wetAt(w, px, pz) < 8) continue;
      if (y < top - 7 && (!best || y < best.y)) best = { p: { x: px, z: pz }, y };
    }
    if (!best) { ctx.fail = 'no lower ground for a daylight exit'; return null; }
    const depth = clamp(top - best.y + rng.range(6, 12), 12, 28);
    const style = rng.chance(0.6) ? 'spiral' : 'cleft';
    const cave = sinkholeCave(ctx, top, best.p, best.y, depth, style);
    const R = style === 'spiral' ? SPIRAL_R : 7.2;
    const rimPatch: GroundPatch = {
      minX: Math.floor(x - 14), maxX: Math.ceil(x + 14), minZ: Math.floor(z - 14), maxZ: Math.ceil(z + 14), res: 0.5,
      height: (px, pz) => { const d = Math.hypot(px - x, pz - z); if (d < R) return null; return w.baseHeight(px, pz) - (1 - smoothstep(R, R + 6, d)) * 1.4; },
      under: (px, pz) => w.baseHeight(px, pz) - 1.4,
      surface: (px, pz, s) => { const d = Math.hypot(px - x, pz - z); s.rock += (1 - smoothstep(R - 1, R + 2.5, d)) * 3; },
    };
    const ex = best.p, dx = ex.x - x, dz = ex.z - z, L = Math.hypot(dx, dz);
    // the way out: thin ground over the last legs is cut to a trench or an open slit
    const cut = passageCut((px, pz) => w.baseHeight(px, pz), cave.route.slice(-5));
    const exitPatch: GroundPatch = { minX: cut.minX, maxX: cut.maxX, minZ: cut.minZ, maxZ: cut.maxZ, res: 0.5, height: cut.height, under: cut.under, surface: (px, pz, s) => { s.rock += 1.6 * cut.rock(px, pz); } };
    const p = base(ctx, 'sinkhole', 40, {
      y: top, patches: [rimPatch, exitPatch], clear: [{ x, z, r: R + 3 }, { x: ex.x, z: ex.z, r: 5 }], name: 'A sinkhole',
      underground: caveVolumes(cave).map(v => ({ ...v, maxY: Math.max(v.maxY, top + 30) })),
    });
    p.params = { ...p.params, cave, style, depth, exit: ex, garden: rng.chance(0.7), pool: rng.chance(0.75) };
    p.sig = { family: 'sinkhole', topology: style === 'spiral' ? 'spiral' : 'through', access: style === 'spiral' ? ['spiral-descent', 'walk', 'exit-daylight'] : ['descend-cleft', 'walk', 'exit-daylight'], silhouette: 'pit', relation: 'hillside ' + Math.round(L) + 'm away', scale: 'medium' };
    p.loadRadius = 300;
    return p;
  },
};

const ribs: Recipe = {
  family: 'ribs', extraordinary: true, radius: 45,
  plan(ctx) {
    const { w, x, z, rng } = ctx;
    if (wetAt(w, x, z) < 15) { ctx.fail = 'river'; return null; }
    const ang = rng.range(0, Math.PI * 2), len = rng.range(40, 66);
    const pts: { x: number; z: number; y: number }[] = [];
    const n = rng.int(8, 13);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const px = x + Math.cos(ang) * (t - 0.5) * len + Math.sin(t * 3 + ang) * 3, pz = z + Math.sin(ang) * (t - 0.5) * len;
      if (slopeAt(w, px, pz, 5) > 0.4) { ctx.fail = 'broken ground'; return null; }
      pts.push({ x: px, z: pz, y: w.baseHeight(px, pz) });
    }
    const head = pts[0];
    const p = base(ctx, 'ribs', len / 2 + 12, {
      mods: [pad(head.x, head.z, 5, 5, ang, head.y + 0.1, 5, (s, k) => { s.gravel += k; })],
      clear: [{ x: head.x, z: head.z, r: 7 }], name: 'Ribs of something enormous',
    });
    p.params = { ...p.params, pts, ang, span: rng.range(9, 13), lean: rng.range(-0.25, 0.25), skull: true, bone: rng.pick(['bone', 'bone', 'fossil']) };
    p.sig = { family: 'ribs', topology: 'span', access: ['walk-under', 'enter-skull', 'walk-spine'], silhouette: 'arches', relation: relationOf(ctx), scale: 'large' };
    p.loadRadius = 700;
    return p;
  },
};

const balconies: Recipe = {
  family: 'balconies', extraordinary: true, radius: 50,
  plan(ctx) {
    const { w, x, z, rng } = ctx;
    if (wetAt(w, x, z) < 40) { ctx.fail = 'river'; return null; }
    if (slopeAt(w, x, z, 20) > 0.25) { ctx.fail = 'steep'; return null; }
    const y = w.baseHeight(x, z);
    const rot = rng.range(0, Math.PI * 2);
    const c = Math.cos(rot), s = Math.sin(rot);
    const len = rng.range(90, 140), half = rng.range(7, 10), depth = rng.range(12, 18);
    const floor = y - depth;
    const mod: TerrainMod = {
      minX: x - len / 2 - 25, maxX: x + len / 2 + 25, minZ: z - len / 2 - 25, maxZ: z + len / 2 + 25,
      apply(px, pz, h) {
        const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
        const along = 1 - smoothstep(len / 2 - 25, len / 2, Math.abs(lx));
        const wob = Math.sin(lx * 0.07) * 2.2;
        const d = Math.abs(lz - wob);
        if (along <= 0) return h;
        // a ravine with near-vertical walls and a narrow stream floor
        const wall = smoothstep(half - 1.2, half + 0.8, d);
        const f = floor + Math.min(d, 2) * 0.4;
        const rim = Math.max(h, y);
        const inner = lerp(f, rim, wall);
        return lerp(h, inner, along);
      },
      surface(px, pz, so) {
        const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
        const d = Math.abs(lz - Math.sin(lx * 0.07) * 2.2);
        if (d < half + 1 && Math.abs(lx) < len / 2) so.rock += 5;
      },
    };
    const p = base(ctx, 'balconies', len / 2 + 10, { y, rot, mods: [mod], name: 'Speaking balconies' });
    p.params = { ...p.params, len, half, depth, floor, drop: rng.range(4, 7), style: rng.pick(['carved', 'timber']) };
    p.sig = { family: 'balconies', topology: 'paired', access: ['descend-stair', 'call', 'hear-echo'], silhouette: 'gorge', relation: 'across a ravine', scale: 'medium' };
    p.loadRadius = 500;
    return p;
  },
};

const windOrgan: Recipe = {
  family: 'windOrgan', extraordinary: true, radius: 22,
  plan(ctx) {
    const { w, x, z, rng } = ctx;
    const rel = relationOf(ctx);
    if (rel !== 'summit' && rel !== 'slope') { ctx.fail = 'needs wind: ' + rel; return null; }
    if (slopeAt(w, x, z, 6) > 0.35) { ctx.fail = 'steep'; return null; }
    const y = w.baseHeight(x, z);
    const n = rng.int(6, 11);
    const pipes: any[] = [];
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2 + rng.range(-0.3, 0.3), r = k === 0 ? 0 : rng.range(3.5, 9);
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      pipes.push({ x: px, z: pz, y: w.baseHeight(px, pz) - 0.5, r: k === 0 ? 2.6 : rng.range(0.7, 1.8), h: k === 0 ? rng.range(15, 20) : rng.range(6, 16), note: rng.pick([0, 3, 5, 7, 10, 12]) });
    }
    const p = base(ctx, 'windOrgan', 16, { y, mods: [pad(x, z, 4, 4, 0, y, 5)], clear: [{ x, z, r: 12 }], name: 'The reed pipes' });
    p.params = { ...p.params, pipes, seam: rng.range(0, Math.PI * 2), base: rng.pick([110, 98, 123, 87]) };
    p.sig = { family: 'windOrgan', topology: 'dead-end', access: ['follow-sound', 'enter-seam', 'listen'], silhouette: 'pipes', relation: rel, scale: 'medium' };
    p.loadRadius = 800;
    return p;
  },
};

const quarry: Recipe = {
  family: 'quarry', extraordinary: false, radius: 30,
  plan(ctx) {
    const { w, x, z, rng } = ctx;
    const sl = slopeAt(w, x, z, 10);
    if (sl < 0.12 || sl > 0.7) { ctx.fail = 'needs a hillside ' + sl.toFixed(2); return null; }
    const gx = w.baseHeight(x + 5, z) - w.baseHeight(x - 5, z), gz = w.baseHeight(x, z + 5) - w.baseHeight(x, z - 5);
    const rot = Math.atan2(gz, gx); // uphill
    const c = Math.cos(rot), s = Math.sin(rot);
    const y = w.baseHeight(x, z);
    const benches = rng.int(3, 4), bw = 6, bh = rng.range(2.8, 3.6), width = rng.range(10, 16);
    const mod: TerrainMod = {
      minX: x - 40, maxX: x + 40, minZ: z - 40, maxZ: z + 40,
      apply(px, pz, h) {
        const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
        if (Math.abs(lz) > width + 6 || lx < -6 || lx > benches * bw + 8) return h;
        const k = Math.max(0, Math.floor(lx / bw));
        let cut = y + Math.min(k, benches) * bh;
        if (lx < 0) cut = y;
        const side = 1 - smoothstep(width - 1, width + 6, Math.abs(lz));
        const endk = 1 - smoothstep(benches * bw, benches * bw + 8, lx);
        const kk = side * endk;
        return Math.min(h, h * (1 - kk) + cut * kk) * 1 + (lx < 0 ? 0 : 0);
      },
      surface(px, pz, so) {
        const lx = (px - x) * c + (pz - z) * s, lz = -(px - x) * s + (pz - z) * c;
        if (Math.abs(lz) < width + 1 && lx > -2 && lx < benches * bw + 3) { so.rock += 2.5; so.gravel += 1.5; so.olive *= 0.2; }
      },
    };
    const p = base(ctx, 'quarry', 30, { y, rot, mods: [mod], clear: [{ x, z, r: 14 }], name: 'A blue-veined quarry' });
    p.params = { ...p.params, benches, bw, bh, width, blocks: rng.int(5, 11), winch: rng.chance(0.8) };
    p.sig = { family: 'quarry', topology: 'layered', access: ['climb-benches', 'walk'], silhouette: 'cut-hill', relation: 'source of district stone', scale: 'medium' };
    return p;
  },
};

export const RECIPES: Record<string, Recipe> = { cairn, shepherdHut, hamlet, cranePool, ferryPost, millHouse, walker, drownedLane, sinkhole, ribs, balconies, windOrgan, quarry };

/** District-level decision used by both motif choice and planning: is there a quarry here? */
export function districtHasQuarry(seed: number, i: number, j: number, typeId: string): boolean {
  const p = { chalkDowns: 0.12, birchMoor: 0.1, basaltSteps: 0.08, saltFlats: 0.04, ochreMarsh: 0.03, reach: 0 }[typeId] ?? 0.05;
  return hash01(seed, 4242, i, j) < p;
}

export function planFootbridge(w: WorldGen, id: string, a: V2, b: V2, motif: Motif): SitePlan | null {
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
  if (L < 3 || L > 60) return null;
  const ux = dx / L, uz = dz / L;
  const A = { x: a.x - ux * 3, z: a.z - uz * 3 }, B = { x: b.x + ux * 3, z: b.z + uz * 3 };
  const ya = w.baseHeight(A.x, A.z), yb = w.baseHeight(B.x, B.z);
  const hit = w.river((a.x + b.x) / 2, (a.z + b.z) / 2);
  const deck = Math.max(ya, yb, (hit?.level ?? 0) + 1.2) + 0.3;
  const rot = Math.atan2(uz, ux);
  return {
    id, family: 'footbridge', x: (A.x + B.x) / 2, z: (A.z + B.z) / 2, y: deck, rot, radius: L / 2 + 6, seed: Math.floor(hash01(w.seed, 99, Math.floor(A.x), Math.floor(A.z)) * 1e9),
    mods: [pad(A.x - ux * 2, A.z - uz * 2, 2, 1.6, rot, Math.min(deck, ya + 0.8), 4), pad(B.x + ux * 2, B.z + uz * 2, 2, 1.6, rot, Math.min(deck, yb + 0.8), 4)],
    patches: [], waters: [], clear: [{ x: A.x, z: A.z, r: 3 }, { x: B.x, z: B.z, r: 3 }], loadRadius: 500,
    sig: { family: 'footbridge', topology: 'span', access: ['cross'], silhouette: 'bridge', relation: 'route over river', scale: 'small' },
    name: 'A footbridge', params: { A, B, ya, yb, deck, motif, stone: motif.stone, arch: L > 18 },
  };
}
