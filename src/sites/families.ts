// Builders for the generated families (part one): small and common places.
// Every builder reads only its plan; the same plan always builds the same place.
import * as THREE from 'three';
import { SiteBuilder, SiteCtx, SiteInstance, movingPart } from './core';
import type { SitePlan } from '../world/types';
import { Kit } from '../render/kit';
import { mat, plainMat } from '../render/materials';
import { Rng } from '../core/rng';
import { clamp, lerp } from '../core/math';
import { Frame, cottage, drystoneRing, sheep, crane, wander, Animal } from './common';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const groundOf = (ctx: SiteCtx) => (x: number, z: number) => { const h = ctx.w.height(x, z); return Number.isNaN(h) ? ctx.w.baseHeight(x, z) : h; };
/** A group whose children use world coordinates. */
function worldGroup(b: SiteBuilder) { const g = new THREE.Group(); g.position.set(-b.origin.x, 0, -b.origin.z); b.group.add(g); return g; }

/** Helical ramp collider (invisible) between two radii. */
function helixRamp(k: Kit, cx: number, cz: number, r0: number, r1: number, y0: number, y1: number, a0: number, a1: number) {
  const n = Math.ceil(Math.abs(a1 - a0) / 0.12);
  const pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const ta = a0 + (a1 - a0) * i / n, tb = a0 + (a1 - a0) * (i + 1) / n;
    const ya = lerp(y0, y1, i / n), yb = lerp(y0, y1, (i + 1) / n);
    const A = [cx + Math.cos(ta) * r0, ya, cz + Math.sin(ta) * r0], B = [cx + Math.cos(ta) * r1, ya, cz + Math.sin(ta) * r1];
    const C = [cx + Math.cos(tb) * r1, yb, cz + Math.sin(tb) * r1], D = [cx + Math.cos(tb) * r0, yb, cz + Math.sin(tb) * r0];
    pos.push(...A, ...B, ...C, ...A, ...C, ...D, ...A, ...C, ...B, ...A, ...D, ...C);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  k.add('greyGranite', g, undefined, { visible: false });
}

// =================================================================== cairn / standing stone / lookout tower
export function buildCairn(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const rng = new Rng(plan.seed);
  const P = plan.params as any;
  const g = groundOf(ctx);
  const x = plan.x, z = plan.z, y = plan.y;
  const stone = (P.motif?.stone as string) ?? 'greyGranite';
  if (P.kind === 'cairn') {
    let level = 0, r = 1.4;
    while (r > 0.25) {
      const n = Math.max(1, Math.round(r * 5));
      for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2 + level; b.rock('rock', x + Math.cos(a) * r * 0.7, y + level * 0.42 + 0.2, z + Math.sin(a) * r * 0.7, rng.range(0.28, 0.42), 0.6, rng.range(0, 3)); }
      level++; r -= 0.32;
    }
    b.rock('rock', x, y + level * 0.42 + 0.25, z, 0.3, 1.2);
  } else if (P.kind === 'stone') {
    // a standing stone with a hole worn through it at eye height: you look through it at the land
    const h = P.h + 1.2, ry = P.door;
    const k = b.stone;
    k.box(stone, x, y + 0.5, z, 1.5, 1.0, 0.6, ry);
    k.box(stone, x, y + h * 0.5 + 0.4, z, 1.25, h * 0.55, 0.55, ry + 0.03);
    const f = new Frame(x, z, ry);
    for (const s of [-1, 1]) k.box(stone, f.x(s * 0.42, 0), y + 1.55, f.z(s * 0.42, 0), 0.42, 0.5, 0.55, ry);
    k.box(stone, x, y + 2.2, z, 1.25, 0.8, 0.55, ry - 0.02);
    for (let i = 0; i < 6; i++) b.rock('rock', x + rng.range(-3, 3), g(x, z) + 0.05, z + rng.range(-3, 3), rng.range(0.2, 0.45), 0.5);
  } else {
    // a ruined lookout tower with a spiral stair to a broken parapet
    const R = 2.7, inner = 2.2, h = P.h, door = P.door;
    const n = 28;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      const da = Math.abs(((a - door + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      const top = h - (Math.sin(a * 3 + plan.seed) * 0.5 + 0.5) * rng.range(0.2, 2.4);
      const cx = x + Math.cos(a) * (R + inner) / 2, cz = z + Math.sin(a) * (R + inner) / 2;
      if (da < 0.22) { b.stone.box(stone, cx, y + 2.2 + (top - 2.2) / 2, cz, 0.68, top - 2.2, R - inner + 0.05, -a + Math.PI / 2); continue; }
      b.stone.box(stone, cx, y + top / 2, cz, 0.68, top, R - inner + 0.05, -a + Math.PI / 2);
    }
    b.stone.box(stone, x + Math.cos(door) * (R + inner) / 2, y + 2.2, z + Math.sin(door) * (R + inner) / 2, 1.0, 0.25, R - inner + 0.2, -door + Math.PI / 2, { collide: false });
    // central newel and the steps
    b.stone.cyl(stone, x, y + h / 2 - 0.4, z, 0.45, 0.5, h - 0.8, 8);
    const topY = h - 1.4;
    const a0 = door + Math.PI * 0.45, turns = topY / 3.2;
    const a1 = a0 + turns * Math.PI * 2;
    const steps = Math.ceil(topY / 0.24);
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps, a = lerp(a0, a1, t);
      const sy = y + lerp(0, topY, t);
      b.stone.box(stone, x + Math.cos(a) * 1.3, sy - 0.12, z + Math.sin(a) * 1.3, 1.7, 0.24, 0.62, -a, { collide: false });
    }
    helixRamp(b.stone, x, z, 0.45, inner - 0.05, y + 0.12, y + topY, a0, a1);
    // the top floor (leaving the stairwell open) and a low parapet ledge
    const gapA = a1 - 1.1;
    for (let i = 0; i < 16; i++) {
      const a = gapA + 1.1 + i / 16 * (Math.PI * 2 - 1.1);
      b.wood.box('plank', x + Math.cos(a) * 1.3, y + topY - 0.06, z + Math.sin(a) * 1.3, 1.75, 0.12, 0.62, -a);
    }
    b.wood.cyl('plank', x, y + topY - 0.06, z, 0.5, 0.5, 0.12, 8);
    b.zone('enclosed', [x - 1.5, y, z - 1.5], [x + 1.5, y + topY - 0.5, z + 1.5], 0.55, plan.id);
    b.earth.box('mud', x, y - 0.1, z, 4.2, 0.2, 4.2);
  }
  return b.finish();
}

// =================================================================== shepherd's hut with its pen
export function buildShepherdHut(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const rng = new Rng(plan.seed);
  const P = plan.params as any;
  const g = groundOf(ctx);
  const f = new Frame(plan.x, plan.z, -plan.rot);
  const stone = P.stone ?? 'greyGranite';
  const lived = rng.chance(0.55);
  const hut = cottage(b, { id: plan.id, f, y: plan.y, hw: P.hw, hd: P.hd, wall: stone, roof: P.roof === 'shingle' ? 'thatch' : P.roof, wallH: 2.1, rise: 1.7, hearth: P.hearth, bunk: P.bunk, lived, rng, windows: 1 });
  const animals: Animal[] = [];
  const ag = worldGroup(b);
  let pen: { x: number; z: number; R: number } | null = null;
  if (P.pen) {
    const [px, pz] = f.p(-P.hw - P.penR - 1.2, rng.range(-1, 1));
    pen = { x: px, z: pz, R: P.penR };
    const pf = new Frame(px, pz, 0);
    const gate = Math.atan2(plan.z - pz, plan.x - px);
    drystoneRing(b, pf, g, P.penR, gate, stone, rng);
    // a hurdle gate across the gap, swinging on a post
    const gk = new Kit(); for (let i = 0; i < 4; i++) gk.box('wood', 0.7, 0.25 + i * 0.25, 0, 1.4, 0.06, 0.05); gk.box('wood', 0.05, 0.55, 0, 0.08, 1.1, 0.08); gk.box('wood', 1.35, 0.55, 0, 0.08, 1.1, 0.08);
    const gp = movingPart(ctx, plan.id + ':gate', gk, 'wood', b.group);
    const gx = px + Math.cos(gate - 0.62 / P.penR * 1.2) * P.penR, gz = pz + Math.sin(gate - 0.62 / P.penR * 1.2) * P.penR;
    gp.holder.position.set(gx - b.origin.x, g(gx, gz), gz - b.origin.z);
    const st = ctx.state(plan.id + ':gate');
    let ga = st.open ? 1 : 0;
    const gpos = V(px + Math.cos(gate) * P.penR, g(px, pz) + 0.7, pz + Math.sin(gate) * P.penR);
    b.item({ id: plan.id + ':gate', pos: gpos, radius: 0.8, range: 2.0, verb: () => (st.open ? 'Close the gate' : 'Lift the hurdle aside'), use: () => { st.open = !st.open; ctx.changed(); ctx.audio.creak(gpos); } });
    const baseA = -(gate + Math.PI / 2);
    const nAnimals = rng.int(2, 6);
    for (let i = 0; i < nAnimals; i++) {
      const a = sheep(rng, rng.chance(0.7) ? 'furPale' : 'fur');
      const an = rng.range(0, Math.PI * 2), r = rng.range(0, P.penR * 0.6);
      a.x = px + Math.cos(an) * r; a.z = pz + Math.sin(an) * r; a.tx = a.x; a.tz = a.z;
      ag.add(a.root); animals.push(a);
    }
    let bleat = rng.range(5, 20);
    return b.finish((dt, time, eye) => {
      hut.update(dt);
      ga += ((st.open ? 1 : 0) - ga) * Math.min(1, dt * 3);
      gp.holder.rotation.y = baseA + ga * 1.5; gp.sync();
      const near = Math.hypot(eye.x - px, eye.z - pz) < 60;
      if (near) for (const a of animals) wander(a, dt, rng, px, pz, P.penR * 0.7, g, { x: eye.x, z: eye.z, r: 2.2 });
      bleat -= dt;
      if (bleat < 0 && near && animals.length) { bleat = rng.range(8, 25); const a = animals[rng.int(0, animals.length - 1)]; ctx.audio.tone(V(a.x, a.y + 0.7, a.z), 340 + rng.range(-30, 30), 0.05, 0.5, 'sawtooth', 0.05, 2); }
    });
  }
  if (P.lean) {
    // a lean-to of poles and turf against the side wall: peat stacked under it
    const [lx, lz] = f.p(P.hw + 1.0, 0);
    b.wood.box('turf', lx, plan.y + 1.5, lz, 2.2, 0.15, P.hd * 1.6, f.ry, { collide: false }, 0, 0.45);
    for (const s of [-1, 1]) { const [qx, qz] = f.p(P.hw + 1.9, s * P.hd * 0.7); b.wood.box('darkwood', qx, plan.y + 0.6, qz, 0.1, 1.2, 0.1, 0); }
    for (let i = 0; i < 9; i++) { const [qx, qz] = f.p(P.hw + 0.8 + (i % 3) * 0.3, -P.hd * 0.5 + Math.floor(i / 3) * 0.5); b.earth.box('mud', qx, plan.y + 0.15 + (i % 2) * 0.3, qz, 0.28, 0.26, 0.45, f.ry + rng.range(-0.2, 0.2), { collide: false }); }
  }
  void pen; void plainMat;
  return b.finish((dt) => hut.update(dt));
}

// =================================================================== hamlet
export function buildHamlet(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const rng = new Rng(plan.seed);
  const P = plan.params as any;
  const g = groundOf(ctx);
  const motif = P.motif ?? {};
  const houses = (P.houses as any[]).map((h, i) => cottage(b, {
    id: plan.id + ':h' + i, f: new Frame(h.x, h.z, -h.rot + Math.PI / 2 * 0), y: h.y, hw: h.hw, hd: h.hd,
    wall: i % 3 === 2 ? (motif.stone ?? 'greyGranite') : (motif.plaster ?? 'limeWhite'), roof: motif.roof ?? 'thatch',
    wallH: h.two ? 3.4 : 2.5, lived: h.lived, rng, windows: h.two ? 3 : 2,
  }));
  const lf = new Frame(plan.x, plan.z, -plan.rot);
  // the well, with a windlass and a bucket you can let down
  let bucketT = -1;
  const wellAt = { x: lf.x(rng.range(-3, 3), 0), z: lf.z(rng.range(-3, 3), 0) };
  if (P.well) {
    const wy = g(wellAt.x, wellAt.z);
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; b.stone.box(motif.stone ?? 'greyGranite', wellAt.x + Math.cos(a) * 0.85, wy + 0.4, wellAt.z + Math.sin(a) * 0.85, 0.5, 0.8, 0.3, -a + Math.PI / 2); }
    b.earth.cyl('mud', wellAt.x, wy - 1.5, wellAt.z, 0.7, 0.7, 0.1, 10, 0, { collide: false });
    for (const s of [-1, 1]) b.wood.box('darkwood', wellAt.x + s * 0.9, wy + 1.1, wellAt.z, 0.12, 1.5, 0.12);
    b.wood.cyl('wood', wellAt.x, wy + 1.55, wellAt.z, 0.09, 0.09, 1.9, 6, 0, { collide: false }, 0, Math.PI / 2);
    b.wood.cyl('wood', wellAt.x, wy + 1.0, wellAt.z, 0.13, 0.11, 0.2, 7, 0, { collide: false });
    const wp = V(wellAt.x, wy + 1.0, wellAt.z);
    b.item({ id: plan.id + ':well', pos: wp, radius: 0.9, range: 2.0, verb: () => (bucketT >= 0 ? null : 'Let the bucket down'), use: () => { bucketT = 0; ctx.audio.creak(wp); } });
  }
  // washing lines between poles, cloth in the motif's dye
  const cloths: THREE.Mesh[] = [];
  for (let l = 0; l < (P.lines ?? 0); l++) {
    const lz = (l % 2 ? 1 : -1) * 3.2, lx0 = rng.range(-8, 0), lx1 = lx0 + rng.range(5, 8);
    const a = lf.p(lx0, lz), c = lf.p(lx1, lz);
    for (const [px, pz] of [a, c]) b.wood.box('darkwood', px, g(px, pz) + 1.1, pz, 0.08, 2.2, 0.08);
    b.wood.rod('rope', V(a[0], g(a[0], a[1]) + 2.05, a[1]), V(c[0], g(c[0], c[1]) + 2.05, c[1]), 0.012, 3, { collide: false });
    const n = rng.int(2, 4);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, px = lerp(a[0], c[0], t), pz = lerp(a[1], c[1], t);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.0, 2, 3).translate(0, -0.5, 0), new THREE.MeshLambertMaterial({ map: mat(rng.chance(0.7) ? (motif.cloth ?? 'undyed') : 'undyed').map, side: THREE.DoubleSide }));
      m.position.set(px - b.origin.x, g(px, pz) + 2.05, pz - b.origin.z); m.rotation.y = -plan.rot; m.castShadow = true;
      b.group.add(m); cloths.push(m);
    }
  }
  const wy = P.well ? g(wellAt.x, wellAt.z) : 0;
  return b.finish((dt, time) => {
    for (const h of houses) h.update(dt);
    const wind = (window as any).__windK ?? 1;
    cloths.forEach((m, i) => { m.rotation.x = Math.sin(time * 2.1 + i) * 0.25 * wind + 0.15 * wind; });
    if (bucketT >= 0) {
      bucketT += dt;
      if (bucketT > 2.4 && bucketT - dt <= 2.4) ctx.audio.splash(V(wellAt.x, wy - 4, wellAt.z), 0.8);
      if (bucketT > 5) { bucketT = -1; ctx.audio.creak(V(wellAt.x, wy + 1, wellAt.z)); }
    }
  });
}

// =================================================================== crane pool
export function buildCranePool(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const rng = new Rng(plan.seed);
  const P = plan.params as any;
  const g = groundOf(ctx);
  const ag = worldGroup(b);
  const birds: Animal[] = [];
  for (let i = 0; i < P.cranes; i++) {
    const c = crane(rng);
    const an = rng.range(0, Math.PI * 2), r = rng.range(0, P.R * 0.6);
    c.x = plan.x + Math.cos(an) * r; c.z = plan.z + Math.sin(an) * r * 0.75; c.tx = c.x; c.tz = c.z; c.h = rng.range(0, 6);
    ag.add(c.root); birds.push(c);
  }
  if (P.post) {
    const px = plan.x + P.R * 0.9, pz = plan.z;
    b.wood.cyl('darkwood', px, g(px, pz) + 0.8, pz, 0.12, 0.15, 1.9, 6);
    b.wood.box('darkwood', px, g(px, pz) + 1.75, pz, 0.6, 0.08, 0.1, 0.5, { collide: false });
  }
  // a few stepping stones out into the shallows
  for (let i = 0; i < 4; i++) { const a = rng.range(0, Math.PI * 2), r = P.R * (0.75 + i * 0.08); const x = plan.x + Math.cos(a) * r, z = plan.z + Math.sin(a) * r * 0.75; b.rock('rock', x, P.lvl - 0.05, z, rng.range(0.35, 0.5), 0.45); }
  let callT = rng.range(6, 18);
  const wade = (x: number, z: number) => Math.max(g(x, z), P.lvl - 0.55);
  return b.finish((dt, time, eye) => {
    const near = Math.hypot(eye.x - plan.x, eye.z - plan.z) < 140;
    if (!near) return;
    let stepped = false;
    for (const c of birds) if (wander(c, dt, rng, plan.x, plan.z, P.R * 0.7, wade, { x: eye.x, z: eye.z, r: 7 })) stepped = true;
    if (stepped && rng.chance(0.25)) { const c = birds[0]; if (ctx.w.staticWater(c.x, c.z)) ctx.audio.splash(V(c.x, P.lvl, c.z), 0.25); }
    callT -= dt;
    if (callT < 0) { callT = rng.range(9, 30); const c = birds[rng.int(0, birds.length - 1)]; ctx.audio.craneCall(V(c.x, c.y + 1.6, c.z)); c.head.rotation.x = 0.6; }
  });
}

// =================================================================== footbridge
export function buildFootbridge(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const P = plan.params as any;
  const rng = new Rng(plan.seed);
  const A = P.A, B = P.B, deck = P.deck;
  const L = Math.hypot(B.x - A.x, B.z - A.z), ux = (B.x - A.x) / L, uz = (B.z - A.z) / L;
  const ry = -Math.atan2(uz, ux);
  const g = groundOf(ctx);
  if (P.arch) {
    // a stone hump: voussoirs in an arc, flags on top
    const n = Math.ceil(L / 0.6);
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = A.x + ux * L * t, z = A.z + uz * L * t;
      const rise = Math.sin(t * Math.PI) * Math.min(2, L * 0.08);
      const top = deck + rise;
      b.stone.box(P.stone, x, top - 0.25, z, 0.66, 0.5, 2.0, ry);
      for (const s of [-1, 1]) b.stone.box(P.stone, x - uz * s * 1.0, top + 0.3, z + ux * s * 1.0, 0.64, 0.6, 0.25, ry);
      const below = Math.max(g(x, z), (ctx.w.river(x, z)?.level ?? top) - 1.5);
      if (t < 0.12 || t > 0.88) b.stone.box(P.stone, x, (top - 0.5 + below) / 2, z, 0.66, Math.max(0.1, top - 0.5 - below), 1.9, ry, { collide: false });
    }
    b.stone.ramp(P.stone, A.x - ux * 2.5, Math.min(deck, P.ya + 0.8), A.z - uz * 2.5, A.x, deck, A.z, 1.9, { visible: false });
    b.stone.ramp(P.stone, B.x, deck, B.z, B.x + ux * 2.5, Math.min(deck, P.yb + 0.8), B.z + uz * 2.5, 1.9, { visible: false });
  } else {
    // timber: trestles, plank deck, one handrail
    const n = Math.ceil(L / 0.32);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = A.x + ux * L * t, z = A.z + uz * L * t;
      b.wood.box('plank', x, deck - 0.05 + rng.range(-0.01, 0.01), z, 0.3, 0.08, 1.4 + rng.range(-0.1, 0.1), ry + rng.range(-0.03, 0.03), { collide: false });
    }
    b.wood.box('plank', plan.x, deck - 0.05, plan.z, L, 0.08, 1.4, ry, { visible: false });
    const bents = Math.max(2, Math.ceil(L / 5));
    for (let i = 0; i <= bents; i++) {
      const t = i / bents, x = A.x + ux * L * t, z = A.z + uz * L * t;
      const bot = Math.min(g(x, z), (ctx.w.river(x, z)?.level ?? deck) - 1);
      for (const s of [-1, 1]) b.wood.box('darkwood', x - uz * s * 0.65, (deck + bot) / 2, z + ux * s * 0.65, 0.16, deck - bot, 0.16, ry);
      b.wood.box('darkwood', x - uz * 0.65, deck + 0.5, z + ux * 0.65, 0.1, 1.0, 0.1, ry);
    }
    b.wood.beam('wood', V(A.x - uz * 0.65, deck + 0.95, A.z + ux * 0.65), V(B.x - uz * 0.65, deck + 0.95, B.z + ux * 0.65), 0.08);
    b.wood.box('wood', plan.x + uz * 0.75, deck + 0.4, plan.z - ux * 0.75, L, 0.8, 0.05, ry, { visible: false });
    b.wood.ramp('plank', A.x - ux * 2.5, Math.min(deck, P.ya + 0.8), A.z - uz * 2.5, A.x, deck, A.z, 1.4);
    b.wood.ramp('plank', B.x, deck, B.z, B.x + ux * 2.5, Math.min(deck, P.yb + 0.8), B.z + uz * 2.5, 1.4);
  }
  return b.finish();
}

// =================================================================== quarry
export function buildQuarry(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const P = plan.params as any;
  const rng = new Rng(plan.seed);
  const g = groundOf(ctx);
  const c = Math.cos(plan.rot), s = Math.sin(plan.rot);
  const at = (lx: number, lz: number): [number, number] => [plan.x + lx * c - lz * s, plan.z + lx * s + lz * c];
  const ry = -plan.rot;
  const down = Math.atan2(-c, -s);
  // ladders only where the cut actually left a face worth climbing (the hill decides how deep each bench is)
  for (let k = 1; k <= P.benches; k++) {
    const lz = (k % 2 ? 1 : -1) * P.width * 0.45;
    const [x, z] = at(k * P.bw - 1.3, lz);
    const [tx, tz] = at(k * P.bw + 1.2, lz), [bx, bz] = at(k * P.bw - 2.6, lz);
    const yTop = g(tx, tz), yBot = g(bx, bz);
    if (yTop - yBot < 1.6) continue;
    b.ladder('wood', x, z, yBot - 0.1, yTop + 1.0, down, [tx, yTop + 0.15, tz], [bx, yBot + 0.1, bz]);
    // a square-cut face behind it, sunk into the slope
    const [fx, fz] = at(k * P.bw - 0.4, lz);
    b.stone.box('blueVein', fx, (yTop + yBot) / 2 - 0.3, fz, 1.2, yTop - yBot + 0.6, 3.4, ry, { collide: false });
  }
  // squared blocks waiting on the floor, some half-split with wedges still in them
  for (let i = 0; i < P.blocks; i++) {
    const [x, z] = at(rng.range(-3, P.bw - 0.5), rng.range(-P.width * 0.7, P.width * 0.7));
    const w = rng.range(0.8, 1.6), h = rng.range(0.6, 1.1), d = rng.range(0.8, 1.4);
    b.stone.box('blueVein', x, g(x, z) + h / 2 - 0.05, z, w, h, d, ry + rng.range(-0.3, 0.3));
    if (rng.chance(0.3)) for (let k = 0; k < 3; k++) b.wood.box('iron', x - w * 0.3 + k * w * 0.3, g(x, z) + h + 0.05, z, 0.05, 0.12, 0.04, ry, { collide: false });
  }
  // the winch: an A-frame at the lip of the first bench with a block hanging
  if (P.winch) {
    const [x, z] = at(P.bw - 1.0, 0);
    const y = plan.y;
    for (const sd of [-1, 1]) { const [px, pz] = at(P.bw - 1.0 - 1.2, sd * 1.4); b.wood.beam('darkwood', V(px, y, pz), V(x, y + 4.2, z), 0.16); }
    const [qx, qz] = at(P.bw + 1.2, 0);
    b.wood.beam('darkwood', V(qx, plan.y + P.bh, qz), V(x, y + 4.2, z), 0.16);
    b.wood.rod('rope', V(x, y + 4.1, z), V(x, y + 1.7, z), 0.02, 3, { collide: false });
    b.stone.box('blueVein', x, y + 1.3, z, 0.9, 0.7, 0.7, ry + 0.3, { collide: false });
  }
  return b.finish();
}

// =================================================================== wind pipes
export function buildWindOrgan(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const P = plan.params as any;
  const pipes = P.pipes as { x: number; z: number; y: number; r: number; h: number; note: number }[];
  // hollow reed-stone pipes: rings of staves, open at the top
  pipes.forEach((p, i) => {
    const n = Math.max(8, Math.round(p.r * 9));
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2;
      if (i === 0 && Math.abs(((a - P.seam + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.28) continue; // the seam you can step into
      const hh = p.h * (0.94 + Math.sin(k * 1.7 + i) * 0.06);
      b.stone.box(i % 2 ? 'chalk' : 'bone', p.x + Math.cos(a) * p.r, p.y + hh / 2, p.z + Math.sin(a) * p.r, p.r * 2 * Math.PI / n + 0.05, hh, 0.22, -a + Math.PI / 2);
    }
    b.stone.cyl('caveRock', p.x, p.y + 0.3, p.z, p.r - 0.05, p.r - 0.05, 0.1, 10, 0, { collide: false });
  });
  const c0 = pipes[0];
  b.zone('enclosed', [c0.x - c0.r * 0.7, c0.y, c0.z - c0.r * 0.7], [c0.x + c0.r * 0.7, c0.y + c0.h, c0.z + c0.r * 0.7], 0.6, plan.id);
  b.zone('resonant', [c0.x - c0.r * 0.7, c0.y, c0.z - c0.r * 0.7], [c0.x + c0.r * 0.7, c0.y + c0.h, c0.z + c0.r * 0.7], 1, plan.id);
  const timers = pipes.map((_, i) => i * 1.7);
  let hum: ReturnType<typeof ctx.audio.loop> | null = null;
  return b.finish((dt, time, eye) => {
    const wind = (window as any).__windK ?? 1;
    const dCentre = Math.hypot(eye.x - c0.x, eye.z - c0.z);
    if (dCentre > 700) return;
    // each pipe sounds when a gust crosses it; the tallest drones under them all
    pipes.forEach((p, i) => {
      timers[i] -= dt * (0.4 + wind * 0.8);
      if (timers[i] <= 0 && wind > 0.55) {
        timers[i] = 3 + (i * 1.37 % 4);
        ctx.audio.reedNote(V(p.x, p.y + p.h * 0.8, p.z), P.base * Math.pow(2, p.note / 12) * (p.h < 9 ? 2 : 1), clamp(wind - 0.4, 0.2, 1));
      }
    });
    if (!hum && dCentre < 60) hum = ctx.audio.loop('hum', V(c0.x, c0.y + 2, c0.z), 0.5);
    if (hum) { hum.setGain(dCentre < c0.r ? 2.5 * wind : 0.4 * wind); if (dCentre > 70) { hum.stop(); hum = null; } }
  }, () => { hum?.stop(); });
}

// =================================================================== kitchen over a millrace
export function buildMillHouse(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const P = plan.params as any;
  const rng = new Rng(plan.seed);
  const f = new Frame(plan.x, plan.z, -plan.rot);
  const FL = plan.y + 1.2;
  const hw = P.hw, hd = P.hd;
  // local frame here: x runs downstream along the race, the door faces +z
  const house = cottage(b, { id: plan.id, f, y: FL, hw, hd, wall: P.plaster ?? 'limeWhite', roof: P.roof ?? 'slate', lived: true, rng, floor: 'none', windows: 3 });
  // stone piers carry the timber floor over the race
  for (const lx of [-hw, -hw / 3, hw / 3, hw]) for (const lz of [-hd, hd]) { const [x, z] = f.p(lx, lz); b.stone.box(P.stone ?? 'greyGranite', x, plan.y - 0.9 + 1.0, z, 0.6, 2.2, 0.6, f.ry); }
  // floor of planks with a hatch over the undercroft
  const hatch = { x0: 0.6, x1: 1.6, z0: 1.2, z1: 2.2 };
  for (let lx = -hw; lx < hw - 0.01; lx += 0.5) for (let lz = -hd; lz < hd - 0.01; lz += 1.0) {
    const cx = lx + 0.25, cz = lz + 0.5;
    if (cx > hatch.x0 && cx < hatch.x1 && cz > hatch.z0 && cz < hatch.z1) continue;
    const [x, z] = f.p(cx, cz);
    b.wood.box('plank', x, FL - 0.06, z, 0.5, 0.12, 1.0, f.ry);
  }
  // hatch lid, leaning open against the wall
  const [hx, hz] = f.p(hatch.x0 + 0.5, hatch.z0 - 0.1);
  b.wood.box('plank', hx, FL + 0.5, hz, 1.0, 1.0, 0.06, f.ry, { collide: false }, -0.15);
  const raceY = (t: number) => P.raceY0 + (P.raceY1 - P.raceY0) * t;
  const under = raceY(0.5) + 0.25;
  const [lx0, lz0] = f.p((hatch.x0 + hatch.x1) / 2, hatch.z1 - 0.15);
  b.ladder('wood', lx0, lz0, under, FL + 1.0, f.ry + Math.PI, [f.x(1.1, 0.5), FL + 0.05, f.z(1.1, 0.5)], [f.x(1.1, 2.9), under + 0.1, f.z(1.1, 2.9)]);
  // steps up to the door
  const [s0x, s0z] = f.p(0, hd + 2.2), [s1x, s1z] = f.p(0, hd + 0.2);
  b.stone.stairs(P.stone ?? 'greyGranite', s0x, plan.y, s0z, s1x, FL, s1z, 1.2, 5);
  // a small undershot wheel turning in the race downstream of the house
  const wheel = new THREE.Group();
  const [wx, wz] = f.p(hw + 1.6, 0);
  wheel.position.set(wx - b.origin.x, raceY((hw + 1.6 + P.len / 2) / P.len) + 0.6, wz - b.origin.z);
  wheel.rotation.y = f.ry;
  const wm = mat('darkwood');
  for (let k = 0; k < 10; k++) { const pdl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 1.0), mat('plank')); const a = k / 10 * Math.PI * 2; pdl.position.set(Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0); pdl.rotation.z = a; wheel.add(pdl); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.4, 6).rotateX(Math.PI / 2), wm); wheel.add(hub);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 4, 16), wm); wheel.add(rim);
  b.group.add(wheel);
  let loop: ReturnType<typeof ctx.audio.loop> | null = null;
  return b.finish((dt, time, eye) => {
    house.update(dt);
    wheel.rotation.z = -time * 1.6;
    const d = Math.hypot(eye.x - wx, eye.z - wz);
    if (!loop && d < 50) { loop = ctx.audio.loop('wheel', V(wx, plan.y, wz), 0.7); }
    if (loop && d > 60) { loop.stop(); loop = null; }
  }, () => loop?.stop());
}
