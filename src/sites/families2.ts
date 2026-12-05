// Builders for the generated families (part two): the rarer, larger places —
// a ferry on a rope, the ribs of something enormous, two balconies that speak
// across a ravine, a lane the tide leaves, and a village that walks.
import * as THREE from 'three';
import { SiteBuilder, SiteCtx, SiteInstance, movingPart, waterSheet } from './core';
import type { SitePlan } from '../world/types';
import { Kit } from '../render/kit';
import { mat, plainMat } from '../render/materials';
import { Rng } from '../core/rng';
import { clamp, lerp, smoothstep, angleDiff } from '../core/math';
import { Frame, cottage } from './common';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const groundOf = (ctx: SiteCtx) => (x: number, z: number) => { const h = ctx.w.height(x, z); return Number.isNaN(h) ? ctx.w.baseHeight(x, z) : h; };

/** Shuttle schedule: dwell at A, travel, dwell at B, travel back. Returns 0..1 position and whether docked. */
function shuttle(time: number, period: number, dwell: number) {
  const t = ((time % period) + period) % period;
  const travel = (period - dwell * 2) / 2;
  if (t < dwell) return { u: 0, docked: true, dir: 1 };
  if (t < dwell + travel) return { u: smoothstep(0, 1, (t - dwell) / travel), docked: false, dir: 1 };
  if (t < dwell * 2 + travel) return { u: 1, docked: true, dir: -1 };
  return { u: 1 - smoothstep(0, 1, (t - dwell * 2 - travel) / travel), docked: false, dir: -1 };
}

function figure(cloak: string) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 1.35, 7), mat(cloak)); body.position.y = 0.72; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 6, 5), mat('skin')); head.position.y = 1.55; g.add(head);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 5, 0, Math.PI * 2, 0, Math.PI * 0.6), mat(cloak)); hood.position.y = 1.58; hood.rotation.x = 0.3; g.add(hood);
  g.traverse(o => { o.castShadow = true; });
  return g;
}

// =================================================================== ferry post
export function buildFerryPost(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const P = plan.params as any;
  const rng = new Rng(plan.seed);
  const g = groundOf(ctx);
  const A = P.a, B = P.b;
  const L = Math.hypot(B.x - A.x, B.z - A.z), ux = (B.x - A.x) / L, uz = (B.z - A.z) / L;
  const ry = -Math.atan2(uz, ux);
  const deckY = P.level + 0.3;
  // landing stages reaching from each bank to where the raft docks
  const stops: { x: number; z: number }[] = [];
  for (const [E, s] of [[A, 1], [B, -1]] as [{ x: number; z: number }, number][]) {
    const bankX = E.x - ux * s * 3, bankZ = E.z - uz * s * 3;
    const by = Math.max(g(bankX, bankZ), P.level + 0.5);
    const endX = E.x + ux * s * 1.0, endZ = E.z + uz * s * 1.0;
    b.wood.ramp('plank', bankX, by, bankZ, endX, P.level + 0.55, endZ, 1.6);
    for (let t = 0; t <= 1.001; t += 0.5) { const x = lerp(bankX, endX, t), z = lerp(bankZ, endZ, t); for (const sd of [-1, 1]) b.wood.box('darkwood', x - uz * sd * 0.85, P.level - 0.4, z + ux * sd * 0.85, 0.16, 2.2, 0.16, ry, { collide: false }); }
    // tall post with the guide rope
    b.wood.box('darkwood', bankX - uz * 2.2, by + 2.0, bankZ + ux * 2.2, 0.3, 4.6, 0.3, ry);
    stops.push({ x: endX + ux * s * 2.4, z: endZ + uz * s * 2.4 });
  }
  const ra = V(A.x - ux * 3 - uz * 2.2, Math.max(g(A.x, A.z), P.level + 0.5) + 4.1, A.z - uz * 3 + ux * 2.2);
  const rb = V(B.x + ux * 3 - uz * 2.2, Math.max(g(B.x, B.z), P.level + 0.5) + 4.1, B.z + uz * 3 + ux * 2.2);
  b.wood.rod('rope', ra, rb, 0.025, 3, { collide: false });
  // the raft: logs lashed under a plank deck, a rail along each side, open at the ends
  const rk = new Kit();
  for (let i = 0; i < 6; i++) rk.cyl('bark', 0, -0.15, -1.25 + i * 0.5, 0.22, 0.22, 4.4, 7, 0, { collide: false }, 0, Math.PI / 2);
  rk.box('plank', 0, 0.05, 0, 4.2, 0.1, 2.9);
  for (const sd of [-1, 1]) { rk.box('darkwood', 0, 0.55, sd * 1.4, 4.0, 0.08, 0.08, 0, { collide: false }); rk.box('darkwood', 0, 0.5, sd * 1.4, 4.0, 1.0, 0.1, 0, { visible: false }); for (const x of [-1.9, 0, 1.9]) rk.box('darkwood', x, 0.3, sd * 1.4, 0.08, 0.5, 0.08); }
  rk.box('darkwood', 1.2, 0.95, -1.4, 0.12, 1.8, 0.12, 0, { collide: false });
  const raft = movingPart(ctx, plan.id + ':raft', rk, 'wood', b.group);
  const man = figure(rng.chance(0.5) ? 'indigoDeep' : 'mud');
  man.position.set(-1.4, 0.1, 0.9); raft.holder.add(man);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 4.2, 4), mat('darkwood')); pole.position.set(-1.1, 1.0, 1.1); pole.rotation.z = 0.5; raft.holder.add(pole);
  // the ferryman's hut at the near bank, and a bell to call him
  let hut: ReturnType<typeof cottage> | null = null;
  if (P.hut) {
    const hx = A.x - ux * 9 + uz * 4, hz = A.z - uz * 9 - ux * 4;
    const hy = g(hx, hz) + 0.1;
    hut = cottage(b, { id: plan.id + ':hut', f: new Frame(hx, hz, ry - Math.PI / 2), y: hy, hw: 2.0, hd: 2.4, wall: 'wattle', roof: 'thatch', wallH: 2.1, lived: true, rng, windows: 1 });
  }
  const bx = A.x - ux * 3 + uz * 1.4, bz = A.z - uz * 3 - ux * 1.4, by = Math.max(g(bx, bz), P.level + 0.5);
  b.wood.box('darkwood', bx, by + 1.2, bz, 0.12, 2.4, 0.12, ry);
  b.wood.box('darkwood', bx, by + 2.35, bz, 0.6, 0.1, 0.1, ry, { collide: false });
  b.wood.cyl('bronze', bx + 0.25, by + 2.1, bz, 0.12, 0.18, 0.28, 8, 0, { collide: false });
  const bp = V(bx, by + 2.1, bz);
  b.item({ id: plan.id + ':bell', pos: bp, radius: 0.5, range: 2.4, verb: () => 'Ring the bell', use: () => ctx.audio.bell(bp, 0.25, 0) });
  const period = P.period, dwell = 30;
  let prevDocked = true;
  return b.finish((dt, time, eye) => {
    hut?.update(dt);
    const s = shuttle(time, period, dwell);
    const x = lerp(stops[0].x, stops[1].x, s.u), z = lerp(stops[0].z, stops[1].z, s.u);
    raft.holder.position.set(x, deckY + Math.sin(time * 0.9) * 0.02, z);
    raft.holder.rotation.set(Math.sin(time * 0.7) * 0.01, ry, Math.sin(time * 0.6) * 0.012);
    raft.sync();
    pole.rotation.z = s.docked ? 0.15 : 0.5 + Math.sin(time * 1.2) * 0.25 * s.dir;
    if (s.docked !== prevDocked && Math.hypot(eye.x - x, eye.z - z) < 60) ctx.audio.thud(V(x, deckY, z), 0.4);
    prevDocked = s.docked;
  });
}

// =================================================================== ribs of something enormous
export function buildRibs(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const P = plan.params as any;
  const rng = new Rng(plan.seed);
  const pts = P.pts as { x: number; z: number; y: number }[];
  const boneM = P.bone === 'fossil' ? 'fossil' : 'bone';
  const ca = Math.cos(P.ang), sa = Math.sin(P.ang);
  const nx = -sa, nz = ca; // across the body
  const n = pts.length;
  const spineH = (i: number) => P.span * 0.85 * Math.pow(1 - i / (n - 1), 0.55) + 0.6;
  // ribs: half-hoops from the ground on one side, over the spine, down to the other side (some broken)
  for (let i = 1; i < n - 1; i++) {
    const p = pts[i], H = spineH(i), half = P.span * 0.55 * (1 - i / n * 0.5);
    for (const side of [-1, 1]) {
      if (rng.chance(0.18)) continue; // fallen
      const curve: THREE.Vector3[] = [];
      for (let k = 0; k <= 10; k++) {
        const t = k / 10, a = t * Math.PI / 2;
        const r = half * Math.sin(a) * (1 + 0.15 * Math.sin(t * Math.PI)), up = H * Math.cos(a) * (1 - 0.1 * t);
        curve.push(V(p.x + nx * side * r + Math.cos(P.ang) * P.lean * t * 3, p.y + up - 0.3, p.z + nz * side * r + Math.sin(P.ang) * P.lean * t * 3));
      }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve), 12, 0.32 - i * 0.012, 6);
      b.kit('bone').add(boneM, tube, undefined, {});
    }
  }
  // the spine: vertebrae along the top with an invisible walk along them, from the tail to the neck
  for (let i = 0; i < n - 1; i++) {
    const p = pts[i], q = pts[i + 1];
    const ya = p.y + spineH(i), yb = q.y + spineH(i + 1);
    const steps = 3;
    for (let k = 0; k < steps; k++) { const t = (k + 0.5) / steps; b.kit('bone').box(boneM, lerp(p.x, q.x, t), lerp(ya, yb, t) - 0.25, lerp(p.z, q.z, t), 0.8, 0.5, 0.9, -P.ang + rng.range(-0.1, 0.1), { collide: false }); }
    b.kit('bone').ramp(boneM, p.x, ya, p.z, q.x, yb, q.z, 1.0, { visible: false });
  }
  // the tail reaches the ground: the way up
  const t0 = pts[n - 1];
  b.kit('bone').ramp(boneM, t0.x + ca * 4, t0.y + 0.05, t0.z + sa * 4, t0.x, t0.y + spineH(n - 1), t0.z, 1.1);
  // the skull: a hollow vault lying on its side at the head; walk in through the jaw
  const h = pts[0];
  const sr = P.span * 0.42;
  const ring = 22;
  for (let k = 0; k < ring; k++) {
    const a = k / ring * Math.PI * 2;
    const facing = Math.cos(a) * -ca + Math.sin(a) * -sa;
    if (facing < -0.85) continue; // the open jaw faces back along the body
    const x = h.x - ca * sr * 0.6 + Math.cos(a) * sr, z = h.z - sa * sr * 0.6 + Math.sin(a) * sr;
    const tall = sr * (1.1 + 0.25 * Math.sin(a * 3));
    b.kit('bone').box(boneM, x, h.y + tall / 2, z, sr * 2 * Math.PI / ring + 0.1, tall, 0.5, -a + Math.PI / 2);
  }
  const dome = new THREE.SphereGeometry(sr * 1.02, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 0.55, 1);
  b.kit('bone').add(boneM, dome, new THREE.Matrix4().makeTranslation(h.x - ca * sr * 0.6, h.y + sr * 1.1, h.z - sa * sr * 0.6), { collide: false });
  const inner = dome.clone(); const ip = inner.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < ip.count; i += 3) { const t = [ip.getX(i + 1), ip.getY(i + 1), ip.getZ(i + 1)]; ip.setXYZ(i + 1, ip.getX(i + 2), ip.getY(i + 2), ip.getZ(i + 2)); ip.setXYZ(i + 2, t[0], t[1], t[2]); }
  const innerNI = inner.index ? inner.toNonIndexed() : inner;
  if (inner.index) { const q = innerNI.getAttribute('position') as THREE.BufferAttribute; for (let i = 0; i < q.count; i += 3) { const t = [q.getX(i + 1), q.getY(i + 1), q.getZ(i + 1)]; q.setXYZ(i + 1, q.getX(i + 2), q.getY(i + 2), q.getZ(i + 2)); q.setXYZ(i + 2, t[0], t[1], t[2]); } }
  innerNI.computeVertexNormals();
  b.kit('bone').add(boneM, innerNI, new THREE.Matrix4().makeTranslation(h.x - ca * sr * 0.6, h.y + sr * 1.1 - 0.05, h.z - sa * sr * 0.6), { collide: false });
  // eye sockets: two holes of daylight (bright discs seen from inside)
  const zx = h.x - ca * sr * 0.6, zz = h.z - sa * sr * 0.6;
  b.zone('enclosed', [zx - sr * 0.6, h.y, zz - sr * 0.6], [zx + sr * 0.6, h.y + sr * 1.4, zz + sr * 0.6], 0.65, plan.id);
  b.earth.cyl('gravel', zx, h.y + 0.05, zz, sr * 0.95, sr, 0.1, 14, 0, {});
  let creak = rng.range(10, 30);
  return b.finish((dt, time, eye) => {
    creak -= dt;
    if (creak < 0) { creak = rng.range(14, 40); const wind = (window as any).__windK ?? 1; if (wind > 0.8 && Math.hypot(eye.x - plan.x, eye.z - plan.z) < 80) ctx.audio.reedNote(V(zx, h.y + sr, zz), 73.4, 0.6); }
  });
}

// =================================================================== speaking balconies
export function buildBalconies(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const P = plan.params as any;
  const c = Math.cos(plan.rot), s = Math.sin(plan.rot);
  const at = (lx: number, lz: number) => ({ x: plan.x + lx * c - lz * s, z: plan.z + lx * s + lz * c });
  const ry = -plan.rot;
  const wob = (lx: number) => Math.sin(lx * 0.07) * 2.2;
  const g = groundOf(ctx);
  const mat_ = P.style === 'carved' ? 'chalk' : 'plank';
  const balconies: THREE.Vector3[] = [];
  for (const side of [-1, 1]) {
    const lzWall = (lx: number) => wob(lx) + side * (P.half - 1.0);
    const by = plan.y - P.drop;
    // a stair cut down along the wall from the rim
    const lx0 = -12 * side, lx1 = -1.6 * side;
    const steps = Math.ceil(P.drop / 0.22);
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps, lx = lerp(lx0, lx1, t);
      const p = at(lx, lzWall(lx));
      b.stone.box(mat_, p.x, lerp(plan.y, by, t) - 0.15 - 1.0, p.z, Math.abs(lx1 - lx0) / steps + 0.05, 2.0, 1.3, ry, { collide: false });
    }
    const pa = at(lx0, lzWall(lx0)), pb = at(lx1, lzWall(lx1));
    b.stone.ramp(mat_, pa.x, plan.y + 0.05, pa.z, pb.x, by, pb.z, 1.3, { visible: false });
    // parapet on the open side of the stair
    const pa2 = at(lx0, lzWall(lx0) - side * 0.75), pb2 = at(lx1, lzWall(lx1) - side * 0.75);
    b.stone.beam(mat_, V(pa2.x, plan.y + 0.5, pa2.z), V(pb2.x, by + 0.5, pb2.z), 0.2);
    b.stone.ramp(mat_, pa2.x, plan.y + 0.5, pa2.z, pb2.x, by + 0.5, pb2.z, 0.2, { visible: false });
    // the balcony: a half-round platform jutting out over the ravine with a low wall
    const bc = at(0, wob(0) + side * (P.half - 1.6));
    b.stone.cyl(mat_, bc.x, by - 0.2, bc.z, 1.9, 1.6, 0.4, 12, 0, {});
    b.stone.cyl(mat_, bc.x, by - 1.4, bc.z, 1.2, 0.3, 2.0, 10, 0, { collide: false });
    for (let k = 0; k < 9; k++) {
      const a = (k / 8 - 0.5) * Math.PI + (side > 0 ? -Math.PI / 2 : Math.PI / 2) + plan.rot;
      const px = bc.x + Math.cos(a) * 1.8, pz = bc.z + Math.sin(a) * 1.8;
      b.stone.box(mat_, px, by + 0.45, pz, 0.6, 0.9, 0.22, -a + Math.PI / 2);
    }
    balconies.push(V(bc.x, by + 1.5, bc.z));
    // a stone bench at the back
    const bench = at(0, wob(0) + side * (P.half - 0.5));
    b.stone.box(mat_, bench.x, by + 0.22, bench.z, 1.6, 0.44, 0.45, ry);
    void g;
  }
  // a thin stream on the floor sounds in the ravine
  let echoT = -1, echoAt = 0, answer = 0;
  balconies.forEach((p, i) => {
    b.item({
      id: plan.id + ':call' + i, pos: p.clone().setY(p.y - 0.5), radius: 1.6, range: 2.2,
      verb: () => (echoT >= 0 ? null : 'Call out'),
      use: () => {
        ctx.audio.tone(p, 196, 0.12, 0.9, 'triangle', 0.08, 4); ctx.audio.tone(p, 293.7, 0.06, 0.8, 'sine', 0.1, 4);
        echoT = 0; echoAt = 1 - i; answer++;
      },
    });
  });
  let loop: ReturnType<typeof ctx.audio.loop> | null = null;
  const floorMid = at(0, wob(0));
  return b.finish((dt, time, eye) => {
    if (echoT >= 0) {
      echoT += dt;
      const q = balconies[echoAt];
      // the voice comes back from the other balcony: the same notes, softer, then a second time fainter
      if (echoT > 0.55 && echoT - dt <= 0.55) { ctx.audio.tone(q, 196, 0.07, 1.0, 'triangle', 0.08, 6); ctx.audio.tone(q, 293.7, 0.035, 0.9, 'sine', 0.1, 6); }
      if (echoT > 1.3 && echoT - dt <= 1.3) { ctx.audio.tone(q, 196, 0.03, 1.2, 'triangle', 0.1, 8); if (answer % 3 === 0) ctx.audio.tone(q, 246.9, 0.025, 1.4, 'sine', 0.2, 8); }
      if (echoT > 2.2) echoT = -1;
    }
    const d = Math.hypot(eye.x - floorMid.x, eye.z - floorMid.z);
    if (!loop && d < 50) loop = ctx.audio.loop('water', V(floorMid.x, P.floor, floorMid.z), 0.6);
    if (loop && d > 60) { loop.stop(); loop = null; }
  }, () => loop?.stop());
}

// =================================================================== the lane the tide leaves
export function buildDrownedLane(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const P = plan.params as any;
  const rng = new Rng(plan.seed);
  const f = new Frame(plan.x, plan.z, -plan.rot);
  const motif = P.motif ?? {};
  const houses: ReturnType<typeof cottage>[] = [];
  (P.houses as any[]).forEach((h, i) => {
    const tav = i === P.tavern;
    const ruined = tav ? 0 : h.roof ? 0.15 : clamp(1 - h.wallH / 3.8, 0.2, 0.7);
    const hf = new Frame(f.x(h.lx, h.lz), f.z(h.lx, h.lz), f.ry + (h.lz > 0 ? Math.PI : 0));
    houses.push(cottage(b, { id: plan.id + ':h' + i, f: hf, y: P.floor + 0.05, hw: h.hw, hd: h.hd, wall: motif.stone ?? 'greyGranite', roof: 'slate', wallH: tav ? 3.6 : h.wallH, rise: 1.6, ruined, noRoof: !(tav || h.roof), lived: false, bunk: tav, hearth: true, rng, windows: 2 }));
    // weed and salt lines on the walls: the high-water mark
    for (const [ax, az, bx2, bz2] of [[-h.hw, -h.hd, h.hw, -h.hd], [h.hw, -h.hd, h.hw, h.hd], [-h.hw, h.hd, -h.hw, -h.hd]]) {
      const [x0, z0] = hf.p(ax, az), [x1, z1] = hf.p(bx2, bz2);
      const Lw = Math.hypot(x1 - x0, z1 - z0);
      b.kit('cloth').box('moss', (x0 + x1) / 2, P.hi - 0.15, (z0 + z1) / 2, Lw + 0.02, 0.3, 0.37, -Math.atan2(z1 - z0, x1 - x0), { collide: false });
    }
    if (i === P.bathAt) {
      // a stone bath sunk in the floor, still holding water when the tide is out
      const [x, z] = hf.p(0, h.hd * 0.1);
      for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2; b.stone.box('limeWhite', x + Math.cos(a) * 1.05, P.floor + 0.2, z + Math.sin(a) * 1.05, 0.5, 0.4, 0.22, -a + Math.PI / 2); }
      const pool = waterSheet(0, 0, x - 1, x + 1, z - 1, z + 1, 0.25, (px, pz) => (Math.hypot(px - x, pz - z) < 0.95 ? P.floor + 0.28 : null), 0.4);
      if (pool) b.group.add(pool);
    }
    if (tav) {
      // an outside stair to the roof terrace above the high water
      const [s0x, s0z] = hf.p(h.hw + 0.7, h.hd - 0.3), [s1x, s1z] = hf.p(h.hw + 0.7, -h.hd + 0.6);
      b.stone.stairs(motif.stone ?? 'greyGranite', s0x, P.floor + 0.05, s0z, s1x, P.floor + 3.6, s1z, 1.0, 14);
      b.stone.box('slate', hf.cx, P.floor + 3.62, hf.cz, h.hw * 2 + 0.7, 0.14, h.hd * 2 + 0.7, hf.ry);
      for (const sd of [-1, 1]) { const [px, pz] = hf.p(sd * (h.hw + 0.3), 0); b.stone.box(motif.stone ?? 'greyGranite', px, P.floor + 4.0, pz, 0.25, 0.7, h.hd * 2, hf.ry); }
    }
  });
  // the causeway: posts and planks above the high-water line, from the rim to the tavern
  const cz = 0;
  const cx0 = P.causeway.from, cx1 = P.causeway.to + (P.houses[P.tavern].hw + 0.7) * Math.sign(P.causeway.to - cx0);
  const deck = P.hi + 0.35;
  const n = Math.ceil(Math.abs(cx1 - cx0) / 0.4);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, lx = lerp(cx0, cx1, t);
    const [x, z] = f.p(lx, cz + Math.sin(lx * 0.2) * 0.3);
    b.wood.box('plank', x, deck + rng.range(-0.02, 0.02), z, 0.38, 0.08, 1.1, f.ry + rng.range(-0.04, 0.04), { collide: false });
    if (i % 6 === 0) for (const sd of [-1, 1]) { const [px, pz] = f.p(lx, cz + sd * 0.6); b.wood.box('darkwood', px, (deck + P.floor - 0.5) / 2, pz, 0.14, deck - P.floor + 0.5, 0.14, f.ry, { collide: false }); }
  }
  const [ax, az] = f.p(cx0, cz), [bx, bz] = f.p(cx1, cz);
  b.wood.ramp('plank', ax, deck, az, bx, deck, bz, 1.1, { visible: false });
  const rim = f.p(cx0 - 3 * Math.sign(cx1 - cx0), cz);
  b.wood.ramp('plank', rim[0], groundOf(ctx)(rim[0], rim[1]) + 0.05, rim[1], ax, deck, az, 1.1);
  // the tide itself
  const R = P.R * 1.22;
  const sheet = waterSheet(0, 0, plan.x - R, plan.x + R, plan.z - R, plan.z + R, 2, (x, z) => (Math.hypot(x - plan.x, z - plan.z) < R ? 0 : null), 2.5);
  if (sheet) b.group.add(sheet);
  const water = plan.waters[0];
  let loop: ReturnType<typeof ctx.audio.loop> | null = null;
  let prev = 0;
  return b.finish((dt, time, eye) => {
    for (const h of houses) h.update(dt);
    const lv = water.level(plan.x, plan.z, time) ?? P.lo;
    if (sheet) { sheet.position.y = lv; sheet.visible = lv > P.floor - 0.4; }
    const d = Math.hypot(eye.x - plan.x, eye.z - plan.z);
    if (!loop && d < P.R + 40) loop = ctx.audio.loop('rush', V(plan.x, lv, plan.z), 0.3);
    if (loop) { loop.setGain(Math.abs(lv - prev) / Math.max(dt, 1e-3) * 8 + 0.15); if (d > P.R + 60) { loop.stop(); loop = null; } }
    prev = lv;
  }, () => loop?.stop());
}

// =================================================================== the walking village
export function walkerPose(P: any, time: number) {
  const pts = P.pts as { x: number; z: number }[];
  // arc length table
  const L: number[] = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const total = L[L.length - 1];
  const dwell = 70;
  const travel = (P.period - dwell * 2) / 2;
  const t = ((time % P.period) + P.period) % P.period;
  let u: number, kneel = 0, dir = 1;
  const env = (k: number) => smoothstep(0, 0.12, k) * (1 - smoothstep(0.88, 1, k));
  if (t < dwell) { u = 0; kneel = env(t / dwell); }
  else if (t < dwell + travel) { u = (t - dwell) / travel; }
  else if (t < dwell * 2 + travel) { u = 1; kneel = env((t - dwell - travel) / dwell); dir = -1; }
  else { u = 1 - (t - dwell * 2 - travel) / travel; dir = -1; }
  const s = u * total;
  let i = 1; while (i < L.length - 1 && L[i] < s) i++;
  const k = (s - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]);
  const x = lerp(pts[i - 1].x, pts[i].x, k), z = lerp(pts[i - 1].z, pts[i].z, k);
  const dx = (pts[i].x - pts[i - 1].x) * dir, dz = (pts[i].z - pts[i - 1].z) * dir;
  return { x, z, heading: Math.atan2(-dx, -dz), kneel, moving: kneel === 0 && u > 0 && u < 1, dist: s };
}

export function buildWalker(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const P = plan.params as any;
  const rng = new Rng(plan.seed);
  const g = groundOf(ctx);
  const S = P.scale;
  const root = new THREE.Group(); b.group.add(root);
  const body = new THREE.Group(); root.add(body);
  const hideM = mat(P.species === 'moss' ? 'turf' : 'ochreStone');
  // the beast: a long low hill on legs; its back is a meadow with huts on it
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), hideM);
  shell.scale.set(9 * S, 4.2 * S, 17 * S); shell.castShadow = true; body.add(shell);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), mat('furDark'));
  belly.scale.set(8.2 * S, 3.2 * S, 15.5 * S); belly.position.y = -1.6 * S; body.add(belly);
  const head = new THREE.Group(); head.position.set(0, -0.5 * S, -16.5 * S); body.add(head);
  const hm = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), mat('furDark')); hm.scale.set(2.6 * S, 2.2 * S, 3.6 * S); hm.position.z = -2.2 * S; head.add(hm);
  for (const sd of [-1, 1]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.25 * S, 6, 5), plainMat(0x1a1612, 0x201810)); eye.position.set(sd * 1.6 * S, 0.5 * S, -4.2 * S); head.add(eye); }
  // the walkable back: a gently domed deck (moving collider) and a tail that lowers to the ground
  const deckTop = 3.95 * S;
  const dk = new Kit();
  const dg = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const dp = dg.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < dp.count; i++) { const x = dp.getX(i), z = dp.getZ(i); const r2 = x * x + z * z; dp.setXYZ(i, x * 7 * S, -r2 * 0.9 * S, z * 14 * S); }
  dg.computeVertexNormals();
  dk.add('turf', dg, undefined, {});
  // huts on the back (walls with a door gap, low roofs) and posts with lanterns
  const huts: { x: number; z: number }[] = [];
  for (let i = 0; i < P.huts; i++) {
    const hz = (-8 + i * 16 / Math.max(1, P.huts - 1)) * S, hx = (i % 2 ? 2.4 : -2.4) * S;
    huts.push({ x: hx, z: hz });
    const y0 = -((hx / (7 * S)) ** 2 + (hz / (14 * S)) ** 2) * 0.9 * S;
    const hw = 1.5, hd = 1.8;
    const walls: [number, number, number, number, boolean][] = [[-hw, hd, hw, hd, true], [hw, hd, hw, -hd, false], [hw, -hd, -hw, -hd, false], [-hw, -hd, -hw, hd, false]];
    for (const [ax, az, bx, bz, door] of walls) dk.wall('wattle', hx + ax, hz + az, hx + bx, hz + bz, y0, 1.9, 0.12, door ? [{ at: Math.hypot(bx - ax, bz - az) / 2, w: 0.9, y0: 0, y1: 1.7 }] : []);
    dk.gable('thatch', hx, hz, 0, hw, hd, y0 + 1.9, 1.1, 0.35, { collide: false });
    dk.box('fur', hx + 0.8, y0 + 0.2, hz - 0.5, 0.8, 0.3, 1.6, 0, { collide: false });
  }
  // rails along the flanks so nobody steps off the back while it walks
  for (const sd of [-1, 1]) dk.box('darkwood', sd * 6.4 * S, -0.3 * S, 0, 0.1, 1.2, 22 * S, 0, { visible: false });
  const deck = movingPart(ctx, plan.id + ':back', dk, 'grass', body);
  deck.holder.position.y = deckTop;
  // tail ramp: hinged at the rump, lowered to the ground when kneeling
  const tk = new Kit();
  const TL = 13 * S;
  tk.box('turf', 0, 0, TL / 2, 2.4, 0.4, TL);
  const tail = movingPart(ctx, plan.id + ':tail', tk, 'grass', body);
  tail.holder.position.set(0, deckTop - 1.0 * S, 13.5 * S);
  // legs: six pillars
  const legs: { g: THREE.Group; x: number; z: number; ph: number }[] = [];
  for (const lz of [-10, 0, 10]) for (const sd of [-1, 1]) {
    const lg = new THREE.Group(); lg.position.set(sd * 6.5 * S, -2 * S, lz * S); body.add(lg);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1.0 * S, 1.4 * S, 8 * S, 8), mat('furDark')); m.position.y = -4 * S; m.castShadow = true; lg.add(m);
    legs.push({ g: lg, x: sd, z: lz, ph: (lz / 10 + (sd > 0 ? 1 : 0)) * Math.PI / 2 });
  }
  const H = 8.5 * S; // body centre above ground when standing
  let phase = 0, rumbleT = 0;
  const m4 = new THREE.Matrix4();
  void m4; void angleDiff;
  let lastX = NaN, lastZ = NaN;
  const pos = V(0, 0, 0);
  let headingS = 0;
  return b.finish((dt, time, eye) => {
    const p = walkerPose(P, time);
    const gy = (g(p.x, p.z) + g(p.x + Math.sin(p.heading) * 10, p.z + Math.cos(p.heading) * 10) + g(p.x - Math.sin(p.heading) * 10, p.z - Math.cos(p.heading) * 10)) / 3;
    if (Number.isNaN(lastX) || Math.hypot(p.x - lastX, p.z - lastZ) > 30) { headingS = p.heading; pos.set(p.x, gy, p.z); }
    headingS += angleDiff(headingS, p.heading) * Math.min(1, dt * 0.3);
    pos.y = lerp(pos.y, gy, Math.min(1, dt * 0.8));
    const moved = Number.isNaN(lastX) ? 0 : Math.hypot(p.x - lastX, p.z - lastZ);
    lastX = p.x; lastZ = p.z;
    phase += moved * 0.35;
    root.position.set(p.x, pos.y, p.z);
    root.rotation.y = headingS;
    const k = p.kneel;
    body.position.y = H - k * 5.2 * S + Math.sin(phase * 2) * 0.12 * S * (p.moving ? 1 : 0);
    body.rotation.z = Math.sin(phase) * 0.012 * (p.moving ? 1 : 0);
    head.rotation.x = Math.sin(time * 0.2) * 0.05 + k * 0.25;
    for (const L of legs) {
      const sw = Math.sin(phase + L.ph) * 0.18 * (p.moving ? 1 : 0);
      L.g.rotation.x = sw * (1 - k) + k * (L.z > 0 ? 1.2 : -1.2);
      L.g.scale.y = 1 - k * 0.45;
    }
    // tail: up and curled while walking, laid down to the ground while kneeling
    const rumpY = body.position.y + deckTop - 1.0 * S;
    const reach = Math.asin(clamp((rumpY - 0.1) / TL, 0, 1));
    tail.holder.rotation.x = lerp(-0.35, reach, smoothstep(0.5, 0.95, k));
    root.updateMatrixWorld(true);
    deck.sync(); tail.sync();
    // the ground rumbles with each slow step; you hear it long before you see it
    rumbleT -= dt;
    if (p.moving && rumbleT <= 0) {
      rumbleT = 2.6;
      const d = Math.hypot(eye.x - p.x, eye.z - p.z);
      if (d < 900) ctx.audio.rumble(V(p.x, pos.y, p.z), clamp(1.2 - d / 900, 0.15, 1));
    }
  });
}
