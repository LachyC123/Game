// Deliberate placements for the Bellwater Reach, expressed through the same
// SitePlan contract that generated recipes use.
import type { WorldGen } from './worldgen';
import { SitePlan, GroundPatch, WaterDef, Surface } from './types';
import { smoothstep, clamp, lerp, V2, segDist2 } from '../core/math';
import { L, BELL, WHEEL, RIFT, SINKHOLE, CAVE_EXIT, CROSSING, GRAZE_E, GRAZE_W } from './reach';
import { bellOuterTop, bellInnerTop, BELL_LIP_R, BELL_LIP_MINOR, BELL_AX, LOFT, CaveDef, V3, helix, caveVolumes, passageCut } from './shapes';
import type { Route } from './planner';
import { SIM } from './simstate';

let cache: SitePlan[] | null = null;
let cacheSeed = -1;

export function reachSitePlans(w: WorldGen): SitePlan[] {
  if (cache && cacheSeed === w.seed) return cache;
  cacheSeed = w.seed;
  cache = [bellPlan(w), terracesPlan(w), crossingPlan(w), cavePlan(w)];
  return cache;
}

// =================================================================== BELL
export function bellHill(w: WorldGen, lx: number, lz: number): number {
  const X = BELL.x + lx, Z = BELL.z + lz;
  let h = w.baseHeight(X, Z) - BELL.floor;
  // apron in front of the mouth, trodden flat by goats
  const ap = (1 - smoothstep(1.5, 13, lx)) * (1 - smoothstep(7, 11, Math.abs(lz))) * smoothstep(-1.5, 0.8, lx);
  h = h * (1 - ap) + (Math.max(0, (lx - 1.5) * 0.12) + 0) * ap;
  // talus heaps hugging the lip (what tipped the bell came down from above)
  for (const s of [1, -1]) {
    const cz = 9.2 * s;
    const dzz = Math.max(0, Math.abs(lz - cz) - 3.2);
    const front = Math.max(0, lx + 0.5);
    const back = Math.max(0, -lx - 2.5);
    const d = Math.hypot(front * 0.62, dzz * 1.05, back * 0.9);
    const heap = 8.15 * (1 - smoothstep(0.0, 8.5, d)) + (s < 0 ? 0 : 0);
    h = Math.max(h, heap - (s > 0 ? 0.25 : 0));
  }
  // the goats' path: their trodden way runs between the heaps, level with the squeeze
  {
    const path = smoothstep(-1.2, 0.6, lx) * (1 - smoothstep(3.6, 6.2, Math.abs(lz - 0.6))) * (1 - smoothstep(9, 15, lx));
    const lvl = Math.max(0, (lx - 1.5) * 0.12);
    h = Math.min(h, h * (1 - path) + lvl * path);
  }
  // north bench along the buried flank up to the loft door ledge
  {
    const inX = smoothstep(-17.6, -16.8, lx) * (1 - smoothstep(-1.5, 2.5, lx));
    const inZ = smoothstep(-15, -11, lz) * (1 - smoothstep(-6.8, -5.6, lz));
    const benchY = LOFT.floor - 0.02 + clamp((lx + 9) / 10, 0, 1) * 0.6;
    h = Math.max(h, h * (1 - inX * inZ) + benchY * inX * inZ);
    // ledge outside the loft door
    const ledge = smoothstep(-17.6, -17.0, lx) * (1 - smoothstep(-8.6, -7.6, lx)) * smoothstep(-7.2, -6.4, lz) * (1 - smoothstep(-3.2, -2.75, lz));
    h = h * (1 - ledge) + (LOFT.floor - 0.02) * ledge;
  }
  // rock bluff behind the crown and loft
  const bluff = smoothstep(-17.2, -18.2, lx) * (1 - smoothstep(5, 9, Math.abs(lz + 0.5)));
  h = Math.max(h, (LOFT.floor + LOFT.wall + 3.2) * bluff + h * (1 - bluff));
  return h;
}

function bellPatchHeight(w: WorldGen, x: number, z: number): number | null {
  const lx = x - BELL.x, lz = z - BELL.z;
  const hill = bellHill(w, lx, lz);
  // mouth ring zone
  if (lx > -0.95 && lx <= 0.8) { // (to where bellOuterTop stops; past it is open ground)
    const az = Math.abs(lz);
    if (az < BELL_LIP_R - BELL_LIP_MINOR + 0.15) return null;
    if (az < BELL_LIP_R + BELL_LIP_MINOR) {
      const top = BELL_AX + Math.sqrt(Math.max(0, (BELL_LIP_R + BELL_LIP_MINOR) ** 2 - az * az));
      return Math.max(hill, top - 0.3) + BELL.floor;
    }
    return hill + BELL.floor;
  }
  const outer = bellOuterTop(lx, lz);
  if (outer > -1e9) {
    if (hill > outer - 0.05) return hill + BELL.floor;
    const inner = bellInnerTop(lx, lz);
    if (inner > -1e9) return null;
    return Math.max(hill, outer - 0.28) + BELL.floor;
  }
  return hill + BELL.floor;
}

function bellPlan(w: WorldGen): SitePlan {
  const patch: GroundPatch = {
    minX: BELL.x - 26, maxX: BELL.x + 14, minZ: BELL.z - 18, maxZ: BELL.z + 18, res: 0.5,
    height: (x, z) => bellPatchHeight(w, x, z),
    surface: (x, z, s) => {
      const lx = x - BELL.x, lz = z - BELL.z;
      // goat-trodden apron and paths
      const ap = (1 - smoothstep(1, 9, lx)) * (1 - smoothstep(4, 8, Math.abs(lz))) * smoothstep(-0.5, 1, lx);
      s.path += ap * 2.5;
      s.gravel += (1 - smoothstep(2, 7, Math.hypot(Math.max(0, lx + 1), Math.max(0, Math.abs(lz) - 8)))) * 1.2;
      const ledge = (lx < -7.5 && lx > -17.6 && lz > -7 && lz < -2.6) ? 1 : 0;
      s.path += ledge * 2;
      if (lx < -17.2) s.rock += 3 * (1 - smoothstep(5, 9, Math.abs(lz + 0.5)));
    },
  };
  return {
    id: 'reach:bell', family: 'buriedBell', x: BELL.x, z: BELL.z, y: BELL.floor, rot: 0, radius: 30, seed: 11,
    mods: [], patches: [patch], waters: [],
    clear: [{ x: BELL.x + 2, z: BELL.z + 4.6, r: 2.5 }, { x: BELL.x + 4, z: BELL.z, r: 6 }, { x: BELL.x - 12, z: BELL.z - 5, r: 6 }],
    sig: { family: 'buriedBell', topology: 'layered', access: ['walk-rim', 'squeeze', 'ring', 'climb', 'open-door', 'open-shutter', 'descend-gully'], silhouette: 'fin', relation: 'ridge, view to river', scale: 'large' },
    name: 'The bell in the ridge', loadRadius: 900, params: {}, authored: true,
  };
}

// ============================================================== TERRACES
// Dye-house on the east bank: terraces of cloth lines, vats, a waterwheel and a
// tailrace that runs under the workshop and vanishes into a rift.
export const DYE = {
  yard: { x0: 50, x1: 58.6, z0: -146, z1: -128.5, y: L + 1.6 },
  shop: { x0: 54, x1: 66, z0: -128.5, z1: -113.5, floor: L + 2.7 },
  trench: { x0: 58.8, x1: 61.4, bottom: L - 0.75, water: L - 0.1 },
  walk: { x0: 57.5, x1: 58.8, y: L + 0.15 },
  spill: { z0: -124.2, z1: -122.6 },
  treadle: { x: 58.15, z: -126.2 },
  recess: { x0: 54.4, x1: 58.8, z0: -120.2, z1: -114.0, y: L + 0.15 },
  glass: { x: 57.2, z: -116.2, s: 1.3 },
  pit: { x0: 58.8, x1: 63.4, z0: -135.2, z1: -128.5 },
  stairDown: { x0: 56.5, x1: 58.6, z0: -131.6, z1: -128.6 }, // yard -> walkway
  dryStair: { x0: 54.6, x1: 56.2, z0: -120.0, z1: -115.0 },  // recess -> workshop
  gate: { x: 50, z: -137.5, w: 2.4 },
  riftSlot: { x0: 56.6, x1: 62.2, z0: -118.2, z1: -106.5 },
  terraceX: [62.5, 71, 80, 89, 98, 106],
  terraceY: [L + 4.6, L + 7.6, L + 10.6, L + 13.6, L + 16.6],
  terraceZ: [-198, -118],
  rampZ: [-122.5, -119.6],
};

function terraceStep(x: number): { k: number; y: number } | null {
  const T = DYE.terraceX;
  for (let k = 0; k < T.length - 1; k++) if (x >= T[k] && x < T[k + 1]) return { k, y: DYE.terraceY[k] };
  return null;
}

function terracesHeight(w: WorldGen, x: number, z: number, h: number): number {
  const [z0, z1] = DYE.terraceZ;
  const inZ = smoothstep(z0 - 6, z0 + 2, z) * (1 - smoothstep(z1 - 1, z1 + 6, z));
  if (inZ <= 0) return h;
  const st = terraceStep(x);
  if (!st) {
    // above the top terrace: blend to hill
    return h;
  }
  let y = st.y;
  // risers are 0.7 m wide steep faces just before each terrace edge (the retaining walls)
  const xr = DYE.terraceX[st.k + 1];
  if (st.k + 1 < DYE.terraceY.length && x > xr - 0.7) y = st.y + (DYE.terraceY[st.k + 1] - st.y) * smoothstep(xr - 0.7, xr, x);
  // stair ramps between terraces at the south end
  if (z > DYE.rampZ[0] && z < DYE.rampZ[1] && st.k + 1 < DYE.terraceY.length && x > xr - 4.6) {
    y = st.y + (DYE.terraceY[st.k + 1] - st.y) * clamp((x - (xr - 4.6)) / 4.6, 0, 1);
  }
  return h * (1 - inZ) + y * inZ;
}

function dyePatchHeight(w: WorldGen, x: number, z: number): number | null {
  const D = DYE;
  const base = w.baseHeight(x, z);
  let h = base;
  // river-side path bench and yard platform
  const plat = L + 1.6;
  const pz = smoothstep(-160, -152, z) * (1 - smoothstep(-106, -98, z));
  const px = smoothstep(43.5, 47.5, x);
  h = h * (1 - pz * px) + plat * pz * px;
  if (x >= 62.5) h = terracesHeight(w, x, z, h);
  // wheel pit
  if (x > D.pit.x0 && x < D.pit.x1 && z > D.pit.z0 && z < D.pit.z1) h = D.trench.bottom;
  // tailrace trench
  if (x > D.trench.x0 && x < D.trench.x1 && z >= D.pit.z1 - 0.2 && z < D.riftSlot.z0) h = D.trench.bottom;
  // lower walkway and recess (under the workshop)
  if (x > D.walk.x0 && x <= D.trench.x0 && z > D.pit.z1 - 2.9 && z < D.recess.z1) h = D.walk.y;
  if (x > D.recess.x0 && x <= D.trench.x0 && z > D.recess.z0 && z < D.recess.z1) h = D.recess.y;
  // spill drain cut across the walkway
  if (x > D.walk.x0 - 1.5 && x <= D.trench.x0 && z > D.spill.z0 && z < D.spill.z1) h = D.walk.y - 0.25;
  // stair from yard down to walkway: a ramp
  if (x > D.stairDown.x0 && x < D.stairDown.x1 && z > D.stairDown.z0 && z < D.stairDown.z1) {
    const t = clamp((z - D.stairDown.z0) / (D.stairDown.z1 - D.stairDown.z0), 0, 1);
    h = plat + (D.walk.y - plat) * t;
  }
  // under the workshop between the walls (dry space west of walkway)
  if (x > D.shop.x0 && x <= D.walk.x0 && z > D.pit.z1 && z < D.recess.z0) h = Math.min(h, plat);
  // a pane of old glass set into the recess floor, over the dark
  if (Math.abs(x - D.glass.x) < D.glass.s / 2 && Math.abs(z - D.glass.z) < D.glass.s / 2) return null;
  // the rift: an opening into the dark
  if (x > D.riftSlot.x0 + 0.7 && x < D.riftSlot.x1 - 0.7 && z > D.riftSlot.z0 + 0.7 && z < D.riftSlot.z1 - 0.7) {
    const inSlot = riftOpen(x, z);
    if (inSlot) return null;
  }
  // the dry ground around the rift outside the workshop
  if (z >= D.shop.z1 && z < D.riftSlot.z1 + 3 && x > 52 && x < 66) h = Math.max(Math.min(h, plat + 0.4), plat - 0.2);
  return h;
}

export function riftOpen(x: number, z: number): boolean {
  // a jagged slot widening southward
  const cx = 59.4 + Math.sin(z * 0.9) * 0.35;
  const half = 1.15 + clamp((z + 116) / 9, 0, 1) * 0.8 + Math.sin(z * 2.3) * 0.15;
  return Math.abs(x - cx) < half && z > -118 && z < -107.3;
}

function terracesPlan(w: WorldGen): SitePlan {
  const D = DYE;
  const terraceMod = {
    minX: 62.5, maxX: 110, minZ: D.terraceZ[0] - 8, maxZ: D.terraceZ[1] + 8,
    apply: (x: number, z: number, h: number) => terracesHeight(w, x, z, h),
    surface: (x: number, z: number, s: Surface) => {
      const st = terraceStep(x);
      if (!st) return;
      const xr = DYE.terraceX[st.k + 1];
      if (x > xr - 0.8 && !(z > DYE.rampZ[0] && z < DYE.rampZ[1])) s.rock += 4;
      else { s.olive += 0.6; s.path += 0.3; }
      if (z > DYE.rampZ[0] - 1 && z < DYE.rampZ[1] + 1) s.path += 2.5;
      // indigo staining near the vats on the second terrace
      if (st.k === 1 && Math.abs(z + 150) < 9) s.mud += 0.8;
    },
  };
  const patch: GroundPatch = {
    minX: 40, maxX: 68, minZ: -160, maxZ: -98, res: 0.5,
    height: (x, z) => dyePatchHeight(w, x, z),
    surface: (x, z, s) => {
      if (x > 46 && x < 50.4 && z > -160 && z < -100) s.path += 2.5;
      if (x > D.yard.x0 && x < D.yard.x1 && z > D.yard.z0 && z < D.yard.z1) { s.path += 1.2; s.gravel += 1.0; s.mud += 0.6; }
      if (x > D.trench.x0 - 1.5 && x < D.pit.x1 && z > D.pit.z0 && z < D.riftSlot.z1) s.rock += 1.5;
    },
  };
  const t = (time: number) => SIM.sluiceClosedUntil > time;
  const waters: WaterDef[] = [
    { // wheel pit and tailrace channel
      kind: 'channel', dynamic: false, minX: D.trench.x0 - 0.1, maxX: D.pit.x1, minZ: D.pit.z0, maxZ: D.riftSlot.z0 + 0.6,
      level: (x, z) => (x > D.trench.x0 && (z < D.pit.z1 ? x < D.pit.x1 : x < D.trench.x1) ? D.trench.water : null),
      flow: () => ({ x: 0, z: 1, speed: 1.4 }), tint: [0.55, 0.62, 0.95],
    },
    { // the spill across the lower walkway — stops while the sluice board is held down
      kind: 'channel', dynamic: true, minX: D.walk.x0 - 1.5, maxX: D.trench.x0 + 0.05, minZ: D.spill.z0, maxZ: D.spill.z1,
      level: (x, z, time) => (t(time) ? null : D.walk.y + 0.22),
      flow: (x, z, time) => (t(time) ? null : { x: -1, z: 0, speed: 3.2 }),
    },
  ];
  // vats on the second terrace (static, dyed)
  const vats: [number, number][] = [[75.5, -146], [75.5, -152.5], [66.6, -150]];
  for (const [vx, vz] of vats) {
    const ty = terraceStep(vx)!.y;
    waters.push({ kind: 'vat', dynamic: false, minX: vx - 1.4, maxX: vx + 1.4, minZ: vz - 1.4, maxZ: vz + 1.4, level: (x, z) => (Math.hypot(x - vx, z - vz) < 1.2 ? ty + 0.55 : null), tint: [0.22, 0.28, 0.62] });
  }
  return {
    id: 'reach:dyehouse', family: 'indigoTerraces', x: 62, z: -140, y: L + 1.6, rot: 0, radius: 50, seed: 12,
    mods: [terraceMod], patches: [patch], waters,
    clear: [{ x: 54, z: -137, r: 9 }, { x: 60, z: -121, r: 9 }, { x: 49, z: -137.5, r: 3 }, { x: 70, z: -121, r: 4 }, { x: 78, z: -121, r: 4 }, { x: 86, z: -121, r: 4 }, { x: 94, z: -121, r: 4 }],
    sig: { family: 'indigoTerraces', topology: 'layered', access: ['walk', 'descend', 'press-treadle', 'cross-when-diverted', 'open-gate', 'sit', 'look-through-glass'], silhouette: 'cloth-lines', relation: 'river, rift below', scale: 'large' },
    name: 'The indigo terraces', loadRadius: 900, params: { vats }, authored: true,
    underground: [{ minX: D.trench.x0 - 3, maxX: D.trench.x1 + 2, minZ: D.pit.z0, maxZ: D.recess.z1, minY: L - 2, maxY: L + 2 }],
  };
}

// ============================================================== CROSSING
export function herdRoute(): { pts: V2[]; kneel: number[] } {
  // west graze -> west kneel -> wade -> east kneel -> across the flats -> far graze, and back
  const out: V2[] = [
    { x: GRAZE_W.x, z: GRAZE_W.z }, { x: -18, z: 90 }, { x: CROSSING.west.x - 4, z: CROSSING.west.z + 4 }, { x: CROSSING.west.x, z: CROSSING.west.z },
    { x: 25, z: 60 }, { x: CROSSING.east.x, z: CROSSING.east.z }, { x: 60, z: 52 }, { x: 95, z: 20 }, { x: 125, z: -22 }, { x: 150, z: -62 }, { x: GRAZE_E.x, z: GRAZE_E.z },
  ];
  return { pts: out, kneel: [3, 5] };
}

function crossingPlan(w: WorldGen): SitePlan {
  const { pts } = herdRoute();
  const trackMod = {
    minX: -70, maxX: 230, minZ: -130, maxZ: 140,
    apply: (x: number, z: number, h: number) => h,
    surface: (x: number, z: number, s: Surface) => {
      let best = Infinity;
      for (let k = 0; k < pts.length - 1; k++) best = Math.min(best, segDist2(x, z, pts[k].x, pts[k].z, pts[k + 1].x, pts[k + 1].z).d);
      if (best < 3.2) { s.mud += (1 - smoothstep(1.0, 3.2, best)) * 2.2; s.path += (1 - smoothstep(0.5, 2.2, best)) * 1.0; }
      for (const k of [CROSSING.west, CROSSING.east]) {
        const d = Math.hypot(x - k.x, z - k.z);
        if (d < 7) s.mud += (1 - smoothstep(3, 7, d)) * 3;
      }
    },
  };
  return {
    id: 'reach:crossing', family: 'lanternHerd', x: 25, z: 60, y: L, rot: 0, radius: 40, seed: 13,
    mods: [trackMod], patches: [], waters: [],
    clear: [{ x: CROSSING.west.x, z: CROSSING.west.z, r: 6 }, { x: CROSSING.east.x, z: CROSSING.east.z, r: 6 }],
    sig: { family: 'lanternHerd', topology: 'moving-circuit', access: ['board', 'ride', 'dismount', 'wade-ford'], silhouette: 'walking-lanterns', relation: 'river crossing, flats', scale: 'large' },
    name: 'The lantern crossing', loadRadius: 1400, params: { route: pts }, authored: true,
  };
}

// =================================================================== CAVE
export function reachCaveDef(w: WorldGen): CaveDef {
  const prims: CaveDef['prims'] = [];
  const sx = SINKHOLE.x, sz = SINKHOLE.z;
  const top = w.baseHeight(sx, sz);
  const bottom = -9.5;
  // the open well and a spiral ledge winding down around it
  prims.push({ t: 'shaft', c: { x: sx, y: 0, z: sz }, r: 3.1, top: top + 6, bottom: bottom - 0.45 });
  const hx = helix({ x: sx, y: 0, z: sz }, 5.0, top - 1.2, bottom + 0.6, 2.6, 0.3, 46);
  for (let i = 0; i < hx.length - 1; i++) prims.push({ t: 'tunnel', a: hx[i], b: hx[i + 1], r: 2.1, ry: 2.0, ledge: 1.6 });
  // entry notch so the ledge meets daylight at the rim
  // it starts right at the rim, where the sagging ground is only a little above the ledge
  const nd = Math.atan2(hx[0].z + 1.5 - sz, hx[0].x + 4 - sx);
  const rimP = { x: sx + Math.cos(nd) * 6.5, z: sz + Math.sin(nd) * 6.5 };
  const rimY = w.baseHeight(rimP.x, rimP.z) - (1 - smoothstep(6.6, 12, 6.6)) * 1.2;
  prims.push({ t: 'tunnel', a: { x: rimP.x, y: rimY + 1.1, z: rimP.z }, b: hx[0], r: 2.0, floor: [rimY - 0.05, hx[0].y - 1.1] });
  const garden: V3 = { x: sx + 5, y: bottom + 3.2, z: sz + 3 };
  prims.push({ t: 'room', c: garden, rx: 9, ry: 6.5, rz: 8, floor: bottom - 0.2 });
  // long gallery east under the river with an old flood shelf
  const g: V3[] = [
    { x: sx + 12, y: bottom + 1.4, z: sz + 6 }, { x: -80, y: -9.0, z: -188 }, { x: -52, y: -9.6, z: -170 },
    { x: -26, y: -10.2, z: -154 }, { x: 0, y: -10.8, z: -140 }, { x: 24, y: -11.4, z: -128 }, { x: 44, y: -11.2, z: -119 },
  ];
  for (let i = 0; i < g.length - 1; i++) {
    const wide = i >= 2 && i <= 3;
    prims.push({ t: 'tunnel', a: g[i], b: g[i + 1], r: wide ? 3.6 : 2.4, ry: wide ? 3.0 : 2.3 });
  }
  // the dark double-height chamber beneath the rift
  const ch: V3 = { x: 59.5, y: -8.5, z: -114 };
  prims.push({ t: 'room', c: ch, rx: 10, ry: 8.5, rz: 9.5, floor: -13.6 });
  // the gallery's last reach down into the chamber, easing to its floor
  const gl = g[g.length - 1];
  prims.push({ t: 'tunnel', a: gl, b: { x: 54.5, y: -11.6, z: -114.6 }, r: 2.4, ry: 2.3, floor: [gl.y - 1.27, -13.6] });
  prims.push({ t: 'slot', c: { x: 59.4, y: 0, z: -112.6 }, hx: 2.2, hz: 5.4, rot: 0, bottom: -9, top: 6 });
  prims.push({ t: 'slot', c: { x: 57.4, y: 0, z: -116.4 }, hx: 1.3, hz: 1.4, rot: 0, bottom: -9, top: 4 });
  // ramp up the north wall to the ledge under the waterwheel
  // a shelf climbing the chamber wall in two legs, kept as rock where it crosses the chamber's air
  const r0: V3 = { x: 63.5, y: -11.8, z: -107.5 }, r1: V3 = { x: 68.2, y: -8.6, z: -114.2 }, r2: V3 = { x: 62.5, y: -4.6, z: -120.2 };
  prims.push({ t: 'tunnel', a: r0, b: r1, r: 1.6, ry: 1.9, floor: [-13.6, -10.3], ledge: 3.5 });
  prims.push({ t: 'tunnel', a: r1, b: r2, r: 1.6, ry: 1.9, floor: [-10.3, -6.2], ledge: 3.5 });
  prims.push({ t: 'room', c: { x: 58.6, y: -4.9, z: -119.2 }, rx: 3.2, ry: 2.0, rz: 2.2, floor: -6.2 });
  // the ledge itself: a shelf of rock standing out over the chamber
  const lb: V3 = { x: 56.6, y: -4.6, z: -119.0 }, ld = Math.hypot(lb.x - r2.x, lb.z - r2.z);
  prims.push({ t: 'tunnel', a: { x: r2.x + (lb.x - r2.x) / ld * 2.2, y: -4.6, z: r2.z + (lb.z - r2.z) / ld * 2.2 }, b: lb, r: 2.1, ry: 1.9, floor: [-6.2, -6.2], ledge: 4 });
  // the way out: rising passage to a slit at the base of the river cliff
  // It curls east under the dry bank and back west to the slit (the river covers everything
  // west of x≈41), climbing at an even grade so it stays a walk, not a scramble.
  const exXZ: [number, number][] = [[52, -110], [59, -104], [58, -95], [52, -90], [47.5, -89.5], [CAVE_EXIT.x + 0.3, CAVE_EXIT.z - 1.5], [CAVE_EXIT.x - 3.2, CAVE_EXIT.z + 0.5]];
  const exD = [0]; for (let i = 1; i < exXZ.length; i++) exD.push(exD[i - 1] + Math.hypot(exXZ[i][0] - exXZ[i - 1][0], exXZ[i][1] - exXZ[i - 1][1]));
  const exTopFloor = L + 0.8, exRun = exD[exXZ.length - 2];
  const exFloor = (i: number) => (i >= exXZ.length - 2 ? exTopFloor - (i - (exXZ.length - 2)) * 0.3 : -13.6 + (exTopFloor + 13.6) * exD[i] / exRun);
  const ex: V3[] = exXZ.map(([x, z], i) => ({ x, y: exFloor(i) + (i >= exXZ.length - 2 ? 0.94 : 1.21), z }));
  for (let i = 0; i < ex.length - 1; i++) prims.push({ t: 'tunnel', a: ex[i], b: ex[i + 1], r: i === ex.length - 2 ? 1.25 : 1.9, ry: i >= ex.length - 2 ? 1.7 : 2.2, floor: [exFloor(i), exFloor(i + 1)], ...(i < 2 ? { ledge: 4 } : {}) });

  const route: V3[] = [
    { x: sx + Math.cos(nd) * 8.5, y: w.baseHeight(sx + Math.cos(nd) * 8.5, sz + Math.sin(nd) * 8.5) - (1 - smoothstep(6.6, 12, 8.5)) * 1.2, z: sz + Math.sin(nd) * 8.5 }, { x: rimP.x, y: rimY, z: rimP.z }, ...hx.map(p => ({ x: p.x, y: p.y - 1.1, z: p.z })),
    { x: garden.x, y: bottom + 0.3, z: garden.z }, ...g.map(p => ({ x: p.x, y: p.y - 1.2, z: p.z })),
    { x: 55, y: -13.2, z: -114 }, { x: 61, y: -13.4, z: -108.5 }, { x: 63.5, y: -13.4, z: -107.5 }, { x: 68.2, y: -10.3, z: -114.2 }, { x: 62.5, y: -6.2, z: -120.2 }, { x: 58.6, y: -6.0, z: -119.2 },
    { x: 62.5, y: -6.2, z: -120.2 }, { x: 68.2, y: -10.3, z: -114.2 }, { x: 63.5, y: -13.4, z: -107.5 }, { x: 55, y: -13.2, z: -112 },
    ...ex.map((p, i) => ({ x: p.x, y: exFloor(i) + 0.1, z: p.z })),
  ];
  return {
    id: 'reach:under', prims, min: { x: -122, y: -16, z: -220 }, max: { x: 72, y: top + 3, z: -78 }, noiseAmp: 0.85, seed: 41, route, floodLine: -8.3,
    entrances: [{ name: 'sinkhole', p: route[0] }, { name: 'ledge', p: { x: 58.6, y: -6.0, z: -119.2 } }, { name: 'cliff slit', p: route[route.length - 1] }],
  };
}

function cavePlan(w: WorldGen): SitePlan {
  const def = reachCaveDef(w);
  const sx = SINKHOLE.x, sz = SINKHOLE.z;
  const sinkPatch: GroundPatch = {
    minX: sx - 14, maxX: sx + 14, minZ: sz - 14, maxZ: sz + 14, res: 0.5,
    height: (x, z) => {
      const d = Math.hypot(x - sx, z - sz);
      const base = w.baseHeight(x, z);
      if (d < 6.6) return null;
      // the ground sags toward the rim
      let h = base - (1 - smoothstep(6.6, 12, d)) * 1.2;
      return h;
    },
    under: (x, z) => w.baseHeight(x, z) - 1.2,
    surface: (x, z, s) => { const d = Math.hypot(x - sx, z - sz); s.rock += (1 - smoothstep(6, 9, d)) * 3; s.gravel += (1 - smoothstep(7, 12, d)); },
  };
  // the cliff slit: thin ground over the last legs is cut to a trench or an open slit
  const cut = passageCut((x, z) => w.baseHeight(x, z), def.route!.slice(-4));
  const exitPatch: GroundPatch = { minX: cut.minX, maxX: cut.maxX, minZ: cut.minZ, maxZ: cut.maxZ, res: 0.5, height: cut.height, under: cut.under, surface: (x, z, s) => { s.rock += 1.8 * cut.rock(x, z); } };
  return {
    id: 'reach:under', family: 'riftCave', x: 0, z: -150, y: -10, rot: 0, radius: 120, seed: 14,
    mods: [], patches: [sinkPatch, exitPatch], waters: [
      { kind: 'pool', dynamic: false, minX: 52, maxX: 68, minZ: -122, maxZ: -104, level: (x, z) => (Math.hypot((x - 60) / 6, (z - 111) / 5) < 1 ? -13.2 : null) },
      { kind: 'pool', dynamic: false, minX: sx - 4, maxX: sx + 4, minZ: sz - 4, maxZ: sz + 4, level: (x, z) => (Math.hypot(x - sx, z - sz) < 3.4 ? -9.8 : null) },
    ],
    clear: [{ x: sx, z: sz, r: 10 }, { x: CAVE_EXIT.x, z: CAVE_EXIT.z, r: 4 }],
    sig: { family: 'riftCave', topology: 'through', access: ['spiral-descent', 'walk', 'climb-ramp', 'squeeze-out'], silhouette: 'sinkhole', relation: 'under the river, beneath the dye-house window', scale: 'large' },
    name: 'Under the reach', loadRadius: 260, authored: true,
    params: {
      cave: def,
      openings: [
        { x: sx, z: sz, top: w.baseHeight(sx, sz), bottom: -9.8, r0: 3.4, r1: 5.2, s: 0.16 },
        { x: 59.6, z: -110.6, top: L + 0.4, bottom: -13.4, r0: 1.2, r1: 3.6, s: 0.2 },
        { x: DYE.glass.x, z: DYE.glass.z, top: L + 0.1, bottom: -13.4, r0: 0.55, r1: 1.6, s: 0.1 },
      ],
      onUpdate: (dt: number, time: number, eye: { x: number; y: number; z: number }, ctx: any) => {
        // looking up from the chamber at the pane of glass you stood on
        if (eye.y < -8 && Math.hypot(eye.x - DYE.glass.x, eye.z - DYE.glass.z) < 6.5 && ctx.player.pitch > 0.75 && ctx.state('reach:dyehouse').stoodOnGlass)
          ctx.think('I was underneath that window all along.', 'under-window');
      },
    },
    underground: [...caveVolumes(def), { minX: sx - 8, maxX: sx + 8, minZ: sz - 8, maxZ: sz + 8, minY: -18, maxY: 40 }],
  };
}

// ================================================================= ROUTES
export function reachRoutes(): Route[] {
  const mk = (id: string, pts: V2[]): Route => {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
    return { id, pts, width: 1.1, minX: minX - 3, minZ: minZ - 3, maxX: maxX + 3, maxZ: maxZ + 3 };
  };
  return [
    // goat track from the west bank up to the bell apron
    mk('reach:goat', [{ x: -2, z: 2 }, { x: -12, z: -30 }, { x: -28, z: -80 }, { x: -40, z: -130 }, { x: -48, z: -165 }, { x: -54, z: -180 }, { x: -60, z: -185 }]),
    // riverside path on the east bank past the dye-house
    mk('reach:riverside', [{ x: 52, z: 40 }, { x: 50, z: 0 }, { x: 49, z: -60 }, { x: 46, z: -80 }, { x: 48.5, z: -102 }, { x: 48.2, z: -140 }, { x: 46, z: -175 }, { x: 44, z: -230 }]),
    // from the ford across to the flats
    mk('reach:ford', [{ x: 0, z: 120 }, { x: 20, z: 138 }, { x: 52, z: 146 }, { x: 70, z: 120 }, { x: 58, z: 60 }]),
    // the back of the terrace hill up to the cloth lines
    mk('reach:hillback', [{ x: 120, z: -40 }, { x: 128, z: -90 }, { x: 118, z: -130 }, { x: 106, z: -150 }, { x: 100, z: -160 }]),
    // up from the gully to the crest and the sinkhole
    mk('reach:crest', [{ x: -52, z: -224 }, { x: -70, z: -224 }, { x: -86, z: -222 }, { x: -98, z: -214 }, { x: -104, z: -206 }]),
  ];
}
