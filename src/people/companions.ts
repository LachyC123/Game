// Other searchers waiting in the world, and the ones who walk with you.
//
// Followers walk the exact ground you walked (a breadcrumb trail of your footing), so they go
// through squeezes, down cave spirals and over bridges the way you did, and never need a
// navigation mesh. On open ground they spread a little to either side; when you stop for a
// while they gather round and sit; when you ride the herd across, they wade after you.
import * as THREE from 'three';
import { Body, PeopleRenderer } from './people';
import { MUSINGS, SearcherPlan, lookFor, searchersNear, Look } from '../world/searchers';
import type { WorldGen } from '../world/worldgen';
import type { Player } from '../player/controller';
import type { InteractionSet, Interactable } from '../player/interact';
import type { AudioEngine } from '../audio/engine';
import { Rng, hash01, hashString } from '../core/rng';
import { clamp, lerp } from '../core/math';
import { mat, plainMat } from '../render/materials';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface CompanionSave { id: string; seed: number; name: string; t: number; words?: string }

interface TrailPt { x: number; y: number; z: number; s: number; tight: boolean; ride: boolean }

interface Follower {
  id: string; seed: number; name: string; t: number; look: Look; body: Body;
  s: number; side: number; off: number; offTarget: number; offY: number; offCheck: number;
  ring: THREE.Vector3 | null; arrived: number; sitter: boolean; stepAcc: number; px: number; pz: number;
}
interface Waiter { plan: SearcherPlan; body: Body; item: Interactable; noticed: number }
interface Camp { id: string; group: THREE.Group; flame: THREE.Mesh | null; ash: THREE.Mesh | null }

const SPACING = 1.25, FIRST_GAP = 2.4;

export class Companions {
  root = new THREE.Group();
  people = new PeopleRenderer();
  followers: Follower[] = [];
  joined = new Set<string>();
  private trail: TrailPt[] = [];
  private waiters = new Map<string, Waiter>();
  private camps = new Map<string, Camp>();
  private scanT = 0;
  private idleT = 0;
  private gathering = false;
  private museT = 120;
  private rng = new Rng(1234);
  private later: { at: number; line: string; key: string } | null = null;

  constructor(private w: WorldGen, private inter: InteractionSet, private audio: AudioEngine,
    private say: (line: string, key: string) => void, private think: (line: string, key: string) => void, private changed: () => void) {
    this.root.add(this.people.root);
  }

  // ------------------------------------------------------------------ saves
  save(): CompanionSave[] { return this.followers.map(f => ({ id: f.id, seed: f.seed, name: f.name, t: f.t, words: f.look.words })); }
  load(list: CompanionSave[], player: Player) {
    for (const c of list) { if (this.joined.has(c.id)) continue; this.addFollower(c.id, c.seed, c.name, c.t, player.pos.x, player.pos.y, player.pos.z); }
    this.resetTrail(player, true);
  }

  // ------------------------------------------------------------------ joining
  private addFollower(id: string, seed: number, name: string, t: number, x: number, y: number, z: number): Follower {
    const look = lookFor(seed);
    const r = hash01(hashString(id), 7);
    const f: Follower = {
      id, seed, name, t, look,
      body: { x, y, z, yaw: 0, pose: 'stand', walk: 0, phase: r * 6, look, idle: r * 20 },
      s: this.trail.length ? this.trail[this.trail.length - 1].s : 0,
      side: (r - 0.5) * 2.2, off: 0, offTarget: 0, offY: 0, offCheck: r,
      ring: null, arrived: 0, sitter: hash01(hashString(id), 3) < 0.7, stepAcc: 0, px: x, pz: z,
    };
    this.followers.push(f); this.joined.add(id);
    return f;
  }

  private join(wt: Waiter, time: number) {
    const p = wt.plan;
    this.say(p.line, 'meet-' + p.id);
    this.removeWaiter(p.id);
    const f = this.addFollower(p.id, p.seed, '', time, wt.body.x, wt.body.y, wt.body.z);
    f.body.yaw = wt.body.yaw;
    const camp = this.camps.get(p.id);
    if (camp?.flame) { camp.flame.visible = false; if (camp.ash) camp.ash.visible = true; }
    // the father's own thought, after they have finished speaking
    const n = this.followers.length;
    const after = Math.min(12, 3 + p.line.length / 16) + 1.5;
    if (n === 1) this.later = { at: time + after, line: 'Someone else who can\'t stop walking.', key: 'companion-1' };
    if (n === 10) this.later = { at: time + after, line: 'There are more of us than I thought.', key: 'companion-10' };
    if (n === 25) this.later = { at: time + after, line: 'We walk like a village now.', key: 'companion-25' };
    this.changed();
  }

  // ------------------------------------------------------------------ the trail
  private resetTrail(player: Player, ring: boolean) {
    const p = player.pos;
    this.trail = [{ x: p.x, y: p.y, z: p.z, s: 0, tight: false, ride: false }];
    for (const f of this.followers) {
      f.s = 0;
      if (ring) {
        const r = this.ringPoint(f, player) ?? new THREE.Vector3(p.x + (Math.random() - 0.5), p.y, p.z + (Math.random() - 0.5));
        f.body.x = r.x; f.body.y = r.y; f.body.z = r.z; f.px = r.x; f.pz = r.z;
      }
    }
  }

  private sample(s: number, out: { x: number; y: number; z: number; tight: boolean; ride: boolean }) {
    const T = this.trail;
    if (s <= T[0].s) { const a = T[0]; out.x = a.x; out.y = a.y; out.z = a.z; out.tight = a.tight; out.ride = a.ride; return; }
    let lo = 0, hi = T.length - 1;
    if (s >= T[hi].s) { const a = T[hi]; out.x = a.x; out.y = a.y; out.z = a.z; out.tight = a.tight; out.ride = a.ride; return; }
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m].s <= s) lo = m; else hi = m; }
    const a = T[lo], b = T[hi], k = (s - a.s) / Math.max(1e-6, b.s - a.s);
    out.x = lerp(a.x, b.x, k); out.y = lerp(a.y, b.y, k); out.z = lerp(a.z, b.z, k);
    out.tight = a.tight || b.tight; out.ride = a.ride || b.ride;
  }

  /** A spot to stand in a loose ring around you, on dry ground near your level. */
  private ringPoint(f: Follower, player: Player): THREE.Vector3 | null {
    const i = this.followers.indexOf(f);
    const p = player.pos;
    for (let tries = 0; tries < 4; tries++) {
      const a = i * 2.39996 + player.yaw + Math.PI + tries * 0.7;
      const r = 2.3 + Math.sqrt(i) * 0.95 + tries * 0.4;
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const h = this.w.height(x, z);
      if (Number.isNaN(h) || Math.abs(h - p.y) > 1.1) continue;
      const wa = this.w.staticWater(x, z);
      if (wa && wa.level > h + 0.1) continue;
      return new THREE.Vector3(x, h, z);
    }
    return null;
  }

  // ------------------------------------------------------------------ waiting searchers
  private addWaiter(plan: SearcherPlan) {
    const r = hash01(plan.seed, 5);
    const body: Body = { x: plan.x, y: plan.y, z: plan.z, yaw: plan.yaw, pose: plan.pose, walk: 0, phase: 0, look: plan.look, idle: r * 30 };
    const item: Interactable = {
      id: plan.id, pos: new THREE.Vector3(plan.x, plan.y + (plan.pose === 'sit' ? 0.9 : plan.pose === 'kneel' ? 1.1 : 1.35), plan.z),
      radius: 0.6, range: 2.7,
      verb: () => 'speak',
      use: () => { const wt = this.waiters.get(plan.id); if (wt) this.join(wt, this.lastTime); },
    };
    this.inter.add(item);
    this.waiters.set(plan.id, { plan, body, item, noticed: 0 });
    if (!this.camps.has(plan.id) && (plan.fire || plan.stone || plan.look.pack)) this.camps.set(plan.id, this.buildCamp(plan));
  }
  private removeWaiter(id: string) {
    const wt = this.waiters.get(id);
    if (!wt) return;
    this.inter.remove(wt.item);
    this.waiters.delete(id);
  }

  /** A small camp: ring of stones and a fire (cold ashes once they have left), a bedroll. */
  private buildCamp(plan: SearcherPlan): Camp {
    const g = new THREE.Group();
    const rng = new Rng(plan.seed ^ 0xca3);
    const fx = plan.x - Math.sin(plan.yaw) * 1.1, fz = plan.z - Math.cos(plan.yaw) * 1.1;
    const fy = this.w.height(fx, fz);
    let flame: THREE.Mesh | null = null, ash: THREE.Mesh | null = null;
    if (plan.fire && !Number.isNaN(fy)) {
      const stones: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 7; k++) {
        const a = k / 7 * Math.PI * 2 + rng.range(-0.2, 0.2);
        stones.push(new THREE.DodecahedronGeometry(rng.range(0.08, 0.12)).rotateX(rng.range(0, 3)).rotateY(rng.range(0, 3)).translate(fx + Math.cos(a) * 0.32, fy + 0.04, fz + Math.sin(a) * 0.32));
      }
      g.add(new THREE.Mesh(mergeGeometries(stones), mat('greyGranite')));
      ash = new THREE.Mesh(new THREE.CircleGeometry(0.25, 8).rotateX(-Math.PI / 2), plainMat(0x2a2622));
      ash.position.set(fx, fy + 0.02, fz); g.add(ash);
      const sticks = mat('darkwood');
      g.add(new THREE.Mesh(mergeGeometries([0, 1, 2].map(k => new THREE.CylinderGeometry(0.02, 0.025, 0.45, 4).rotateX(1.2).rotateY(k * 2.1).translate(fx, fy + 0.1, fz))), sticks));
      flame = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.42, 6), plainMat(0xffb347, 0xff7a1a));
      flame.position.set(fx, fy + 0.22, fz); g.add(flame);
      const joined = this.joined.has(plan.id);
      flame.visible = !joined;
    }
    if (plan.look.pack || plan.stone) {
      const bx = plan.x + Math.cos(plan.yaw) * 0.7, bz = plan.z - Math.sin(plan.yaw) * 0.7, by = this.w.height(bx, bz);
      if (!Number.isNaN(by)) {
        const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.7, 8).rotateZ(Math.PI / 2), mat('undyed'));
        roll.position.set(bx, by + 0.13, bz); roll.rotation.y = plan.yaw + 0.4; roll.castShadow = true;
        g.add(roll);
      }
    }
    this.root.add(g);
    return { id: plan.id, group: g, flame, ash };
  }

  // ------------------------------------------------------------------ per frame
  private lastTime = 0;
  private tmp = { x: 0, y: 0, z: 0, tight: false, ride: false };
  private tmp2 = { x: 0, y: 0, z: 0, tight: false, ride: false };

  update(dt: number, time: number, player: Player, frozen: boolean) {
    this.lastTime = time;
    const p = player.pos;
    if (this.later && time >= this.later.at) { this.think(this.later.line, this.later.key); this.later = null; }
    // ---- waiting searchers near enough to matter
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 1.5;
      const near = searchersNear(this.w, p.x, p.z, 240);
      const keep = new Set<string>();
      for (const s of near) {
        keep.add(s.id);
        if (!this.joined.has(s.id) && !this.waiters.has(s.id)) this.addWaiter(s);
        if (this.joined.has(s.id) && !this.camps.has(s.id) && s.fire) this.camps.set(s.id, this.buildCamp(s));
      }
      for (const id of [...this.waiters.keys()]) if (!keep.has(id)) this.removeWaiter(id);
      for (const [id, c] of this.camps) if (!keep.has(id)) { this.root.remove(c.group); c.group.traverse(o => (o as THREE.Mesh).geometry?.dispose()); this.camps.delete(id); }
    }
    for (const c of this.camps.values()) if (c.flame?.visible) { const k = 1 + Math.sin(time * 11 + c.group.id) * 0.12 + Math.sin(time * 17.3) * 0.08; c.flame.scale.set(1, k, 1); }
    for (const wt of this.waiters.values()) {
      // they notice you when you come close, and turn toward you
      const d = Math.hypot(p.x - wt.plan.x, p.z - wt.plan.z);
      wt.noticed = clamp(wt.noticed + (d < 9 ? dt : -dt) * 0.8, 0, 1);
      const want = d < 9 ? Math.atan2(-(p.x - wt.plan.x), -(p.z - wt.plan.z)) : wt.plan.yaw;
      let dy = want - wt.body.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      wt.body.yaw += dy * Math.min(1, dt * (wt.plan.pose === 'sit' ? 0.8 : 1.6));
      if (wt.plan.pose === 'call' && wt.noticed > 0.6) wt.body.pose = 'stand';
    }

    // ---- the trail of your footing
    if (!frozen) {
      const last = this.trail[this.trail.length - 1];
      if (!last) this.resetTrail(player, true);
      else {
        const d = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
        if (d > 14) this.resetTrail(player, true); // moved without walking (recovered footing, a new walk)
        else if (d >= 0.4) {
          const tight = player.squeeze > 0.05 || player.mode === 'climb' || this.w.underground(p.x, p.y + 1, p.z);
          this.trail.push({ x: p.x, y: p.y, z: p.z, s: last.s + d, tight, ride: !!player.riding });
          if (this.trail.length > 1400) this.trail.splice(0, 200);
        }
      }
    }
    if (!this.trail.length) return;
    const head = this.trail[this.trail.length - 1];
    const sHead = head.s + Math.hypot(p.x - head.x, p.z - head.z);

    // ---- stopping: after a while, they gather round
    this.idleT = player.speedNow < 0.15 && !player.riding ? this.idleT + dt : 0;
    const open = !this.w.underground(p.x, p.y + 1, p.z) && player.squeeze < 0.05 && player.mode === 'walk' && player.waterDepth < 0.3;
    const gather = this.idleT > 4 && open;
    if (gather !== this.gathering) {
      this.gathering = gather;
      for (const f of this.followers) { f.ring = gather ? this.ringPoint(f, player) : null; f.arrived = 0; }
    }

    // ---- followers
    let steps = 0;
    this.followers.forEach((f, i) => {
      const b = f.body;
      const sT = sHead - (FIRST_GAP + i * SPACING);
      // walk along the trail toward their place in the line (never backwards along it)
      const ds = sT - f.s;
      if (ds > 0) f.s = Math.min(sT, f.s + clamp(0.9 + ds * 0.9, 0, 4.6) * dt);
      f.s = Math.max(f.s, this.trail[0].s);
      const T = this.tmp; this.sample(f.s, T);
      // spread to the side on open ground, but only onto ground at the same level
      f.offCheck -= dt;
      const tightHere = T.tight || T.ride;
      if (f.offCheck <= 0) {
        f.offCheck = 0.5;
        f.offTarget = 0;
        if (!tightHere) {
          const A = this.tmp2; this.sample(f.s + 0.8, A);
          let tx = A.x - T.x, tz = A.z - T.z; const tl = Math.hypot(tx, tz);
          if (tl > 0.05) {
            tx /= tl; tz /= tl;
            const ox = T.x - tz * f.side, oz = T.z + tx * f.side;
            const h = this.w.height(ox, oz), wa = this.w.staticWater(ox, oz);
            if (!Number.isNaN(h) && Math.abs(h - T.y) < 0.45 && !(wa && wa.level > h + 0.1)) { f.offTarget = f.side; f.offY = h - T.y; }
          }
        }
      }
      if (tightHere) f.offTarget = 0;
      f.off = lerp(f.off, f.offTarget, Math.min(1, dt * 1.5));
      let tx = 0, tz = 0;
      { const A = this.tmp2; this.sample(f.s + 0.8, A); tx = A.x - T.x; tz = A.z - T.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl; }
      let gx = T.x - tz * f.off, gz = T.z + tx * f.off;
      let gy = T.y + (f.offTarget ? f.offY * Math.min(1, Math.abs(f.off / (f.offTarget || 1))) : 0);
      if (T.ride) {
        // you rode across: they wade, chest-deep at most
        const h = this.w.height(gx, gz), wa = this.w.staticWater(gx, gz);
        gy = Number.isNaN(h) ? T.y : h;
        if (wa) gy = Math.max(gy, wa.level - 1.2);
      }
      // gathering: walk off the trail to a spot in the ring
      if (f.ring && this.gathering) { gx = f.ring.x; gy = f.ring.y; gz = f.ring.z; }
      // move: snap onto the trail when close (it threads corridors), else walk straight there
      const dx = gx - b.x, dz = gz - b.z, dd = Math.hypot(dx, dz);
      if (dd < 0.35 || (!f.ring && dd < 0.9 && tightHere)) { b.x = gx; b.z = gz; b.y = lerp(b.y, gy, Math.min(1, dt * 12)); }
      else {
        const sp = Math.min(dd, clamp(1.2 + dd * 0.6, 0, 4.6) * dt);
        b.x += dx / dd * sp; b.z += dz / dd * sp;
        const h = this.w.height(b.x, b.z);
        b.y = lerp(b.y, !Number.isNaN(h) && Math.abs(h - gy) < 1.5 && !tightHere ? h : gy, Math.min(1, dt * 10));
      }
      // personal space: nobody walks through you
      // and nobody plants themselves right in front of your eyes (riding, they keep further off)
      { const dy = Math.abs(b.y - p.y);
        if (dy < (player.riding ? 3.5 : 1.5)) {
          const R = player.riding ? 2.4 : 1.1;
          let px = b.x - p.x, pz = b.z - p.z; const pd = Math.hypot(px, pz);
          if (pd < R && pd > 1e-3) { b.x = p.x + px * R / pd; b.z = p.z + pz * R / pd; px = b.x - p.x; pz = b.z - p.z; }
          const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
          const along = px * fx + pz * fz, lat = px * -fz + pz * fx;
          const LAT = 0.85, AHEAD = player.riding ? 4 : 2.2;
          if (along > 0 && along < AHEAD && Math.abs(lat) < LAT && (!tightHere || player.riding)) {
            const nl = (lat >= 0 ? 1 : -1) * LAT;
            b.x = p.x + fx * along - fz * nl; b.z = p.z + fz * along + fx * nl;
          }
        } }
      // stride and facing
      const moved = Math.hypot(b.x - f.px, b.z - f.pz); f.px = b.x; f.pz = b.z;
      const speed = moved / Math.max(dt, 1e-4);
      b.walk = lerp(b.walk, clamp(speed / 1.4, 0, 1), Math.min(1, dt * 6));
      b.phase += moved * 2.7;
      let wantYaw = b.yaw;
      if (speed > 0.25) wantYaw = Math.atan2(-(dx), -(dz));
      else if (this.gathering || dd < 0.4) wantYaw = Math.atan2(-(p.x - b.x), -(p.z - b.z));
      let dy = wantYaw - b.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      b.yaw += dy * Math.min(1, dt * (speed > 0.25 ? 6 : 2));
      // sit down after a while at rest
      if (this.gathering && f.ring && dd < 0.35) f.arrived += dt; else f.arrived = 0;
      b.pose = f.arrived > 2 + (i % 5) * 0.6 && f.sitter ? 'sit' : b.walk > 0.05 ? 'walk' : 'stand';
      // footsteps, from the nearest few
      f.stepAcc += moved;
      if (f.stepAcc > 0.72) {
        f.stepAcc = 0;
        if (steps < 2 && Math.hypot(b.x - p.x, b.z - p.z) < 10) {
          steps++;
          const wa = this.w.staticWater(b.x, b.z);
          this.audio.step(wa && wa.level > b.y + 0.05 ? 'water' : T.tight ? 'stone' : 'earth', 0.35, { x: b.x, y: b.y, z: b.z });
        }
      }
    });

    // ---- now and then someone says something
    if (this.followers.length) {
      this.museT -= dt * (player.speedNow > 0.5 ? 1 : 0.4);
      if (this.museT <= 0) {
        this.museT = this.rng.range(150, 320);
        const near = this.followers.filter(f => Math.hypot(f.body.x - p.x, f.body.z - p.z) < 12);
        if (near.length) this.say(this.rng.pick(MUSINGS), 'muse-' + Math.floor(time));
      }
    }

    // ---- draw everyone
    const bodies: Body[] = [];
    for (const wt of this.waiters.values()) bodies.push(wt.body);
    for (const f of this.followers) bodies.push(f.body);
    this.people.draw(bodies, time);
  }

  /** Developer tool (tests, screenshots): bring the nearest n unmet searchers to your side. */
  devRecruit(n: number, player: Player) {
    const p = player.pos;
    let got = 0;
    for (let r = 400; r <= 6400 && got < n; r *= 2) {
      const list = searchersNear(this.w, p.x, p.z, r).filter(s => !this.joined.has(s.id)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      for (const s of list) { if (got >= n) break; this.removeWaiter(s.id); this.addFollower(s.id, s.seed, '', this.lastTime, p.x, p.y, p.z); got++; }
    }
    this.resetTrail(player, true);
    this.changed();
    return got;
  }
}
