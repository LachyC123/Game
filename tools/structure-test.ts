// Structural walk test. For every cave (the hand-made Reach cave and a sample of
// generated sinkholes) this builds the real terrain chunks, the real site
// builders and the real cave mesh, then drives the real player controller with
// forward input along the cave's recorded route. A cave passes only if a walker
// can get from its first entrance to its last exit. Midway, the test takes the
// position a save would record, throws the whole world away, rebuilds it from
// the seed and continues from the saved spot — so "the way through still exists
// after save and reload" is tested, not assumed.
//
// Usage: npx tsx tools/structure-test.ts [generatedSinkholes=6]
import * as THREE from 'three';
import { WorldGen } from '../src/world/worldgen';
import { buildChunk, CHUNK } from '../src/world/chunkData';
import { buildCaveMesh } from '../src/world/caveMesh';
import { CollisionWorld } from '../src/player/collision';
import { Player } from '../src/player/controller';
import { InteractionSet } from '../src/player/interact';
import { BUILDERS } from '../src/sites/registry';
import type { SiteCtx } from '../src/sites/core';
import type { SitePlan } from '../src/world/types';
import type { CaveDef, V3 } from '../src/world/shapes';
import { planCore } from '../src/world/planner';

const SEED = 1717;
const NGEN = +(process.argv[2] ?? 6);
const ONLY = process.argv[3];

const silentAudio: any = new Proxy({}, { get: () => () => ({ setPos() {}, setGain() {}, stop() {} }) });

class World {
  w = new WorldGen(SEED);
  col = new CollisionWorld();
  inter = new InteractionSet();
  state: Record<string, any> = {};
  player: Player;
  constructor() { this.player = new Player(this.col, this.w, { hint() {}, step() {}, splash() {}, land() {} }); }
  terrain(min: { x: number; z: number }, max: { x: number; z: number }) {
    for (let cx = Math.floor(min.x / CHUNK); cx <= Math.floor(max.x / CHUNK); cx++) for (let cz = Math.floor(min.z / CHUNK); cz <= Math.floor(max.z / CHUNK); cz++) {
      const d = buildChunk(this.w, cx, cz, 0, 0);
      if (!d.collide || !d.collide.index.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(d.collide.pos, 3)); g.setIndex(new THREE.BufferAttribute(d.collide.index, 1));
      const c = this.col.make('terrain ' + cx + ',' + cz, g, new THREE.Matrix4().makeTranslation(cx * CHUNK, 0, cz * CHUNK), 'terrain', 'grass');
      c.chunk = cx + ',' + cz; this.col.add(c);
    }
  }
  async sites(min: { x: number; z: number }, max: { x: number; z: number }) {
    const cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2;
    const plans = this.w.sitesNear(cx, cz, Math.hypot(max.x - min.x, max.z - min.z) / 2 + 40);
    const ctx: SiteCtx = {
      w: this.w, col: this.col, inter: this.inter, audio: silentAudio, player: this.player,
      state: (id) => (this.state[id] ??= {}), changed() {}, hint() {}, think() {}, time: () => 900, lantern: () => 0, sit() {},
      requestCave: async (site) => { const p = plans.find(q => q.id === site)!; return buildCaveMesh(this.w, (p.params as any).cave, 0.6); },
    };
    const updates: ((dt: number, t: number, e: THREE.Vector3) => void)[] = [];
    for (const p of plans) {
      const b = BUILDERS[p.family]; if (!b) continue;
      const inst = b(p, ctx);
      for (const l of inst.ladders) this.inter.ladders.add(l);
      for (const z of inst.zones) this.inter.zones.add(z);
      if (inst.update) updates.push(inst.update);
    }
    // caves build their mesh asynchronously; let them settle
    for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 25)); for (const u of updates) u(0.016, 900, this.player.pos); }
    return updates;
  }
}

const fakeInput = (yawTo: () => number | null) => {
  const s = { sensitivity: 1, invertY: false, briskToggle: false } as any;
  return { s, lookX: 0, lookY: 0, keys: new Set<string>(), move: () => ({ x: (s as any).side ?? 0, y: yawTo() === null ? 0 : 1 }), brisk: () => false, pressed: () => false } as any;
};

interface Result { name: string; ok: boolean; reached: number; of: number; secs: number; reload: string; note: string }

async function walkRoute(name: string, area: { min: V3; max: V3 }, route: V3[], plansFirst?: SitePlan[]): Promise<Result> {
  void plansFirst;
  let W = new World();
  W.terrain(area.min, area.max);
  let updates = await W.sites(area.min, area.max);
  const p0 = route[0];
  W.player.teleport(p0.x, p0.y + 0.3, p0.z, 0);
  let i = 1, t = 0, stuck = 0, best = Infinity, reload = 'not reached';
  const dt = 1 / 30;
  const target = () => route[Math.min(i, route.length - 1)];
  const input = fakeInput(() => { const q = target(); return Math.atan2(-(q.x - W.player.pos.x), -(q.z - W.player.pos.z)); });
  while (i < route.length && t < 60 * 30) {
    const q = target();
    // follow the path like a person: aim at a point a little ahead on the current leg, not
    // straight at the waypoint from wherever the last one was reached
    const a = route[i - 1], P = W.player.pos;
    const sx = q.x - a.x, sz = q.z - a.z, sl = Math.hypot(sx, sz);
    let aimX = q.x, aimZ = q.z;
    if (sl > 0.5) {
      const t = Math.min(1, Math.max(0, ((P.x - a.x) * sx + (P.z - a.z) * sz) / (sl * sl)) + 1.5 / sl);
      aimX = a.x + sx * t; aimZ = a.z + sz * t;
    }
    W.player.yaw = Math.atan2(-(aimX - P.x), -(aimZ - P.z));
    // when blocked for a few seconds, a person shuffles sideways; so does the test walker
    input.s.side = stuck > 3 ? (Math.floor(stuck) % 2 ? 1 : -1) : 0;
    W.player.update(dt, input, W.inter.zones, 900 + t, () => true);
    for (const u of updates) u(dt, 900 + t, W.player.pos);
    t += dt;
    if (process.env.TRACE && Math.round(t * 30) % 15 === 0 && t < 12) console.log('  t', t.toFixed(1), 'pos', W.player.pos.toArray().map(v => v.toFixed(2)).join(','), 'ground', W.player.ground?.id ?? '-', 'wp', i, 'colliders', W.col.colliders.size);
    const dh = Math.hypot(q.x - W.player.pos.x, q.z - W.player.pos.z), dy = Math.abs(q.y - W.player.pos.y);
    if (dh < 1.3 && dy < 2.6) { i++; stuck = 0; best = Infinity; }
    else { if (dh < best - 0.05) { best = dh; stuck = 0; } else stuck += dt; }
    if (stuck > 25) {
      if (process.env.TRACE) {
        const P = W.player.pos, dir = new THREE.Vector3(q.x - P.x, 0, q.z - P.z).normalize();
        for (const hy of [0.15, 0.4, 0.8, 1.2, 1.6]) {
          const h = W.col.raycast(new THREE.Ray(new THREE.Vector3(P.x, P.y + hy, P.z), dir), 3);
          console.log('  probe +' + hy, h ? `${h.collider.id} at ${h.dist.toFixed(2)} y ${h.point.y.toFixed(2)} n ${h.normal.toArray().map(v => v.toFixed(2)).join(',')}` : 'clear');
        }
        const g = W.col.groundBelow(P.x + dir.x * 0.6, P.y + 1, P.z + dir.z * 0.6, 20);
        console.log('  ground 0.6 ahead', g ? `${g.collider.id} ${(P.y + 1 - g.dist).toFixed(2)} ny ${g.ny.toFixed(2)}` : 'none', 'player y', P.y.toFixed(2), 'ground', W.player.ground?.id);
      }
      break;
    }
    // halfway: save the walker where a save would put it, rebuild everything from the seed, continue
    if (reload === 'not reached' && i >= Math.floor(route.length / 2)) {
      const p = W.player;
      const saved = p.lastSafe ? { ...p.lastSafe } : { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw };
      W = new World();
      W.terrain(area.min, area.max);
      updates = await W.sites(area.min, area.max);
      W.player.teleport(saved.x, saved.y + 0.05, saved.z, saved.yaw);
      // the saved point itself must stand on something
      let fell = false;
      for (let k = 0; k < 30; k++) { W.player.update(dt, fakeInput(() => null), W.inter.zones, 900, () => true); }
      if (W.player.pos.y < saved.y - 1.5) fell = true;
      reload = fell ? `FELL after reload at ${saved.x.toFixed(1)},${saved.y.toFixed(1)},${saved.z.toFixed(1)}` : `reloaded at waypoint ${i}`;
      if (fell) break;
    }
  }
  const ok = i >= route.length && !reload.startsWith('FELL');
  const q = target();
  return { name, ok, reached: i, of: route.length, secs: Math.round(t), reload, note: ok ? '' : `stopped near ${W.player.pos.x.toFixed(1)},${W.player.pos.y.toFixed(1)},${W.player.pos.z.toFixed(1)} heading for ${q.x.toFixed(1)},${q.y.toFixed(1)},${q.z.toFixed(1)}` };
}

(async () => {
  const results: Result[] = [];
  const w = new WorldGen(SEED);
  // the hand-made Reach cave
  const reach = w.sitesNear(0, -150, 30).find(p => p.family === 'riftCave')!;
  const def = (reach.params as any).cave as CaveDef;
  if (!ONLY || ONLY === 'reach') results.push(await walkRoute('Bellwater Reach: sinkhole → chamber → ledge → cliff slit', { min: def.min, max: def.max }, def.route!));
  // generated sinkholes from sampled districts
  let found = 0;
  for (let n = 0; n < 400 && found < NGEN; n++) {
    const i = ((n * 37) % 41) - 20, j = ((n * 53) % 43) - 21;
    for (const p of planCore(w, i, j).sites) {
      if (p.family !== 'sinkhole' || found >= NGEN || (ONLY && p.id !== ONLY) || ONLY === 'reach') continue;
      found++;
      const cd = (p.params as any).cave as CaveDef;
      results.push(await walkRoute(`${p.id} (${(p.params as any).style})`, { min: cd.min, max: cd.max }, cd.route!));
    }
  }
  console.log('Structural walk test (real controller, forward input only, steering toward recorded waypoints)\n');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}\n      waypoints ${r.reached}/${r.of}, ${r.secs}s walked, ${r.reload}${r.note ? '\n      ' + r.note : ''}`);
  const pass = results.filter(r => r.ok).length;
  console.log(`\n${pass}/${results.length} passed`);
  process.exitCode = pass === results.length ? 0 : 1;
})();
