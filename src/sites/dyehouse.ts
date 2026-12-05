// The indigo terraces: cloth lines down the hill, dye vats, a flume and an
// overshot waterwheel, a workshop on arches over its tailrace, a lower walkway
// cut by a spill you can only cross while the treadle holds the sluice shut, a
// lived-in recess under the floor, and a yard gate barred from the inside.
import * as THREE from 'three';
import { SiteBuilder, SiteCtx, SiteInstance, movingPart, waterSheet } from './core';
import type { SitePlan } from '../world/types';
import { Kit, trs } from '../render/kit';
import { mat, waterMaterial } from '../render/materials';
import { DYE, riftOpen } from '../world/reachSites';
import { L, WHEEL, CAVE_EXIT } from '../world/reach';
import { SIM } from '../world/simstate';
import { Rng } from '../core/rng';
import { clamp } from '../core/math';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function buildDyehouse(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const D = DYE;
  const st = ctx.state(plan.id);
  const rng = new Rng(plan.seed);
  const S = b.stone, W = b.wood;
  const ground = (x: number, z: number) => { const h = ctx.w.height(x, z); return Number.isNaN(h) ? ctx.w.baseHeight(x, z) : h; };
  const plat = D.yard.y;
  const FL = D.shop.floor;

  // ================================================= terraces: retaining walls and steps
  for (let k = 0; k < D.terraceY.length - 1; k++) {
    const xr = D.terraceX[k + 1], y0 = D.terraceY[k] - 0.6, y1 = D.terraceY[k + 1] + 0.35;
    const zs: [number, number][] = [[D.terraceZ[0], D.rampZ[0]], [D.rampZ[1], D.terraceZ[1]]];
    for (const [z0, z1] of zs) S.box('ochreStone', xr - 0.35, (y0 + y1) / 2, (z0 + z1) / 2, 0.7, y1 - y0, z1 - z0);
    // steps up the ramp
    W.stairs('ochreStone', xr - 4.6, D.terraceY[k], (D.rampZ[0] + D.rampZ[1]) / 2, xr, D.terraceY[k + 1], (D.rampZ[0] + D.rampZ[1]) / 2, D.rampZ[1] - D.rampZ[0], 10);
  }
  // first riser above the yard, with a stair down into the yard
  S.box('ochreStone', 62.5 + 0.3, (plat - 0.6 + D.terraceY[0] + 0.35) / 2, (-198 + -135.4) / 2, 0.7, D.terraceY[0] + 0.95 - plat, -135.4 + 198);
  W.stairs('ochreStone', 58.9, plat, -142.2, 63.0, D.terraceY[0], -142.2, 1.7, 12);
  for (const z of [-143.15, -141.25]) W.beam('darkwood', V(58.9, plat + 1.0, z), V(63, D.terraceY[0] + 1.0, z), 0.08, { collide: false });

  // ================================================= cloth lines on the upper terraces
  type Cloth = { mesh: THREE.Mesh; base: Float32Array; x: number; y: number; z: number; ph: number; w: number; h: number };
  const cloths: Cloth[] = [];
  const clothMats = ['indigo', 'indigoDeep', 'indigoPale', 'indigo', 'undyed', 'indigoDeep', 'indigoPale', 'indigo', 'indigoDeep', 'weld'];
  for (let k = 1; k < 5; k++) {
    const x0 = D.terraceX[k] + 1.5, x1 = D.terraceX[k + 1] - 1.8, ty = D.terraceY[k];
    for (const lx of [x0 + 1.2, (x0 + x1) / 2 + 0.6]) {
      if (lx > x1) continue;
      const zA = -194, zB = -127;
      for (let z = zA; z <= zB + 0.1; z += 11.2) {
        W.cyl('darkwood', lx, ty + 1.7, z, 0.07, 0.09, 3.5, 5, 0, { collide: true });
        if (z + 11.2 <= zB + 0.1) W.rod('rope', V(lx, ty + 3.3, z), V(lx, ty + 3.15, z + 11.2), 0.015, 3, { collide: false });
      }
      for (let z = zA + 0.8; z < zB - 1; z += rng.range(1.8, 2.8)) {
        if (rng.chance(0.18)) continue;
        const w = rng.range(1.2, 1.9), h = rng.range(1.8, 2.7);
        const g = new THREE.PlaneGeometry(w, h, 3, 5);
        g.translate(0, -h / 2, 0); g.rotateY(Math.PI / 2);
        const m = new THREE.Mesh(g, mat(clothMats[rng.int(0, clothMats.length - 1)]));
        m.position.set(lx, ty + 3.2, z + w / 2); m.castShadow = true;
        b.group.add(m);
        cloths.push({ mesh: m, base: (g.getAttribute('position').array as Float32Array).slice(), x: lx, y: ty + 3.2, z: z + w / 2, ph: rng.range(0, 6), w, h });
        z += w;
      }
    }
  }

  // ================================================= dye vats on the second terrace
  for (const [vx, vz] of plan.params.vats as [number, number][]) {
    const ty = ground(vx + 2, vz);
    const g = new THREE.CylinderGeometry(1.45, 1.55, 0.9, 14, 1, true);
    S.add('ochreStone', g, trs(vx, ty + 0.4, vz));
    S.add('ochreStone', new THREE.RingGeometry(1.2, 1.5, 14).rotateX(-Math.PI / 2), trs(vx, ty + 0.85, vz));
    const gi = new THREE.CylinderGeometry(1.2, 1.2, 0.9, 14, 1, true); gi.scale(-1, 1, 1);
    S.add('vatIndigo', gi, trs(vx, ty + 0.4, vz), { collide: false });
    // paddle leaning in, a plank across
    W.beam('wood', V(vx + 0.7, ty + 0.3, vz - 0.2), V(vx + 1.6, ty + 2.2, vz - 0.5), 0.07, { collide: false });
    W.box('plank', vx, ty + 0.92, vz, 0.35, 0.06, 3.1, 0.3, { collide: false });
  }
  // a cistern on terrace 1 feeding the flume
  const cis = { x: 74, z: -146.5, y: D.terraceY[1] };
  S.box('ochreStone', cis.x, cis.y + 0.6, cis.z, 2.4, 1.2, 2.4);

  // ================================================= flume and waterwheel
  const flY0 = cis.y + 1.05, flY1 = WHEEL.axisY + WHEEL.r + 0.55;
  const flumePts = [V(cis.x - 1.2, flY0, cis.z), V(WHEEL.x, flY0 - 0.4, cis.z), V(WHEEL.x, flY1, WHEEL.z - 0.4)];
  for (let i = 0; i < flumePts.length - 1; i++) {
    const a = flumePts[i], c = flumePts[i + 1];
    const d = c.clone().sub(a), Ln = d.length(), dir = d.clone().normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.32);
    W.beam('plank', a, c, 0.1, { collide: false });
    for (const s of [1, -1]) W.beam('plank', a.clone().addScaledVector(side, s).setY(a.y + 0.18), c.clone().addScaledVector(side, s).setY(c.y + 0.18), 0.06, { collide: false });
    // trestles
    for (let t = 0.12; t < 0.95; t += 2.6 / Ln) {
      const p = a.clone().lerp(c, t);
      const gy = ground(p.x, p.z);
      if (p.y - gy > 0.4) for (const s of [1, -1]) W.beam('beam', p.clone().addScaledVector(side, s * 1.2).setY(gy - 0.2), p.clone().addScaledVector(side, s * 0.9), 0.12);
    }
  }
  // flowing water in the flume (a thin strip) and the fall onto the wheel
  const flowStrips: THREE.Mesh[] = [];
  {
    const m = new THREE.MeshBasicMaterial({ color: 0x9fb8c8, transparent: true, opacity: 0.85 });
    for (let i = 0; i < flumePts.length - 1; i++) {
      const a = flumePts[i], c = flumePts[i + 1];
      const g = new THREE.PlaneGeometry(0.5, a.distanceTo(c));
      const mesh = new THREE.Mesh(g, m);
      mesh.position.copy(a).lerp(c, 0.5).add(V(0, 0.12, 0));
      mesh.lookAt(c.clone().add(V(0, 0.12, 0))); mesh.rotateX(Math.PI / 2);
      b.group.add(mesh); flowStrips.push(mesh);
    }
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.2), m);
    fall.position.set(WHEEL.x, flY1 - 0.6, WHEEL.z - 0.2); fall.rotation.y = Math.PI / 2;
    b.group.add(fall);
  }
  const wheelK = new Kit();
  {
    const R = WHEEL.r, half = 0.62;
    for (const s of [-half, half]) {
      const rim = new THREE.TorusGeometry(R, 0.09, 4, 28); rim.rotateY(Math.PI / 2);
      wheelK.add('darkwood', rim, trs(s, 0, 0), { collide: false });
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; wheelK.beam('beam', V(s, 0, 0), V(s, Math.sin(a) * R, Math.cos(a) * R), 0.09, { collide: false }); }
    }
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2;
      wheelK.box('plank', 0, Math.sin(a) * (R - 0.25), Math.cos(a) * (R - 0.25), half * 2, 0.5, 0.05, 0, { collide: false }, Math.PI / 2 - a);
    }
    wheelK.cyl('iron', 0, 0, 0, 0.16, 0.16, 2.6, 8, 0, { collide: false }, 0, Math.PI / 2);
  }
  const wheel = movingPart(ctx, plan.id + ':wheel', wheelK, 'wood', b.group);
  wheel.holder.position.set(WHEEL.x, WHEEL.axisY, WHEEL.z);
  // axle bearings on stone piers either side of the pit
  for (const x of [D.pit.x0 - 0.1, D.pit.x1 + 0.1]) S.box('ochreStone', x, (D.trench.bottom + WHEEL.axisY) / 2, WHEEL.z, 0.7, WHEEL.axisY - D.trench.bottom + 0.2, 1.0);
  // pit and trench walls (stone lined)
  S.box('ochreStone', D.pit.x0 - 0.2, (D.trench.bottom + plat) / 2, (D.pit.z0 + D.pit.z1) / 2, 0.4, plat - D.trench.bottom, D.pit.z1 - D.pit.z0);
  S.box('ochreStone', (D.pit.x0 + D.pit.x1) / 2, (D.trench.bottom + plat) / 2, D.pit.z0 - 0.2, D.pit.x1 - D.pit.x0 + 0.8, plat - D.trench.bottom, 0.4);
  S.box('ochreStone', D.pit.x1 + 0.2, (D.trench.bottom + D.terraceY[0]) / 2, (D.pit.z0 + D.pit.z1) / 2, 0.4, D.terraceY[0] - D.trench.bottom, D.pit.z1 - D.pit.z0);
  // a rail around the pit on the yard side
  for (const [a, c] of [[V(D.pit.x0 - 0.2, plat, D.pit.z0 - 0.2), V(D.pit.x1, plat, D.pit.z0 - 0.2)], [V(D.pit.x0 - 0.2, plat, D.pit.z0 - 0.2), V(D.pit.x0 - 0.2, plat, D.pit.z1)]] as [THREE.Vector3, THREE.Vector3][]) {
    W.beam('darkwood', a.clone().setY(plat + 1.0), c.clone().setY(plat + 1.0), 0.08, { collide: false });
    const n = Math.ceil(a.distanceTo(c) / 1.4);
    for (let i = 0; i <= n; i++) { const p = a.clone().lerp(c, i / n); W.box('darkwood', p.x, plat + 0.5, p.z, 0.09, 1.0, 0.09); }
    W.box('darkwood', (a.x + c.x) / 2, plat + 0.55, (a.z + c.z) / 2, Math.abs(c.x - a.x) + 0.1, 1.1, Math.abs(c.z - a.z) + 0.1, 0, { visible: false });
  }
  // east wall of the tailrace under the workshop
  S.box('ochreStone', D.trench.x1 + 0.25, (D.trench.bottom + FL) / 2, (D.pit.z1 + D.riftSlot.z0) / 2, 0.5, FL - D.trench.bottom, D.riftSlot.z0 - D.pit.z1);

  // ================================================= the yard: walls and the gate
  const gate = D.gate;
  S.wall('ochreStone', D.yard.x0, D.yard.z0, D.yard.x0, D.yard.z1, plat - 0.4, 2.6, 0.55, [{ at: gate.z - D.yard.z0, w: gate.w, y0: 0, y1: 2.5 }]);
  S.wall('ochreStone', D.yard.x0, D.yard.z0, 62.6, D.yard.z0, plat - 0.4, 2.6, 0.55);
  // stacked firewood, a cart wheel, baskets of leaves for the vats
  for (let k = 0; k < 6; k++) W.cyl('bark', 51.2, plat + 0.15 + (k % 3) * 0.3, -144.5 + Math.floor(k / 3) * 0.32 + (k % 2) * 0.1, 0.15, 0.15, 1.6, 6, 0, { collide: true }, 0, Math.PI / 2);
  for (const [x, z] of [[53, -144.6], [54.1, -144.9], [52.2, -130.2]]) { W.cyl('wattle', x, plat + 0.3, z, 0.45, 0.35, 0.6, 8); b.kit('hay').add('moss', new THREE.SphereGeometry(0.42, 6, 4, 0, Math.PI * 2, 0, Math.PI / 2), trs(x, plat + 0.58, z), { collide: false }); }
  const gateK = new Kit();
  gateK.box('darkwood', gate.w / 2, 1.1, 0, gate.w, 2.2, 0.1);
  for (const y of [0.5, 1.7]) gateK.box('beam', gate.w / 2, y, 0.08, gate.w, 0.14, 0.06, 0, { collide: false });
  const gateP = movingPart(ctx, plan.id + ':gate', gateK, 'wood', b.group);
  gateP.holder.position.set(gate.x, plat - 0.05, gate.z - gate.w / 2);
  gateP.holder.rotation.y = -Math.PI / 2;
  let gateA = st.gateOpen ? 1.4 : 0;
  b.item({
    id: plan.id + ':gate', pos: V(gate.x, plat + 1.1, gate.z), radius: 0.9, range: 2.0,
    verb: () => (st.gateOpen ? null : ctx.player.pos.x > gate.x ? 'Lift the bar' : 'Push the gate'),
    use: () => {
      if (ctx.player.pos.x <= gate.x) { ctx.audio.thud(V(gate.x, plat + 1, gate.z), 0.7); ctx.hint('The gate is barred from the yard side.'); return; }
      st.gateOpen = true; ctx.changed(); ctx.audio.latch(V(gate.x, plat + 1, gate.z)); ctx.audio.creak(V(gate.x, plat + 1, gate.z));
    },
  });

  // ================================================= the workshop
  const sh = D.shop;
  {
    // floor deck (opening over the dry stair)
    const ds = D.dryStair;
    const deck = (x0: number, x1: number, z0: number, z1: number) => W.box('plank', (x0 + x1) / 2, FL - 0.1, (z0 + z1) / 2, x1 - x0, 0.2, z1 - z0);
    deck(sh.x0, ds.x0, sh.z0, sh.z1); deck(ds.x1, sh.x1, sh.z0, sh.z1); deck(ds.x0, ds.x1, sh.z0, ds.z0); deck(ds.x0, ds.x1, ds.z1, sh.z1);
    // joists visible from below
    for (let z = sh.z0 + 1; z < sh.z1; z += 1.5) W.box('beam', (sh.x0 + sh.x1) / 2, FL - 0.32, z, sh.x1 - sh.x0, 0.22, 0.18, 0, { collide: false });
    // piers and arches carrying the floor over the trench and walkway
    const piers = [sh.x0 + 0.3, D.walk.x0 - 0.15, D.trench.x1 + 0.25, sh.x1 - 0.3];
    for (const x of piers) for (let z = sh.z0 + 0.3; z <= sh.z1 - 0.2; z += 3.6) {
      if (x === D.walk.x0 - 0.15 && z > D.recess.z0 - 0.3) continue; // the recess is open to the walkway
      const gy = Math.min(ground(x, z), x > D.walk.x0 ? D.walk.y : plat);
      S.box('ochreStone', x, (gy - 0.3 + FL - 0.2) / 2, z, 0.55, FL - 0.2 - gy + 0.3, 0.6);
    }
    // a solid wall between the walkway and the crawl space under the west half
    S.box('ochreStone', D.walk.x0 - 0.15, (plat - 0.5 + FL - 0.2) / 2, (sh.z0 + D.recess.z0) / 2, 0.3, FL + 0.3 - plat, D.recess.z0 - sh.z0);
    S.box('ochreStone', (sh.x0 + D.walk.x0) / 2, (plat - 0.5 + FL - 0.2) / 2, sh.z0 + 0.1, D.walk.x0 - sh.x0, FL + 0.3 - plat, 0.3);
    S.box('ochreStone', (sh.x0 + D.walk.x0) / 2, (plat - 0.5 + FL - 0.2) / 2, D.recess.z0 - 0.1, D.walk.x0 - sh.x0 - 1.1, FL + 0.3 - plat, 0.3);
    // north foundation: closes the space under the floor (rift side)
    S.box('ochreStone', (sh.x0 + sh.x1) / 2, (D.trench.bottom - 1 + FL - 0.2) / 2, sh.z1 - 0.2, sh.x1 - sh.x0, FL - D.trench.bottom + 0.8, 0.4);
    // west foundation
    S.box('ochreStone', sh.x0 + 0.15, (plat - 1 + FL) / 2, (sh.z0 + sh.z1) / 2, 0.4, FL - plat + 1, sh.z1 - sh.z0);
    // walls: stone footing course, plaster above; south door to the yard, windows
    const H = 3.3;
    const southDoor = { at: 3.0, w: 1.1, y0: 0, y1: 2.15 };
    const walls: [number, number, number, number, { at: number; w: number; y0: number; y1: number }[]][] = [
      [sh.x0, sh.z0, sh.x1, sh.z0, [southDoor, { at: 8.5, w: 1.0, y0: 1.0, y1: 2.1 }]],
      [sh.x0, sh.z1, sh.x1, sh.z1, [{ at: 3, w: 1.0, y0: 1.0, y1: 2.1 }, { at: 8.5, w: 1.0, y0: 1.0, y1: 2.1 }]],
      [sh.x0, sh.z0, sh.x0, sh.z1, [{ at: 4.5, w: 1.0, y0: 1.0, y1: 2.1 }, { at: 10.5, w: 1.0, y0: 1.0, y1: 2.1 }]],
      [sh.x1, sh.z0, sh.x1, sh.z1, [{ at: 7.5, w: 1.0, y0: 1.0, y1: 2.1 }]],
    ];
    for (const [x0, z0, x1, z1, ops] of walls) {
      S.wall('ochreStone', x0, z0, x1, z1, FL, 0.6, 0.5, ops.filter(o => o.y0 < 0.6).map(o => ({ ...o, y1: 0.6 })));
      S.wall('ochrePlaster', x0, z0, x1, z1, FL + 0.6, H - 0.6, 0.46, ops.map(o => ({ ...o, y0: o.y0 - 0.6, y1: o.y1 - 0.6 })));
      for (const o of ops) if (o.y0 > 0.5) { // sills and shutters
        const L2 = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L2, uz = (z1 - z0) / L2;
        W.box('beam', x0 + ux * o.at, FL + o.y0 - 0.05, z0 + uz * o.at, Math.abs(ux) * (o.w + 0.3) + Math.abs(uz) * 0.6, 0.1, Math.abs(uz) * (o.w + 0.3) + Math.abs(ux) * 0.6, 0, { collide: false });
      }
    }
    const cx = (sh.x0 + sh.x1) / 2, cz = (sh.z0 + sh.z1) / 2;
    W.gable('slate', cx, cz, 0, (sh.x1 - sh.x0) / 2 + 0.25, (sh.z1 - sh.z0) / 2 + 0.25, FL + H, 2.6, 0.5);
    W.gableEnds('ochrePlaster', cx, cz, 0, (sh.x1 - sh.x0) / 2 + 0.23, (sh.z1 - sh.z0) / 2 + 0.23, FL + H, 2.6);
    for (let x = sh.x0 + 1; x < sh.x1; x += 2.2) W.box('beam', x, FL + H - 0.1, cz, 0.2, 0.2, sh.z1 - sh.z0, 0, { collide: false });
    // inside: benches, a copper on a hearth, skeins drying from the beams, shelves of jars
    W.box('darkwood', sh.x0 + 1.0, FL + 0.45, cz - 2, 1.0, 0.9, 5.0);
    W.box('darkwood', sh.x1 - 1.0, FL + 0.45, cz + 1, 1.0, 0.9, 4.0);
    S.box('ochreStone', sh.x1 - 1.5, FL + 0.4, sh.z0 + 1.6, 2.0, 0.8, 2.0);
    W.cyl('bronze', sh.x1 - 1.5, FL + 1.05, sh.z0 + 1.6, 0.75, 0.6, 0.6, 12);
    b.kit('stone').add('vatIndigo', new THREE.CircleGeometry(0.68, 12).rotateX(-Math.PI / 2), trs(sh.x1 - 1.5, FL + 1.3, sh.z0 + 1.6), { collide: false });
    for (let k = 0; k < 14; k++) {
      const x = sh.x0 + 2 + rng.range(0, 8), z = cz + rng.range(-5, 5);
      b.kit('cloth').cyl(rng.chance(0.7) ? 'indigo' : 'undyed', x, FL + H - 0.7, z, 0.08, 0.1, 1.1, 5, 0, { collide: false });
    }
    for (let k = 0; k < 3; k++) W.box('darkwood', sh.x0 + 0.3, FL + 0.9 + k * 0.55, cz + 3.5, 0.4, 0.06, 2.4, 0, { collide: false });
    for (let k = 0; k < 10; k++) S.cyl(k % 3 ? 'terracotta' : 'ceramic', sh.x0 + 0.32, FL + 1.0 + Math.floor(k / 4) * 0.55, cz + 2.5 + (k % 4) * 0.55, 0.1, 0.13, 0.28, 6, 0, { collide: false });
    // folded cloth on the bench
    for (let k = 0; k < 4; k++) b.kit('cloth').box(k % 2 ? 'indigo' : 'undyed', sh.x0 + 1.0, FL + 0.95 + k * 0.08, cz - 3 + k * 0.05, 0.7, 0.08, 0.9, rng.range(-0.1, 0.1), { collide: false });
    b.zone('enclosed', [sh.x0, FL - 0.2, sh.z0], [sh.x1, FL + 5, sh.z1], 0.7, 'workshop');
  }
  // south door of the workshop (opens both ways; it is the way back to the yard)
  const doorK = new Kit(); doorK.box('darkwood', 0.55, 1.07, 0, 1.1, 2.15, 0.08);
  const door = movingPart(ctx, plan.id + ':door', doorK, 'wood', b.group);
  door.holder.position.set(sh.x0 + 3.0 - 0.55, FL, sh.z0);
  let doorA = st.doorOpen ? 1.6 : 0;
  b.item({ id: plan.id + ':door', pos: V(sh.x0 + 3.0, FL + 1.1, sh.z0), radius: 0.7, range: 1.9, verb: () => (st.doorOpen ? 'Close the door' : 'Open the door'), use: () => { st.doorOpen = !st.doorOpen; ctx.changed(); ctx.audio.creak(V(sh.x0 + 3, FL + 1, sh.z0)); } });
  // steps from the yard up to the south door
  W.stairs('ochreStone', sh.x0 + 3.0, plat, sh.z0 - 2.8, sh.x0 + 3.0, FL, sh.z0 - 0.25, 1.4, 5);

  // ================================================= down to the walkway, the spill and the treadle
  const sd = D.stairDown;
  W.stairs('ochreStone', (sd.x0 + sd.x1) / 2, plat, sd.z0, (sd.x0 + sd.x1) / 2, D.walk.y, sd.z1, sd.x1 - sd.x0, 8);
  // kerb between walkway and tailrace
  S.box('ochreStone', D.trench.x0 - 0.06, D.walk.y + 0.06, (D.pit.z1 + D.recess.z1) / 2, 0.14, 0.16, D.recess.z1 - D.pit.z1, 0, { collide: false });
  // the sluice: a board that drops into the spill mouth while the treadle is down
  const sluiceK = new Kit(); sluiceK.box('plank', 0, 0, 0, 0.08, 0.9, D.spill.z1 - D.spill.z0 + 0.2);
  const sluice = movingPart(ctx, plan.id + ':sluice', sluiceK, 'wood', b.group);
  sluice.holder.position.set(D.trench.x0 + 0.05, D.walk.y + 1.2, (D.spill.z0 + D.spill.z1) / 2);
  // guide posts and the treadle with its counterweight
  for (const z of [D.spill.z0 - 0.15, D.spill.z1 + 0.15]) W.box('beam', D.trench.x0 + 0.05, D.walk.y + 1.0, z, 0.14, 2.2, 0.14, 0, { collide: false });
  W.beam('beam', V(D.trench.x0 + 0.05, D.walk.y + 2.1, D.spill.z0 - 0.15), V(D.trench.x0 + 0.05, D.walk.y + 2.1, D.spill.z1 + 0.15), 0.12, { collide: false });
  const trK = new Kit(); trK.box('plank', 0, 0.04, 0, 0.55, 0.08, 1.1);
  const treadle = movingPart(ctx, plan.id + ':treadle', trK, 'wood', b.group);
  treadle.holder.position.set(D.treadle.x, D.walk.y + 0.12, D.treadle.z);
  W.rod('rope', V(D.treadle.x, D.walk.y + 0.3, D.treadle.z + 0.5), V(D.trench.x0 + 0.05, D.walk.y + 2.1, D.spill.z0 - 0.1), 0.015, 3, { collide: false });
  b.item({
    id: plan.id + ':treadle', pos: V(D.treadle.x, D.walk.y + 0.2, D.treadle.z), radius: 0.6, range: 1.8,
    verb: () => (SIM.sluiceClosedUntil > ctx.time() ? null : 'Step down on the treadle'),
    use: () => {
      SIM.sluiceClosedUntil = ctx.time() + 14; ctx.audio.creak(V(D.treadle.x, D.walk.y, D.treadle.z)); ctx.audio.thud(V(D.trench.x0, D.walk.y + 0.5, D.spill.z0), 0.6);
      if (!st.usedTreadle) { st.usedTreadle = true; ctx.changed(); }
    },
  });
  const spillMesh = waterSheet(0, 0, D.walk.x0 - 1.5, D.trench.x0 + 0.05, D.spill.z0, D.spill.z1, 0.25, () => D.walk.y + 0.22, 0.4, [-3, 0], [0.75, 0.8, 1]);
  if (spillMesh) b.group.add(spillMesh);
  // the spill falls away west into a drain grating
  S.box('iron', D.walk.x0 - 0.8, D.walk.y - 0.24, (D.spill.z0 + D.spill.z1) / 2, 1.2, 0.04, D.spill.z1 - D.spill.z0, 0, { collide: false });

  // ================================================= the recess: someone lives down here
  const R = D.recess, ry = R.y;
  W.box('plank', (R.x0 + D.walk.x0) / 2 - 0.3, ry + 0.02, (R.z0 + R.z1) / 2, 1.2, 0.04, R.z1 - R.z0, 0, { collide: false }); // a mat of boards
  // dry stair up into the workshop
  const ds = D.dryStair;
  W.stairs('wood', (ds.x0 + ds.x1) / 2, ry, ds.z0, (ds.x0 + ds.x1) / 2, FL, ds.z1, ds.x1 - ds.x0, 11);
  // hearth with a kettle, a shelf, a stained glove on the edge of a crate, two stools
  S.box('ochreStone', R.x0 + 0.7, ry + 0.25, R.z1 - 1.4, 1.1, 0.5, 1.1);
  for (let k = 0; k < 5; k++) S.cyl('bark', R.x0 + 0.6 + rng.range(-0.2, 0.2), ry + 0.55, R.z1 - 1.4 + rng.range(-0.2, 0.2), 0.05, 0.05, 0.5, 4, rng.range(0, 3), { collide: false }, Math.PI / 2 - 0.3, 0);
  const kettle = V(R.x0 + 0.7, ry + 0.7, R.z1 - 1.4);
  W.cyl('iron', kettle.x, kettle.y, kettle.z, 0.16, 0.2, 0.28, 8, 0, { collide: false });
  W.cyl('iron', kettle.x + 0.2, kettle.y + 0.08, kettle.z, 0.03, 0.04, 0.22, 4, 0, { collide: false }, 0, -1.0);
  W.box('darkwood', R.x0 + 0.45, ry + 1.5, (R.z0 + R.z1) / 2, 0.4, 0.06, 2.6, 0, { collide: false });
  for (let k = 0; k < 4; k++) W.cyl(k % 2 ? 'ceramic' : 'terracotta', R.x0 + 0.45, ry + 1.65, R.z0 + 2 + k * 0.5, 0.08, 0.1, 0.22, 6, 0, { collide: false });
  W.box('darkwood', R.x0 + 1.6, ry + 0.3, R.z0 + 1.0, 0.8, 0.6, 0.6, 0.2);
  const glove = V(R.x0 + 1.6, ry + 0.63, R.z0 + 1.0);
  b.kit('cloth').box('indigo', glove.x, glove.y, glove.z, 0.24, 0.05, 0.14, 0.5, { collide: false });
  b.kit('cloth').box('indigo', glove.x + 0.12, glove.y, glove.z + 0.05, 0.1, 0.04, 0.04, 0.9, { collide: false });
  const stools = [V(R.x0 + 1.9, ry, R.z1 - 2.0), V(R.x0 + 2.8, ry, R.z1 - 1.3)];
  for (const s of stools) {
    W.cyl('darkwood', s.x, ry + 0.42, s.z, 0.22, 0.22, 0.06, 8);
    for (let k = 0; k < 3; k++) { const a = k * 2.09; W.beam('darkwood', V(s.x + Math.cos(a) * 0.16, ry, s.z + Math.sin(a) * 0.16), V(s.x + Math.cos(a) * 0.08, ry + 0.4, s.z + Math.sin(a) * 0.08), 0.04, { collide: false }); }
    b.item({ id: plan.id + ':stool' + s.x, pos: s.clone().setY(ry + 0.45), radius: 0.4, range: 1.6, verb: () => (ctx.player.mode === 'sit' ? null : 'Sit'), use: () => ctx.sit({ pos: s.clone().setY(ry + 0.0), yaw: Math.atan2(-(D.glass.x - s.x), -(D.glass.z - s.z)) }) });
  }
  b.item({ id: plan.id + ':kettle', pos: kettle, radius: 0.35, range: 1.6, verb: () => 'Touch the kettle', use: () => { ctx.hint('Cold now. It was used this morning.'); ctx.audio.noiseHit(kettle, 'bandpass', 2600, 0.04, 0.08); } });
  b.item({ id: plan.id + ':glove', pos: glove, radius: 0.3, range: 1.6, verb: () => 'Turn the glove over', use: () => { ctx.hint('Blue to the wrist, and worn through at one finger.'); } });
  // a rail along the open edge over the dark, and the old glass set in the floor
  for (let z = D.riftSlot.z0; z <= R.z1 - 0.1; z += 1.2) W.box('darkwood', D.trench.x0 - 0.1, ry + 0.5, z, 0.09, 1.0, 0.09);
  W.box('darkwood', D.trench.x0 - 0.1, ry + 1.0, (D.riftSlot.z0 + R.z1) / 2, 0.08, 0.08, R.z1 - D.riftSlot.z0, 0, { collide: false });
  W.box('darkwood', D.trench.x0 - 0.1, ry + 0.6, (D.riftSlot.z0 + R.z1) / 2, 0.1, 1.2, R.z1 - D.riftSlot.z0, 0, { visible: false });
  const G = D.glass;
  const glassMat = new THREE.MeshBasicMaterial({ color: 0x9fb7b0, transparent: true, opacity: 0.35, depthWrite: false });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(G.s, G.s).rotateX(-Math.PI / 2), glassMat);
  glass.position.set(G.x, ry + 0.02, G.z); glass.renderOrder = 3; b.group.add(glass);
    W.box('plank', G.x, ry - 0.03, G.z, G.s, 0.04, G.s, 0, { visible: false }); // walk on it
  for (const [dx, dz, w, d] of [[0, -G.s / 2, G.s + 0.12, 0.06], [0, G.s / 2, G.s + 0.12, 0.06], [-G.s / 2, 0, 0.06, G.s], [G.s / 2, 0, 0.06, G.s], [0, 0, 0.03, G.s], [0, 0, G.s, 0.03]])
    W.box('iron', G.x + dx, ry + 0.01, G.z + dz, w, 0.03, d, 0, { collide: false });
  b.zone('enclosed', [R.x0, ry - 0.3, D.pit.z1], [D.trench.x1, FL - 0.3, R.z1], 0.85, 'under-workshop');

  // ================================================= the rift outside: parapet and fence
  for (let z = -112.6; z <= -107.0; z += 1.4) for (const s of [-1, 1]) {
    let x = 59.4 + s * 2.6; while (riftOpen(x, z)) x += s * 0.3;
    S.box('ochreStone', x + s * 0.3, plat + 0.35, z, 0.5, 0.7 + rng.range(0, 0.3), 1.3, rng.range(-0.1, 0.1));
  }
  S.box('ochreStone', 59.4, plat + 0.4, -106.6, 5.6, 0.8, 0.5);

  // ================================================= the dyed rivulet from the cliff slit to the river
  {
    const pts: THREE.Vector3[] = [];
    let x = CAVE_EXIT.x - 2.5, z = CAVE_EXIT.z + 0.8;
    for (let i = 0; i < 40; i++) {
      const gy = ground(x, z); pts.push(V(x, gy + 0.03, z));
      const wa = ctx.w.staticWater(x, z);
      if (wa && wa.kind === 'river' && wa.level > gy) break;
      x -= 0.45; z += Math.sin(i * 0.7) * 0.18 + 0.08;
    }
    const pos: number[] = [], dep: number[] = [], fl: number[] = [], ti: number[] = [], uv: number[] = [], idx: number[] = [];
    pts.forEach((p, i) => {
      const w2 = 0.25 + Math.sin(i * 1.3) * 0.06 + i * 0.006;
      pos.push(p.x, p.y, p.z - w2, p.x, p.y, p.z + w2);
      for (let k = 0; k < 2; k++) { dep.push(0.08); fl.push(-1.2, 0); ti.push(0.45, 0.55, 1.15); uv.push(p.x, p.z + k); }
      if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1)); g.setAttribute('aFlow', new THREE.Float32BufferAttribute(fl, 2));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(ti, 3)); g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeBoundingSphere();
    const riv = new THREE.Mesh(g, waterMaterial()); riv.renderOrder = 2; b.group.add(riv);
  }

  // ================================================= sounds and motion
  const wheelLoop = ctx.audio.loop('wheel', V(WHEEL.x, WHEEL.axisY, WHEEL.z), 1);
  const spillLoop = ctx.audio.loop('rush', V(D.walk.x0, D.walk.y, (D.spill.z0 + D.spill.z1) / 2), 1);
  const raceLoop = ctx.audio.loop('water', V(D.trench.x0 + 1, D.trench.water, -121), 0.8);
  let wheelA = 0, slapT = 1, gustPrev = 0;
  const v3 = new THREE.Vector3();
  const inst = b.finish((dt, time, eye) => {
    wheelA += dt * 0.55;
    wheel.holder.rotation.x = wheelA; wheel.sync();
    for (const s of flowStrips) { const m = s.material as THREE.MeshBasicMaterial; m.opacity = 0.75 + Math.sin(time * 9) * 0.08; }
    // sluice board and treadle follow the shared sim state
    const closed = SIM.sluiceClosedUntil > time;
    const left = SIM.sluiceClosedUntil - time;
    const k = closed ? (left < 2 ? left / 2 : 1) : 0;
    sluice.holder.position.y = D.walk.y + 1.2 - k * 0.95; sluice.sync();
    treadle.holder.rotation.x = -0.12 * k; treadle.sync();
    if (spillMesh) { spillMesh.visible = !closed || left < 0.3; spillMesh.scale.y = 1; }
    spillLoop.setGain(closed ? 0.05 : 1);
    // gate and door
    gateA += ((st.gateOpen ? 1.4 : 0) - gateA) * Math.min(1, dt * 2);
    gateP.holder.rotation.y = -Math.PI / 2 + gateA; gateP.sync();
    doorA += ((st.doorOpen ? 1.6 : 0) - doorA) * Math.min(1, dt * 3);
    door.holder.rotation.y = doorA; door.sync();
    // cloth: billow with the wind; heavy wet slaps in gusts
    const wind = ctx.audio.enclosure < 0.5 ? (window as any).__windK ?? 1 : 0;
    const near = Math.abs(eye.x - 90) < 120 && Math.abs(eye.z + 160) < 120;
    if (near) for (const c of cloths) {
      const p = c.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const a = p.array as Float32Array;
      for (let i = 0; i < p.count; i++) {
        const by = c.base[i * 3 + 1], bz = c.base[i * 3 + 2];
        const hang = -by / c.h; // 0 at line .. 1 at hem
        a[i * 3] = c.base[i * 3] + (Math.sin(time * 2.1 + c.ph + bz * 1.7) * 0.18 + 0.25 * wind) * hang * (0.6 + 0.4 * Math.sin(time * 0.7 + c.ph));
        a[i * 3 + 1] = by + Math.abs(Math.sin(time * 2.1 + c.ph)) * 0.05 * hang;
      }
      p.needsUpdate = true;
    }
    slapT -= dt;
    const gust = Math.sin(time * 0.21) + Math.sin(time * 0.53 + 1.3) * 0.5;
    if (gust > 0.9 && gustPrev <= 0.9 && cloths.length) slapT = 0;
    gustPrev = gust;
    if (slapT <= 0 && cloths.length) {
      slapT = 2 + Math.random() * 7;
      const c = cloths[Math.floor(Math.random() * cloths.length)];
      if (v3.set(c.x, c.y, c.z).distanceTo(eye) < 140) ctx.audio.clothSlap(v3, 1);
    }
    // standing on the old glass
    if (Math.abs(eye.x - D.glass.x) < D.glass.s / 2 + 0.1 && Math.abs(eye.z - D.glass.z) < D.glass.s / 2 + 0.1 && eye.y < ry + 2 && !st.stoodOnGlass) { st.stoodOnGlass = true; ctx.changed(); }
    void clamp;
  }, () => { wheelLoop.stop(); spillLoop.stop(); raceLoop.stop(); });
  inst.colliders.push(...[wheel.col, gateP.col, door.col, sluice.col, treadle.col].filter(Boolean) as any);
  return inst;
}
