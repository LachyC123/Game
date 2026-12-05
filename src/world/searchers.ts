// Other searchers: parents walking the same country for children of their own.
// Pure and deterministic from the address, like the site planner, but drawn from their own
// random stream so adding or tuning them never moves a single site.
//
// What they must never do: hint at where your child is, carry news of her, or behave like a
// clue. They talk about their own child, once, and then they walk with you.
import { Rng, streamSeed, hashString } from '../core/rng';
import { DISTRICT, isReachCore } from './planner';
import { inRect } from './types';
import type { WorldGen } from './worldgen';

export type Pose = 'stand' | 'sit' | 'call' | 'kneel';
export type Hat = 'hood' | 'brim' | 'bare' | 'cap';

export interface Look {
  coat: number; trim: number; legs: number; skin: number; hair: number; hatCol: number;
  hat: Hat; height: number; stout: number;
  staff: boolean; lantern: boolean; pack: boolean;
  /** "the woman in the madder coat with the walking staff" (journal default, never a label in the world) */
  words: string;
}

export interface SearcherPlan {
  id: string; x: number; z: number; y: number; yaw: number; seed: number;
  pose: Pose; fire: boolean; stone: boolean;
  look: Look;
  /** what they say when you speak to them: about their own child, then walking together */
  line: string;
}

// palettes drawn from the game's cloth ramps (indigo, madder, weld, undyed, moss, iron)
const COATS: [number, string][] = [
  [0x34467a, 'indigo'], [0x26315a, 'dark indigo'], [0x8c3b2f, 'madder'], [0x6e2b26, 'deep red'], [0xb08a3a, 'weld-yellow'],
  [0x8f8673, 'undyed'], [0x5d6a3e, 'moss-green'], [0x4b4a45, 'charcoal'], [0x7a5a3e, 'brown'], [0x5a7480, 'slate-blue'],
];
const TRIMS = [0xd8cdb4, 0x9b2f24, 0x2b3c6e, 0xc29a3a, 0x3c3a33];
const LEGS = [0x3a3128, 0x2c2a26, 0x4a3b2c, 0x3b3f44];
const SKINS = [0xe7c3a2, 0xd2a07c, 0xb47d5a, 0x8a5a3f, 0x6a4330, 0xc99273];
const HAIRS = [0x2a1f18, 0x4a3324, 0x8a6a45, 0xb9b2a6, 0x1d1a18, 0x6a2e1e];

export function lookFor(seed: number): Look {
  const r = new Rng(seed ^ 0x51ee7);
  const [coat, coatName] = r.pick(COATS);
  const hat = r.weighted<Hat>([{ w: 3, v: 'hood' }, { w: 2, v: 'brim' }, { w: 2, v: 'bare' }, { w: 1.5, v: 'cap' }]);
  const woman = r.chance(0.5);
  const staff = r.chance(0.55), lantern = r.chance(0.35), pack = r.chance(0.6);
  const old = r.chance(0.25);
  const hair = old ? 0xb9b2a6 : r.pick(HAIRS);
  const height = (woman ? 0.94 : 1.0) * r.range(0.93, 1.06);
  const carried = staff ? 'walking staff' : lantern ? 'lantern' : pack ? 'pack' : '';
  const who = (old ? 'old ' : '') + (woman ? 'woman' : 'man');
  const words = `the ${who} in the ${coatName} ${hat === 'hood' ? 'hood' : 'coat'}${hat === 'brim' ? ' and the wide hat' : ''}${carried ? ` with the ${carried}` : ''}`;
  return {
    coat, trim: r.pick(TRIMS), legs: r.pick(LEGS), skin: r.pick(SKINS), hair, hatCol: r.chance(0.5) ? coat : r.pick([0x5a4a38, 0x3c3a33, 0x8f8673, 0x6e2b26]),
    hat, height, stout: r.range(0.92, 1.12), staff, lantern, pack, words,
  };
}

// ------------------------------------------------------------------ what they say
const KIN = ['son', 'daughter', 'boy', 'girl', 'youngest', 'eldest', 'little one', 'twins'];
const WENT = [
  'went down to the ford for water', 'followed the cranes out over the marsh', 'went up to the high pasture with the goats',
  'walked to the market over the ridge', 'went to hear the bell', 'took the ferry and the ferry came back without', 'went out to mend a wall',
  'ran after a dog', 'went out on the salt flats at low tide', 'climbed to the cairn to look at the weather', 'went to fetch the lambs in',
];
const WHEN = ['before the thaw', 'three winters back', 'the night the river rose', 'one harvest ago', 'at the end of the long rains', 'in the hay month', 'when the birch leaves turned', 'seven summers ago'];
const AFTER = [
  "I've stopped counting the days. I still count the hills.",
  'I keep thinking the next valley will be the one.',
  'Everyone at home says to stop. I can\'t make my feet listen.',
  'I sleep where the dark finds me.',
  'Some days I forget what I\'m looking at, only that I\'m looking.',
  'I ask at every door. Most people are kind.',
  '',
];
const JOIN = [
  "You're looking too. I can tell by how you stand. Let me walk with you.",
  'Two of us will see twice as far. I\'ll come, if you\'ll have me.',
  'I don\'t want to search alone any more. Which way are you going?',
  'Go on, then. I\'ll be right behind you.',
  'I\'ll walk a while with you. Maybe all the way.',
  'Wherever you\'re going, it\'s somewhere I haven\'t looked.',
];

function lineFor(seed: number): string {
  const r = new Rng(seed ^ 0x7a1e5);
  const open = `My ${r.pick(KIN)} ${r.pick(WENT)} ${r.pick(WHEN)}.`;
  const after = r.pick(AFTER);
  return [open, after, r.pick(JOIN)].filter(Boolean).join(' ');
}

/** Things companions say now and then while walking. None of them is about your child. */
export const MUSINGS = [
  'My feet know this kind of ground.', 'Listen. Only the wind.', 'We used to have hills like these.', 'Mind the soft ground here.',
  'I counted the cairns once. I lost count.', 'Smell that? Rain, later.', 'I hum when I walk. Tell me if it bothers you.',
  'Mine would have liked those birds.', 'Long way still. Good.', 'I\'ve stopped being afraid of the dark. There\'s too much of it.',
  'Somebody keeps this path. Look how the stones are set.', 'It helps, walking with people.', 'I wonder who lived here.',
  'Slow down a little. No, keep going. I\'m fine.', 'There\'s always one more ridge.', 'When we rest, I\'ll mend that strap.',
];

// ------------------------------------------------------------------ placement
/** Hand-placed searchers in the Bellwater Reach (the first one is in view of the opening bank). */
const REACH_SEARCHERS: { x: number; z: number; yaw: number; pose: Pose; fire: boolean; stone: boolean }[] = [
  { x: -3, z: -30, yaw: 2.6, pose: 'sit', fire: true, stone: false },      // by a small fire up the bank
  { x: 40, z: -152, yaw: -1.2, pose: 'stand', fire: false, stone: false }, // watching the dye-house wheel
  { x: -46, z: -176, yaw: 1.4, pose: 'call', fire: false, stone: false },  // calling into the bell's hollow
  { x: 0, z: 50, yaw: -1.4, pose: 'sit', fire: false, stone: true },       // waiting for the herd at the west bank
  { x: -92, z: -186, yaw: 2.2, pose: 'sit', fire: true, stone: false },   // camped a little way from the sinkhole
];

const cache = new WeakMap<WorldGen, Map<string, SearcherPlan[]>>();

function walkable(w: WorldGen, x: number, z: number): number | null {
  const h = w.height(x, z);
  if (Number.isNaN(h)) return null;
  for (const [dx, dz] of [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]]) {
    const wa = w.staticWater(x + dx, z + dz);
    if (wa && wa.level > w.height(x + dx, z + dz) - 0.05) return null;
  }
  const hx = w.height(x + 1, z), hz = w.height(x, z + 1);
  if (Number.isNaN(hx) || Number.isNaN(hz)) return null;
  if (Math.hypot(hx - h, hz - h) > 0.28) return null;
  // and not on a rock face: the ground a few steps around is near the same level
  for (const [dx, dz] of [[2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) { const g = w.height(x + dx, z + dz); if (Number.isNaN(g) || Math.abs(g - h) > 1.0) return null; }
  return h;
}

function make(w: WorldGen, id: string, x: number, z: number, y: number, yaw: number, pose: Pose, fire: boolean, stone: boolean): SearcherPlan {
  const seed = streamSeed(w.seed, 'searcher', hashString(id));
  return { id, x, z, y, yaw, seed, pose, fire, stone, look: lookFor(seed), line: lineFor(seed) };
}

/** Searchers whose home spot lies in district (i, j). */
export function searchersIn(w: WorldGen, i: number, j: number): SearcherPlan[] {
  let m = cache.get(w);
  if (!m) { m = new Map(); cache.set(w, m); }
  const key = i + ',' + j;
  const hit = m.get(key);
  if (hit) return hit;
  const out: SearcherPlan[] = [];
  const inD = (x: number, z: number) => Math.floor(x / DISTRICT) === i && Math.floor(z / DISTRICT) === j;
  if (isReachCore(i, j)) {
    REACH_SEARCHERS.forEach((s, k) => {
      if (!inD(s.x, s.z)) return;
      // nudge onto dry, even ground if the hand-placed spot is not
      for (let r = 0; r <= 10; r += 1) for (let a = 0; a < (r ? 12 : 1); a++) {
        const x = s.x + Math.cos(a / 12 * Math.PI * 2) * r, z = s.z + Math.sin(a / 12 * Math.PI * 2) * r;
        const y = walkable(w, x, z);
        if (y === null) continue;
        out.push(make(w, `searcher@reach#${k}`, x, z, y, s.yaw, s.pose, s.fire, s.stone));
        return;
      }
    });
  } else {
    const rng = new Rng(streamSeed(w.seed, 'searchers', i, j));
    const d = w.district(i, j);
    const n = rng.chance(0.62) ? (rng.chance(0.22) ? 2 : 1) : 0;
    // keep clear of every site's own ground (houses, pits, patches)
    const blocked = (x: number, z: number) => {
      for (const s of w.sitesNear(x, z, 4)) {
        for (const c of s.clear) if (Math.hypot(c.x - x, c.z - z) < c.r + 1.5) return true;
        for (const p of s.patches) if (inRect(p, x, z, 1.5)) return true;
        if (Math.hypot(s.x - x, s.z - z) < Math.min(s.radius, 14)) return true;
      }
      return false;
    };
    for (let k = 0; k < n; k++) {
      // they gather where people go: near a place, or by the district's paths
      const anchors = [...d.sites.filter(s => s.family !== 'footbridge'), { x: d.hub.x, z: d.hub.z, radius: 0 }];
      const a = rng.pick(anchors);
      for (let t = 0; t < 14; t++) {
        const ang = rng.range(0, Math.PI * 2), r = (a.radius ?? 0) * 0.6 + rng.range(8, 26);
        const x = a.x + Math.cos(ang) * r, z = a.z + Math.sin(ang) * r;
        if (!inD(x, z) || blocked(x, z)) continue;
        const y = walkable(w, x, z);
        if (y === null) continue;
        if (out.some(o => Math.hypot(o.x - x, o.z - z) < 30)) continue;
        // face the place they came to, or out over the land
        const yaw = Math.atan2(-(a.x - x), -(a.z - z)) + rng.range(-0.6, 0.6);
        const pose = rng.weighted<Pose>([{ w: 3, v: 'sit' }, { w: 3, v: 'stand' }, { w: 1.2, v: 'call' }, { w: 1, v: 'sit' }]);
        out.push(make(w, `searcher@${i},${j}#${k}`, x, z, y, yaw, pose, pose === 'sit' && rng.chance(0.6), pose === 'sit' && rng.chance(0.4)));
        break;
      }
    }
  }
  m.set(key, out);
  return out;
}

export function searchersNear(w: WorldGen, x: number, z: number, r: number): SearcherPlan[] {
  const out: SearcherPlan[] = [];
  const i0 = Math.floor((x - r) / DISTRICT), i1 = Math.floor((x + r) / DISTRICT);
  const j0 = Math.floor((z - r) / DISTRICT), j1 = Math.floor((z + r) / DISTRICT);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    for (const s of searchersIn(w, i, j)) if (Math.hypot(s.x - x, s.z - z) < r) out.push(s);
  }
  return out;
}
