// The buried bell: a tipped bronze bell half-swallowed by the ridge. Walk its rim,
// squeeze in through the rubble at the mouth, swing the timber striker, climb the
// ladder through the crown into the goatherd's loft, and leave by the north door.
import * as THREE from 'three';
import { SiteBuilder, SiteCtx, SiteInstance, movingPart } from './core';
import type { SitePlan } from '../world/types';
import { Kit, trs, quadGeo } from '../render/kit';
import { tileOf, plainMat } from '../render/materials';
import { BELL_AX, BELL_OUTER_PROFILE, bellOuterR, bellInnerR, bellFloorY, BELL_CRACK_END, bellCrackPhi, BELL_HOLE, LOFT, BELL_LIP_R, BELL_LIP_MINOR } from '../world/shapes';
import { clamp, smoothstep } from '../core/math';
import { Rng } from '../core/rng';

/** Lathe around the local x axis. phi = angle from the top. */
function latheX(xs: number[], rOf: (x: number) => number, segs: number, inward: boolean, skip: (x: number, phi: number) => boolean, tile: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [];
  const P = (x: number, phi: number) => { const r = rOf(x); return [x, BELL_AX + r * Math.cos(phi), r * Math.sin(phi), r]; };
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < segs; j++) {
    const x0 = xs[i], x1 = xs[i + 1], p0 = (j / segs) * Math.PI * 2 - Math.PI, p1 = ((j + 1) / segs) * Math.PI * 2 - Math.PI;
    if (skip((x0 + x1) / 2, (p0 + p1) / 2)) continue;
    const a = P(x0, p0), b = P(x1, p0), c = P(x1, p1), d = P(x0, p1);
    if (a[3] <= 0 && b[3] <= 0) continue;
    const quad = inward ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    const ph = [p0, p1, p1, p0, p0, p1], xx = [x0, x1, x1, x0, x0, x1];
    const pick = inward ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const pp = [p0, p0, p1, p1], px = [x0, x1, x1, x0];
    for (let k = 0; k < 6; k++) {
      const v = quad[k]; pos.push(v[0], v[1], v[2]);
      const idx = pick[k];
      uv.push(pp[idx] * Math.max(0.5, v[3]) / tile, px[idx] / tile);
    }
    void ph; void xx;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export function buildBell(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx);
  const F = plan.y; // floor level at the mouth
  const st = ctx.state(plan.id);
  const rng = new Rng(plan.seed);
  const Y = (ly: number) => F + ly;

  // ------------------------------------------------------------ shell
  const xs: number[] = [];
  for (let x = -16.8; x < 0.05; x += 0.3) xs.push(x);
  xs.push(0.05);
  // insert exact hole edges so the cut is clean
  xs.push(BELL_HOLE.x - BELL_HOLE.w / 2, BELL_HOLE.x + BELL_HOLE.w / 2); xs.sort((a, c) => a - c);
  const inHole = (x: number, phi: number) => Math.abs(x - BELL_HOLE.x) < BELL_HOLE.w / 2 && Math.abs(phi) < BELL_HOLE.phiW;
  const outer = latheX(xs, (x) => Math.max(0, bellOuterR(x)), 72, false, inHole, tileOf('bronze'));
  outer.translate(0, F, 0);
  b.kit('bronze').add('bronze', outer, undefined, { collide: true });
  const inner = latheX(xs.filter(x => x >= -16.25), (x) => Math.max(0, bellInnerR(x)), 72, true, inHole, tileOf('bronzeIn'));
  inner.translate(0, F, 0);
  b.kit('bronze').add('bronzeIn', inner, undefined, { collide: true });
  // the thick lip
  const lip = new THREE.TorusGeometry(BELL_LIP_R, BELL_LIP_MINOR, 10, 72);
  lip.rotateY(Math.PI / 2); lip.translate(0.05, Y(BELL_AX), 0);
  b.kit('bronze').add('bronze', lip.toNonIndexed(), undefined, { collide: true });
  // the rim of the ladder hole (cut edge)
  for (const s of [-1, 1]) {
    const x = BELL_HOLE.x + s * BELL_HOLE.w / 2, ri = bellInnerR(x), ro = bellOuterR(x);
    for (let k = 0; k < 4; k++) {
      const p0 = -BELL_HOLE.phiW + (k / 4) * BELL_HOLE.phiW * 2, p1 = -BELL_HOLE.phiW + ((k + 1) / 4) * BELL_HOLE.phiW * 2;
      const A = (r: number, p: number) => new THREE.Vector3(x, Y(BELL_AX + r * Math.cos(p)), r * Math.sin(p));
      b.kit('bronze').add('bronze', quadGeo(A(ri, p0), A(ro, p0), A(ro, p1), A(ri, p1), 1), undefined, { collide: false });
    }
  }

  // ------------------------------------------------------------ the fracture
  {
    const outerC: number[] = [], innerC: number[] = [];
    for (let x = 0.4; x > BELL_CRACK_END; x -= 0.2) {
      const x1 = Math.max(BELL_CRACK_END, x - 0.2);
      const w0 = 0.075 * smoothstep(BELL_CRACK_END, -1, x), w1 = 0.075 * smoothstep(BELL_CRACK_END, -1, x1);
      const add = (arr: number[], rOff: number, scale: number) => {
        const r0 = (x > -0.2 ? BELL_LIP_R + BELL_LIP_MINOR : bellOuterR(x)) + rOff, r1 = (x1 > -0.2 ? BELL_LIP_R + BELL_LIP_MINOR : bellOuterR(x1)) + rOff;
        const ph0 = bellCrackPhi(x), ph1 = bellCrackPhi(x1);
        const V = (xx: number, r: number, p: number) => [xx, F + BELL_AX + r * Math.cos(p), r * Math.sin(p)];
        const a = V(x, r0, ph0 - w0 * scale / r0), bb = V(x, r0, ph0 + w0 * scale / r0), c = V(x1, r1, ph1 + w1 * scale / r1), d = V(x1, r1, ph1 - w1 * scale / r1);
        arr.push(...a, ...bb, ...c, ...a, ...c, ...d);
      };
      add(outerC, 0.02, 1.6);
      add(innerC, -BELL_THICK_IN() - 0.03, 1.0);
    }
    const g1 = new THREE.BufferGeometry(); g1.setAttribute('position', new THREE.Float32BufferAttribute(outerC, 3)); g1.computeVertexNormals();
    const m1 = new THREE.Mesh(g1, plainMat(0x10140f)); m1.material.side = THREE.DoubleSide;
    const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(innerC, 3)); g2.computeVertexNormals();
    const m2 = new THREE.Mesh(g2, new THREE.MeshBasicMaterial({ color: 0xfff1c8, side: THREE.DoubleSide, fog: false }));
    b.group.add(m1, m2);
  }

  // ------------------------------------------------------------ floor inside
  {
    const pos: number[] = [], uv: number[] = [];
    const rowsX: number[] = []; for (let x = -15.8; x <= 0.9; x += 0.4) rowsX.push(x);
    const N = 22;
    const n = new Rng(plan.seed + 5);
    const bump: number[] = []; for (let i = 0; i < (rowsX.length + 1) * (N + 1); i++) bump.push((n.next() - 0.5) * 0.06);
    const row = (i: number) => {
      const x = rowsX[i], fy = bellFloorY(Math.min(0, x));
      const ri = x >= -0.1 ? BELL_LIP_R - BELL_LIP_MINOR : bellInnerR(x);
      const hw = Math.sqrt(Math.max(0.01, ri * ri - (fy - BELL_AX) ** 2)) - 0.05;
      const out: [number, number, number][] = [];
      for (let k = 0; k <= N; k++) {
        const t = k / N, z = -hw + 2 * hw * t;
        const edge = Math.min(t, 1 - t);
        const y = fy + (edge < 0.1 ? (0.1 - edge) * 3.2 : 0) + bump[i * (N + 1) + k];
        out.push([x, Y(y), z]);
      }
      return out;
    };
    let prev = row(0);
    for (let i = 1; i < rowsX.length; i++) {
      const cur = row(i);
      for (let k = 0; k < N; k++) {
        const a = prev[k], bb = cur[k], c = cur[k + 1], d = prev[k + 1];
        pos.push(...a, ...c, ...bb, ...a, ...d, ...c);
        for (const v of [a, c, bb, a, d, c]) uv.push(v[0] / 4, v[2] / 4);
      }
      prev = cur;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    b.earth.add('mud', g, undefined, { collide: true });
    // straw bedding and droppings of goats that shelter here
    for (let k = 0; k < 9; k++) {
      const x = -2 - rng.range(0, 11), z = rng.range(-3, 3);
      const g2 = new THREE.CircleGeometry(rng.range(0.6, 1.3), 7); g2.rotateX(-Math.PI / 2);
      b.kit('hay').add('hay', g2, trs(x, Y(bellFloorY(x) + 0.03), z, rng.range(0, 6)), { collide: false });
    }
  }

  // ------------------------------------------------------------ mouth: rubble with a squeeze
  const NOTCH = { z0: 0.95, z1: 1.95, top: 2.45, x0: -1.5, x1: 0.7 };
  const PLUG_TOP = 3.1;
  {
    // invisible blocking disc across the whole mouth, except the squeeze
    const R = BELL_LIP_R - BELL_LIP_MINOR + 0.05;
    const wallK = new Kit();
    const cells: [number, number, number, number][] = [];
    for (let z = -R; z < R; z += 0.5) for (let y = 0; y < BELL_AX + R; y += 0.5) {
      const zc = z + 0.25, yc = y + 0.25;
      if ((zc) ** 2 + (yc - BELL_AX) ** 2 > (R + 0.4) ** 2) continue;
      if (zc > NOTCH.z0 && zc < NOTCH.z1 && yc < NOTCH.top) continue;
      cells.push([z, y, 0.5, 0.5]);
    }
    for (const [z, y] of cells) wallK.box('rock', -0.3, Y(y + 0.25), z + 0.25, 1.6, 0.5, 0.5, 0, { visible: false });
    const wb = wallK.build('mouthwall');
    if (wb.collider) { const c = ctx.col.make(plan.id + ':mouthwall', wb.collider, new THREE.Matrix4().makeTranslation(b.origin.x, 0, b.origin.z), 'site', 'stone'); ctx.col.add(c); b.colliders.push(c); }
    // visible rubble: boulders heaped up to the plug top, leaving the gap
    const R2 = BELL_LIP_R - BELL_LIP_MINOR;
    for (let k = 0; k < 70; k++) {
      const z = rng.range(-R2 + 0.3, R2 - 0.3);
      const hmax = Math.min(PLUG_TOP + rng.range(-0.5, 0.6), BELL_AX + Math.sqrt(Math.max(0, R2 * R2 - z * z)) - 0.4);
      const y = rng.range(0, hmax), r = rng.range(0.45, 1.05);
      const x = rng.range(-1.1, 0.5) + (y < 1 ? 0.4 : 0);
      // keep the squeeze open (with room for shoulders)
      const nz = clamp(z, NOTCH.z0 - 0.15, NOTCH.z1 + 0.15), ny = clamp(y, 0, NOTCH.top + 0.2);
      if (Math.hypot(z - nz, y - ny) < r * 0.95) continue;
      b.rock(k % 3 ? 'rock' : 'greyGranite', x, Y(y), z, r, 0.8, rng.range(0, 6), false);
    }
    // lintel stone over the squeeze and flanking slabs
    b.rock('rock', -0.2, Y(NOTCH.top + 0.55), (NOTCH.z0 + NOTCH.z1) / 2, 0.85, 0.55, 0.3, false);
    b.stone.box('greyGranite', -0.3, Y(0.85), NOTCH.z0 - 0.32, 1.8, 1.7, 0.45, 0.04, { collide: false });
    b.stone.box('greyGranite', -0.25, Y(0.8), NOTCH.z1 + 0.34, 1.7, 1.6, 0.45, -0.06, { collide: false });
    b.zone('squeeze', [NOTCH.x0 - 0.6, Y(-0.5), NOTCH.z0 - 0.3], [NOTCH.x1 + 0.4, Y(2.2), NOTCH.z1 + 0.3], 1, 'bell-squeeze');
    // the goatherd's hurdle screen filling the upper mouth (light leaks through the weave)
    for (let z = -6.4; z <= 6.41; z += 0.8) {
      const top = BELL_AX + Math.sqrt(Math.max(0, R2 * R2 - z * z)) - 0.1;
      if (top <= PLUG_TOP) continue;
      b.wood.cyl('darkwood', 0.25, Y((PLUG_TOP - 0.6 + top) / 2), z, 0.07, 0.08, top - PLUG_TOP + 0.6, 5, 0, { collide: false });
    }
    for (let y = PLUG_TOP + 0.2; y < BELL_AX + R2 - 0.6; y += 0.62) {
      const hw = Math.sqrt(Math.max(0, R2 * R2 - (y - BELL_AX) ** 2)) - 0.25;
      for (let z = -hw; z < hw - 0.5; z += 1.6) {
        if (rng.chance(0.28)) continue; // missing panels: shafts of light
        const w = Math.min(1.6, hw - z);
        b.wood.box('wattle', 0.27 + rng.range(-0.04, 0.04), Y(y + 0.25), z + w / 2, 0.08, 0.5, w, rng.range(-0.03, 0.03), { collide: false });
      }
    }
  }

  // ------------------------------------------------------------ striker
  const SX = -5.6, SZ = 2.5, pivotY = Y(bellFloorY(SX) + 3.4);
  const strikerK = new Kit();
  strikerK.cyl('bark', 0, -2.3, 0, 0.26, 0.26, 2.7, 8, 0, { collide: false }, Math.PI / 2);
  strikerK.cyl('iron', 0, -2.3, 1.36, 0.28, 0.28, 0.08, 8, 0, { collide: false }, Math.PI / 2);
  for (const dz of [-0.9, 0.9]) strikerK.rod('rope', new THREE.Vector3(0, -2.2, dz * 0.8), new THREE.Vector3(0, 0, dz * 0.8), 0.025, 4, { collide: false });
  const striker = movingPart(ctx, plan.id + ':striker', strikerK, 'wood', b.group);
  striker.holder.position.set(SX, pivotY, SZ);
  // its timber frame
  {
    const fy = Y(bellFloorY(SX));
    for (const dx of [-1.1, 1.1]) {
      b.wood.beam('beam', new THREE.Vector3(SX + dx, fy - 0.1, SZ - 1.5), new THREE.Vector3(SX + dx * 0.4, pivotY + 0.1, SZ), 0.16);
      b.wood.beam('beam', new THREE.Vector3(SX + dx, fy - 0.1, SZ + 1.2), new THREE.Vector3(SX + dx * 0.4, pivotY + 0.1, SZ), 0.16);
    }
    b.wood.beam('beam', new THREE.Vector3(SX - 0.6, pivotY + 0.12, SZ), new THREE.Vector3(SX + 0.6, pivotY + 0.12, SZ), 0.2, { collide: false });
  }
  let swing = 0, swingV = 0, struck = 0, hum = 0;
  const strikePos = b.wp(SX, pivotY - 2.3, SZ + 2.6);
  b.item({
    id: plan.id + ':striker', pos: b.wp(SX, pivotY - 2.3, SZ), radius: 1.0, range: 2.2,
    verb: () => (Math.abs(swing) < 0.08 ? 'Draw back the striker' : null),
    use: () => { swingV = -1.6; struck = 0; ctx.audio.creak(b.wp(SX, pivotY, SZ)); },
  });

  // ------------------------------------------------------------ ladder into the crown
  const ladderBottom = bellFloorY(BELL_HOLE.x);
  b.ladder('wood', BELL_HOLE.x, -0.2, Y(ladderBottom), Y(LOFT.floor + 1.0), 0, [BELL_HOLE.x + 1.4, Y(LOFT.floor + 0.05), 0.2], [BELL_HOLE.x, Y(ladderBottom + 0.05), 1.1]);

  // ------------------------------------------------------------ the goatherd's loft
  const LF = Y(LOFT.floor), LW = LOFT.wall;
  const hatch = { x0: BELL_HOLE.x - 0.85, x1: BELL_HOLE.x + 0.85, z0: -0.75, z1: 0.75 };
  {
    const W = b.wood;
    // floor boards around the hatch
    const fl = (x0: number, x1: number, z0: number, z1: number) => W.box('plank', (x0 + x1) / 2, LF - 0.08, (z0 + z1) / 2, x1 - x0, 0.16, z1 - z0);
    fl(LOFT.x0, hatch.x0, LOFT.z0, LOFT.z1); fl(hatch.x1, LOFT.x1, LOFT.z0, LOFT.z1);
    fl(hatch.x0, hatch.x1, LOFT.z0, hatch.z0); fl(hatch.x0, hatch.x1, hatch.z1, LOFT.z1);
    // joists and posts down onto the crown and bluff
    for (const x of [LOFT.x0 + 0.3, -13.5, -10.2, LOFT.x1 - 0.2]) for (const z of [LOFT.z0 + 0.2, LOFT.z1 - 0.2]) {
      const r = bellOuterR(x), top = r > 0 && Math.abs(z) < r ? F + BELL_AX + Math.sqrt(r * r - z * z) : LF - 3;
      if (LF - top > 0.2) W.box('beam', x, (LF + top) / 2 - 0.1, z, 0.18, LF - top, 0.18, 0, { collide: false });
    }
    const DOOR = { at: 4.4, w: 1.0 }; // along the north wall from x0
    const WIN = { at: 6.0, w: 1.05, y0: 0.95, y1: 1.85 };
    // north wall (door), south wall (window), back and front
    W.wall('plank', LOFT.x0, LOFT.z0, LOFT.x1, LOFT.z0, LF, LW, 0.12, [{ at: DOOR.at, w: DOOR.w, y0: 0, y1: 1.95 }]);
    W.wall('plank', LOFT.x0, LOFT.z1, LOFT.x1, LOFT.z1, LF, LW, 0.12, [{ at: WIN.at, w: WIN.w, y0: WIN.y0, y1: WIN.y1 }]);
    W.wall('plank', LOFT.x0, LOFT.z0, LOFT.x0, LOFT.z1, LF, LW, 0.12);
    W.wall('plank', LOFT.x1, LOFT.z0, LOFT.x1, LOFT.z1, LF, LW, 0.12);
    // corner posts and a lintel
    for (const [x, z] of [[LOFT.x0, LOFT.z0], [LOFT.x1, LOFT.z0], [LOFT.x0, LOFT.z1], [LOFT.x1, LOFT.z1]]) W.box('beam', x, LF + LW / 2, z, 0.2, LW + 0.1, 0.2, 0, { collide: false });
    const cx = (LOFT.x0 + LOFT.x1) / 2, hd = (LOFT.x1 - LOFT.x0) / 2;
    W.gable('thatch', cx, 0, Math.PI / 2, LOFT.z1, hd, LF + LW, 1.7, 0.5);
    W.gableEnds('plank', cx, 0, Math.PI / 2, LOFT.z1, hd, LF + LW, 1.7);
    // ridge beam
    W.box('beam', cx, LF + LW + 1.7, 0, hd * 2 + 1.2, 0.16, 0.16, 0, { collide: false });
    // furnishings: hay, a bunk with a fleece, a stool, hanging bells and a water skin
    for (let k = 0; k < 4; k++) b.kit('hay').add('hay', new THREE.SphereGeometry(0.75, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2), trs(LOFT.x0 + 0.9 + k * 0.55, LF, LOFT.z1 - 0.9 + (k % 2) * 0.3, k), { collide: false });
    W.box('darkwood', -9.6, LF + 0.25, -1.6, 1.0, 0.5, 1.9, 0);
    W.box('fur', -9.6, LF + 0.52, -1.55, 0.9, 0.06, 1.7, 0.05, { collide: false });
    W.cyl('darkwood', -12.9, LF + 0.22, 1.7, 0.22, 0.24, 0.44, 6);
    for (let k = 0; k < 3; k++) {
      const x = -15.2 + k * 0.5;
      W.rod('rope', new THREE.Vector3(x, LF + LW - 0.05, -2.45), new THREE.Vector3(x, LF + LW - 0.45 - k * 0.12, -2.45), 0.012, 3, { collide: false });
      W.cyl('bronze', x, LF + LW - 0.55 - k * 0.12, -2.45, 0.05, 0.09, 0.16, 6, 0, { collide: false });
    }
    W.add('fur', new THREE.SphereGeometry(0.22, 6, 4), trs(-16.9, LF + 1.5, -1.2).multiply(new THREE.Matrix4().makeScale(0.8, 1.3, 0.6)), { collide: false });
    // hatch frame
    W.box('beam', BELL_HOLE.x, LF - 0.02, hatch.z0 - 0.06, 1.8, 0.1, 0.1, 0, { collide: false });
    W.box('beam', BELL_HOLE.x, LF - 0.02, hatch.z1 + 0.06, 1.8, 0.1, 0.1, 0, { collide: false });

    // ----- the door (barred from the inside)
    const doorK = new Kit();
    doorK.box('darkwood', DOOR.w / 2, 0.975, 0, DOOR.w, 1.95, 0.08);
    doorK.box('iron', DOOR.w * 0.85, 1.0, 0.06, 0.06, 0.1, 0.03, 0, { collide: false });
    const door = movingPart(ctx, plan.id + ':door', doorK, 'wood', b.group);
    const doorX0 = LOFT.x0 + DOOR.at - DOOR.w / 2;
    door.holder.position.set(doorX0, LF, LOFT.z0);
    const barK = new Kit(); barK.box('beam', 0, 0, 0, 1.4, 0.12, 0.1, 0, { collide: false });
    const bar = barK.build('bar'); b.group.add(bar.group);
    bar.group.position.set(doorX0 + DOOR.w / 2, LF + 1.05, LOFT.z0 + 0.12);
    let doorA = st.doorOpen ? -1.75 : 0;
    if (st.doorOpen) bar.group.visible = false;
    b.item({
      id: plan.id + ':door', pos: b.wp(doorX0 + DOOR.w / 2, LF + 1.0, LOFT.z0), radius: 0.7, range: 1.9,
      verb: () => {
        if (st.doorOpen) return null;
        const inside = ctx.player.pos.z - b.origin.z > LOFT.z0;
        return inside ? 'Lift the bar' : 'Push the door';
      },
      use: () => {
        const inside = ctx.player.pos.z - b.origin.z > LOFT.z0;
        if (!inside) { ctx.audio.thud(b.wp(doorX0 + 0.5, LF + 1, LOFT.z0), 0.6); ctx.hint('It is barred from the inside.'); return; }
        st.doorOpen = true; ctx.changed(); bar.group.visible = false; ctx.audio.latch(b.wp(doorX0 + 0.5, LF + 1, LOFT.z0)); ctx.audio.creak(b.wp(doorX0 + 0.5, LF + 1, LOFT.z0));
      },
    });
    // ----- the shutter over the window that looks back toward the river
    const shK = new Kit();
    shK.box('plank', WIN.w / 2, 0, 0, WIN.w, WIN.y1 - WIN.y0, 0.06);
    const shutter = movingPart(ctx, plan.id + ':shutter', shK, 'wood', b.group);
    const winX0 = LOFT.x0 + WIN.at - WIN.w / 2;
    shutter.holder.position.set(winX0, LF + (WIN.y0 + WIN.y1) / 2, LOFT.z1 + 0.04);
    let shA = st.shutterOpen ? -1.9 : 0;
    b.item({
      id: plan.id + ':shutter', pos: b.wp(winX0 + WIN.w / 2, LF + 1.4, LOFT.z1), radius: 0.6, range: 1.9,
      verb: () => (st.shutterOpen ? 'Close the shutter' : 'Open the shutter'),
      use: () => { st.shutterOpen = !st.shutterOpen; ctx.changed(); ctx.audio.creak(b.wp(winX0, LF + 1.4, LOFT.z1)); },
    });
    b.zone('enclosed', [LOFT.x0, LF - 0.2, LOFT.z0], [LOFT.x1, LF + LW + 1.5, LOFT.z1], 0.6, 'loft');

    // ------------------------------------------------------------ update
    const inst = b.finish((dt, time, eye) => {
      // striker pendulum: drawn back, released, strikes the wall
      if (swingV !== 0 || Math.abs(swing) > 1e-3) {
        if (swingV < 0 && swing < -0.55) swingV = 0.01;
        if (swingV > 0) swingV += 3.2 * dt;
        else if (swingV < 0) swingV = Math.max(swingV, -1.6);
        swing += swingV * dt;
        if (swing > 0.45 && swingV > 0) {
          if (!struck) {
            struck = 1; hum = 1;
            const lx = eye.x - b.origin.x;
            ctx.audio.bell(strikePos, 1, lx > BELL_CRACK_END ? 1 : 0.15);
          }
          swing = 0.45; swingV = -swingV * 0.25;
        }
        if (struck) { swingV -= swing * 6 * dt; swingV *= Math.pow(0.4, dt); if (Math.abs(swing) < 0.01 && Math.abs(swingV) < 0.02) { swing = 0; swingV = 0; } }
      }
      striker.holder.rotation.set(-swing, 0, 0);
      striker.sync();
      // hum inside: the tone splits where the fracture runs overhead
      const lx = eye.x - b.origin.x, lz = eye.z - b.origin.z;
      const insideBell = lx < 0.4 && lx > -16 && Math.abs(lz) < 7 && eye.y < F + 9;
      hum = Math.max(0, hum - dt / 24);
      const split = smoothstep(BELL_CRACK_END - 0.8, BELL_CRACK_END + 0.8, lx);
      ctx.audio.bellHum(insideBell ? hum : hum * 0.15, split);
      // door and shutter swing
      const dTarget = st.doorOpen ? -1.75 : 0;
      doorA += (dTarget - doorA) * Math.min(1, dt * 2.5);
      door.holder.rotation.y = doorA; door.sync();
      const sTarget = st.shutterOpen ? -1.9 : 0;
      shA += (sTarget - shA) * Math.min(1, dt * 3);
      shutter.holder.rotation.y = shA; shutter.sync();
    });
    inst.colliders.push(...[striker.col, door.col, shutter.col].filter(Boolean) as any);
    return inst;
  }
}

function BELL_THICK_IN() { return 0.5; }
void BELL_OUTER_PROFILE;
