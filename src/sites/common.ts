// Shared pieces for generated places: a local frame, a lived-in cottage that you
// can open and sit in, pens and grazing animals, wading cranes. Each piece is a
// rule with parameters, not a stamped prefab: sizes, materials, which furniture
// survives and whether anyone still lives there all come from the plan.
import * as THREE from 'three';
import { SiteBuilder, movingPart } from './core';
import { Kit } from '../render/kit';
import { mat, plainMat } from '../render/materials';
import { Rng } from '../core/rng';
import { angleDiff, clamp, lerp } from '../core/math';

/** Local frame: (lx, lz) around a centre, rotated so that local +z maps to the given heading. */
export class Frame {
  c: number; s: number;
  constructor(public cx: number, public cz: number, public ry: number) { this.c = Math.cos(ry); this.s = Math.sin(ry); }
  /** three.js convention: rotation.y = ry maps local (x,z) to (x c + z s, -x s + z c). */
  x(lx: number, lz: number) { return this.cx + lx * this.c + lz * this.s; }
  z(lx: number, lz: number) { return this.cz - lx * this.s + lz * this.c; }
  p(lx: number, lz: number): [number, number] { return [this.x(lx, lz), this.z(lx, lz)]; }
}

export interface CottageOpts {
  id: string; f: Frame; y: number; hw: number; hd: number;
  wall: string; roof: string; wallH?: number; rise?: number;
  hearth?: boolean; bunk?: boolean; lived?: boolean; stool?: boolean; loft?: boolean;
  rng: Rng; doorAt?: 'front' | 'side'; windows?: number; ruined?: number; noRoof?: boolean; floor?: 'earth' | 'none';
}

/** A one-room house with a door that opens, windows, a hearth and things that tell you who lived here. */
export function cottage(b: SiteBuilder, o: CottageOpts) {
  const { f, y, hw, hd, rng } = o;
  const wallH = o.wallH ?? 2.5, rise = o.rise ?? Math.max(1.6, hw * 0.75);
  const S = b.stone, W = b.wood;
  const T = 0.35;
  const st = b.ctx.state(o.id);
  // floor: packed earth inside, stone threshold
  if (o.floor !== 'none') b.earth.box('mud', f.cx, y - 0.07, f.cz, hw * 2, 0.2, hd * 2, f.ry);
  // walls: front (+z) has the door; the others get windows
  const ruin = o.ruined ?? 0;
  const corners: [number, number][] = [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]];
  const winY0 = 1.0, winY1 = 1.65;
  for (let k = 0; k < 4; k++) {
    const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4];
    const L = Math.hypot(bx - ax, bz - az);
    const ops: { at: number; w: number; y0: number; y1: number }[] = [];
    if (k === 0) ops.push({ at: L / 2 + (o.doorAt === 'side' ? L * 0.25 : 0), w: 0.95, y0: 0, y1: 2.0 });
    else if (k <= (o.windows ?? 2)) ops.push({ at: L / 2 + rng.range(-L * 0.15, L * 0.15), w: 0.6, y0: winY0, y1: winY1 });
    const h = ruin > 0 ? wallH * (1 - ruin * rng.range(0.2, 0.7)) : wallH;
    const [x0, z0] = f.p(ax, az), [x1, z1] = f.p(bx, bz);
    S.wall(o.wall, x0, z0, x1, z1, y, h, T, ops.filter(op => op.y1 <= h + 0.01 || op.y0 === 0).map(op => ({ ...op, y1: Math.min(op.y1, h) })));
    // lintels over openings
    for (const op of ops) if (op.y1 < h) {
      const t = op.at / L; const mx = lerp(x0, x1, t), mz = lerp(z0, z1, t);
      W.box('darkwood', mx, y + op.y1 + 0.08, mz, op.w + 0.3, 0.16, T + 0.06, -Math.atan2(z1 - z0, x1 - x0), { collide: false });
    }
  }
  // corner quoins
  for (const [ax, az] of corners) { const [x, z] = f.p(ax, az); S.box(o.wall === 'wattle' ? 'darkwood' : 'greyGranite', x, y + wallH * 0.5 * (1 - ruin * 0.5), z, T + 0.08, wallH * (1 - ruin * 0.5), T + 0.08, f.ry, { collide: false }); }
  // roof
  if (!o.noRoof && ruin < 0.3) {
    b.kit('wood').gable(o.roof, f.cx, f.cz, f.ry + Math.PI / 2, hd, hw, y + wallH, rise, 0.45);
    S.gableEnds(o.wall, f.cx, f.cz, f.ry + Math.PI / 2, hd, hw, y + wallH, rise);
    // ridge pole and a few rafters showing under the eaves
    const [r0x, r0z] = f.p(-hw - 0.45, 0), [r1x, r1z] = f.p(hw + 0.45, 0);
    W.beam('darkwood', new THREE.Vector3(r0x, y + wallH + rise + 0.05, r0z), new THREE.Vector3(r1x, y + wallH + rise + 0.05, r1z), 0.14, { collide: false });
    b.zone('enclosed', [f.cx - Math.min(hw, hd) * 0.85, y, f.cz - Math.min(hw, hd) * 0.85], [f.cx + Math.min(hw, hd) * 0.85, y + wallH + rise * 0.5, f.cz + Math.min(hw, hd) * 0.85], 0.7, o.id);
  }
  // the door: hinged at its left jamb, opens inward
  const doorLx = o.doorAt === 'side' ? hw * 0.5 : 0;
  const dk = new Kit();
  dk.box('plank', 0.46, 1.0, 0, 0.9, 2.0, 0.06);
  dk.box('darkwood', 0.46, 0.45, 0.04, 0.85, 0.1, 0.03, 0, { collide: false });
  dk.box('darkwood', 0.46, 1.55, 0.04, 0.85, 0.1, 0.03, 0, { collide: false });
  dk.box('iron', 0.82, 1.0, 0.07, 0.04, 0.12, 0.04, 0, { collide: false });
  const door = movingPart(b.ctx, o.id + ':door', dk, 'wood', b.group);
  const [hx, hz] = f.p(doorLx - 0.46, hd);
  door.holder.position.set(hx - b.origin.x, y, hz - b.origin.z);
  let a = st.open ? 1 : 0;
  const ctx = b.ctx;
  const dp = b.wp(f.x(doorLx, hd), y + 1.1, f.z(doorLx, hd));
  b.item({
    id: o.id + ':door', pos: dp, radius: 0.6, range: 2.0,
    verb: () => (st.open ? 'Close the door' : 'Push the door'),
    use: () => { st.open = !st.open; ctx.changed(); ctx.audio.creak(dp); if (!st.open) setTimeout(() => ctx.audio.latch(dp), 600); },
  });
  // ---- inside
  const lived = !!o.lived;
  const things: (() => void)[] = [];
  if (o.hearth !== false) {
    const [x, z] = f.p(0, -hd + 0.7);
    for (let k = 0; k < 7; k++) { const an = k / 7 * Math.PI; S.box('greyGranite', x + Math.cos(an) * 0.6, y + 0.12, z + Math.sin(an) * 0.45 * -1 + 0.1, 0.3, 0.24, 0.25, an, { collide: false }); }
    S.box('greyGranite', x, y + 1.0, f.z(0, -hd + 0.25), 1.3, 2.0, 0.3, f.ry, { collide: false });
    if (lived) {
      const emb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.35), plainMat(0x3a2116, 0xb4441a));
      emb.position.set(x - b.origin.x, y + 0.05, z - b.origin.z); emb.rotation.y = f.ry; b.group.add(emb);
      things.push(() => {});
      // a pot hanging from a crane arm
      W.rod('iron', new THREE.Vector3(x, y + 1.3, z - 0.05), new THREE.Vector3(x, y + 0.6, z - 0.05), 0.012, 3, { collide: false });
      W.cyl('iron', x, y + 0.45, z - 0.05, 0.16, 0.13, 0.22, 8, 0, { collide: false });
    } else W.box('darkwood', x, y + 0.08, z, 0.6, 0.1, 0.15, f.ry + 0.4, { collide: false });
  }
  if (o.bunk !== false) {
    const [x, z] = f.p(hw - 0.55, -hd * 0.25);
    W.box('wood', x, y + 0.3, z, 0.9, 0.6, Math.min(1.9, hd * 1.3), f.ry);
    b.kit('cloth').box(lived ? 'fur' : 'hay', x, y + 0.64, z, 0.8, 0.1, Math.min(1.8, hd * 1.2), f.ry);
  }
  if (o.stool !== false) {
    const [x, z] = f.p(-hw + 0.7, hd * 0.1);
    W.cyl('wood', x, y + 0.42, z, 0.22, 0.22, 0.06, 8, 0, {});
    for (let k = 0; k < 3; k++) { const an = k / 3 * Math.PI * 2; W.box('darkwood', x + Math.cos(an) * 0.13, y + 0.2, z + Math.sin(an) * 0.13, 0.04, 0.4, 0.04, 0, { collide: false }); }
    const seat = new THREE.Vector3(x, y, z);
    b.item({ id: o.id + ':stool', pos: b.wp(x, y + 0.45, z), radius: 0.35, range: 1.6, verb: () => (ctx.player.mode === 'sit' ? null : 'Sit'), use: () => ctx.sit({ pos: b.wp(seat.x, seat.y, seat.z), yaw: f.ry + Math.PI }) });
    // a table with whatever was left on it
    const [tx, tz] = f.p(-hw + 0.75, -hd * 0.35);
    W.box('wood', tx, y + 0.72, tz, 0.8, 0.06, 1.1, f.ry);
    for (const [dx, dz] of [[-0.3, -0.45], [0.3, -0.45], [-0.3, 0.45], [0.3, 0.45]]) { const [lx, lz] = f.p(-hw + 0.75 + dx, -hd * 0.35 + dz); W.box('darkwood', lx, y + 0.35, lz, 0.06, 0.7, 0.06, 0, { collide: false }); }
    const n = lived ? rng.int(2, 4) : rng.int(0, 2);
    for (let k = 0; k < n; k++) {
      const [px, pz] = f.p(-hw + 0.75 + rng.range(-0.25, 0.25), -hd * 0.35 + rng.range(-0.4, 0.4));
      if (rng.chance(0.5)) W.cyl('ceramic', px, y + 0.82, pz, 0.07, 0.05, 0.14, 7, 0, { collide: false });
      else W.cyl('wood', px, y + 0.77, pz, 0.1, 0.06, 0.05, 8, 0, { collide: false });
    }
  }
  // shelf with jars
  {
    const [x, z] = f.p(hw - 0.2, hd * 0.55);
    W.box('wood', x, y + 1.5, z, 0.25, 0.04, 1.0, f.ry, { collide: false });
    for (let k = 0; k < rng.int(1, 4); k++) { const [px, pz] = f.p(hw - 0.2, hd * 0.55 + rng.range(-0.4, 0.4)); W.cyl(rng.chance(0.6) ? 'ceramic' : 'terracotta', px, y + 1.62, pz, 0.06, 0.07, 0.2, 7, 0, { collide: false }); }
  }
  return {
    door,
    update(dt: number) {
      a += ((st.open ? 1 : 0) - a) * Math.min(1, dt * 3);
      door.holder.rotation.y = f.ry - a * 1.6;
      door.sync();
    },
  };
}

// ------------------------------------------------------------------ pens
export function drystoneRing(b: SiteBuilder, f: Frame, y: (x: number, z: number) => number, R: number, gapAng: number, mat_: string, rng: Rng) {
  const n = Math.ceil(R * 2 * Math.PI / 0.7);
  for (let k = 0; k < n; k++) {
    const a = k / n * Math.PI * 2;
    if (Math.abs(angleDiff(a, gapAng)) < 0.9 / R) continue;
    const x = f.cx + Math.cos(a) * R, z = f.cz + Math.sin(a) * R;
    const h = rng.range(0.85, 1.1);
    b.stone.box(mat_, x, y(x, z) + h / 2 - 0.1, z, 0.75, h, 0.55, -a + Math.PI / 2 + rng.range(-0.1, 0.1));
    if (rng.chance(0.6)) b.stone.box(mat_, x, y(x, z) + h + 0.02, z, 0.5, 0.18, 0.4, -a + rng.range(-0.4, 0.4), { collide: false });
  }
}

// ------------------------------------------------------------------ animals
export interface Animal { root: THREE.Group; head: THREE.Object3D; legs: THREE.Object3D[]; x: number; z: number; h: number; phase: number; tx: number; tz: number; wait: number; speed: number; peck: number; fly: number; y: number }

export function sheep(rng: Rng, coat = 'furPale'): Animal {
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), mat(coat)); body.scale.set(0.85, 0.75, 1.3); body.position.y = 0.62; root.add(body);
  const head = new THREE.Group(); head.position.set(0, 0.75, -0.5); root.add(head);
  const hm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.3), plainMat(0x2b241f)); hm.position.z = -0.1; head.add(hm);
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.18, -0.3], [0.18, -0.3], [-0.18, 0.32], [0.18, 0.32]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.06), plainMat(0x2b241f)); l.geometry.translate(0, -0.2, 0); l.position.set(x, 0.42, z); root.add(l); legs.push(l); }
  root.traverse(o => { o.castShadow = true; });
  return { root, head, legs, x: 0, z: 0, h: 0, phase: rng.range(0, 6), tx: 0, tz: 0, wait: rng.range(0, 5), speed: 0.5, peck: 0, fly: 0, y: 0 };
}

export function crane(rng: Rng): Animal {
  const root = new THREE.Group();
  const white = plainMat(0xe6e2d6), black = plainMat(0x1d1d1d), red = plainMat(0xb8231b), grey = plainMat(0x5d5a54);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), white); body.scale.set(0.75, 0.7, 1.4); body.position.y = 1.05; root.add(body);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 6), black); tail.rotation.x = -1.9; tail.position.set(0, 1.0, 0.42); root.add(tail);
  const head = new THREE.Group(); head.position.set(0, 1.15, -0.3); root.add(head);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.62, 5), black); neck.position.set(0, 0.28, -0.08); neck.rotation.x = -0.25; head.add(neck);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.12), white); skull.position.set(0, 0.6, -0.16); head.add(skull);
  const crown = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.06), red); crown.position.set(0, 0.645, -0.15); head.add(crown);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.18, 4), grey); beak.rotation.x = -Math.PI / 2; beak.position.set(0, 0.59, -0.3); head.add(beak);
  const legs: THREE.Object3D[] = [];
  for (const x of [-0.07, 0.07]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.85, 3), grey); l.geometry.translate(0, -0.42, 0); l.position.set(x, 0.92, 0); root.add(l); legs.push(l); }
  // wings (folded; open when flying)
  for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.4), white); w.geometry.translate(s * 0.45, 0, 0); w.position.set(s * 0.12, 1.1, 0.05); w.scale.x = 0.15; w.name = 'wing'; root.add(w); legs.push(w); }
  root.traverse(o => { o.castShadow = true; });
  return { root, head, legs, x: 0, z: 0, h: 0, phase: rng.range(0, 6), tx: 0, tz: 0, wait: rng.range(0, 4), speed: 0.55, peck: 0, fly: 0, y: 0 };
}

/** Wander inside a disc; ground height from callback. Returns true on footfall. */
export function wander(a: Animal, dt: number, rng: Rng, cx: number, cz: number, R: number, ground: (x: number, z: number) => number, flee?: { x: number; z: number; r: number }) {
  let step = false;
  if (flee) {
    const d = Math.hypot(a.x - flee.x, a.z - flee.z);
    if (d < flee.r && a.wait > -1) { const an = Math.atan2(a.z - flee.z, a.x - flee.x) + rng.range(-0.5, 0.5); a.tx = clamp(a.x + Math.cos(an) * flee.r, cx - R, cx + R); a.tz = clamp(a.z + Math.sin(an) * flee.r, cz - R, cz + R); a.wait = -2; }
  }
  const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
  if (a.wait > 0) { a.wait -= dt; a.peck = Math.max(0, Math.sin(a.phase += dt * 2)) ; }
  else if (d < 0.2) { a.wait = rng.range(3, 10); const an = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.next()) * R; a.tx = cx + Math.cos(an) * r; a.tz = cz + Math.sin(an) * r * 0.75; }
  else {
    const sp = a.speed * (a.wait < -1 ? 2.4 : 1);
    const mv = Math.min(d, sp * dt);
    a.x += dx / d * mv; a.z += dz / d * mv;
    a.h += angleDiff(a.h, Math.atan2(-dx, -dz)) * Math.min(1, dt * 4);
    const ph0 = a.phase; a.phase += mv * 6;
    if (Math.floor(ph0 / Math.PI) !== Math.floor(a.phase / Math.PI)) step = true;
    a.peck *= 0.9;
    if (a.wait < -1 && d < 0.5) a.wait = rng.range(4, 9);
  }
  a.y = ground(a.x, a.z);
  a.root.position.set(a.x, a.y, a.z);
  a.root.rotation.y = a.h;
  a.head.rotation.x = -a.peck * 0.9;
  const moving = a.wait <= 0;
  for (let i = 0; i < a.legs.length; i++) { const l = a.legs[i]; if (l.name === 'wing') continue; l.rotation.x = moving ? Math.sin(a.phase + i * Math.PI) * 0.4 : 0; }
  return step;
}
