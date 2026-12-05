// The lantern crossing: three tall wading beasts carrying seedpod lanterns walk
// a fixed circuit between two grazing grounds. The lead carries the keeper's
// woven platform; it kneels at each bank so a walker can step aboard, ride
// standing across the river, and step off on the other side. Everything follows
// world time, so the herd is where it should be whether or not anyone watched.
import * as THREE from 'three';
import { SiteBuilder, SiteCtx, SiteInstance } from './core';
import type { SitePlan } from '../world/types';
import { Kit, trs } from '../render/kit';
import { mat, plainMat } from '../render/materials';
import { herdRoute } from '../world/reachSites';
import { clamp, smoothstep, lerp, angleDiff } from '../core/math';
import { Rng } from '../core/rng';
import type { Collider } from '../player/collision';

type Seg = { kind: 'move'; a: THREE.Vector2; b: THREE.Vector2; t0: number; dur: number } | { kind: 'kneel' | 'graze'; p: THREE.Vector2; t0: number; dur: number; heading: number };

export const KNEEL_SECS = 26;

/** Deterministic timeline of the herd circuit. */
export function herdTimeline() {
  const { pts, kneel } = herdRoute();
  const P = pts.map(p => new THREE.Vector2(p.x, p.z));
  const segs: Seg[] = [];
  let t = 0;
  const speedAt = (a: THREE.Vector2, b: THREE.Vector2) => {
    const k1 = P[kneel[0]], k2 = P[kneel[1]];
    const m = a.clone().add(b).multiplyScalar(0.5);
    const near = Math.min(m.distanceTo(k1), m.distanceTo(k2), m.distanceTo(k1.clone().add(k2).multiplyScalar(0.5)));
    return near < 25 ? 1.0 : near < 60 ? 1.6 : 2.5;
  };
  const go = (order: number[]) => {
    for (let i = 0; i < order.length - 1; i++) {
      const a = P[order[i]], b = P[order[i + 1]];
      // subdivide long legs so speed can vary
      const n = Math.max(1, Math.ceil(a.distanceTo(b) / 12));
      for (let k = 0; k < n; k++) {
        const pa = a.clone().lerp(b, k / n), pb = a.clone().lerp(b, (k + 1) / n);
        const dur = pa.distanceTo(pb) / speedAt(pa, pb);
        segs.push({ kind: 'move', a: pa, b: pb, t0: t, dur }); t += dur;
      }
      const j = order[i + 1];
      if (kneel.includes(j)) { const h = Math.atan2(-(b.x - a.x), -(b.y - a.y)); segs.push({ kind: 'kneel', p: b.clone(), t0: t, dur: KNEEL_SECS, heading: h }); t += KNEEL_SECS; }
    }
    const last = P[order[order.length - 1]], prev = P[order[order.length - 2]];
    segs.push({ kind: 'graze', p: last.clone(), t0: t, dur: 30, heading: Math.atan2(-(last.x - prev.x), -(last.y - prev.y)) }); t += 30;
  };
  const fwd = P.map((_, i) => i);
  go(fwd); go(fwd.slice().reverse());
  return { segs, period: t, P, kneel };
}

const TL = herdTimeline();

export interface HerdPose { x: number; z: number; heading: number; kneel: number; graze: number; moving: boolean; dist: number }

export function herdPose(time: number): HerdPose {
  const t = ((time % TL.period) + TL.period) % TL.period;
  let lo = 0, hi = TL.segs.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (TL.segs[m].t0 <= t) lo = m; else hi = m - 1; }
  const s = TL.segs[lo];
  const u = (t - s.t0) / s.dur;
  if (s.kind === 'move') {
    const p = s.a.clone().lerp(s.b, u);
    return { x: p.x, z: p.y, heading: Math.atan2(-(s.b.x - s.a.x), -(s.b.y - s.a.y)), kneel: 0, graze: 0, moving: true, dist: t };
  }
  const env = smoothstep(0, 0.12, u) * (1 - smoothstep(0.85, 1, u));
  return { x: s.p.x, z: s.p.y, heading: s.heading, kneel: s.kind === 'kneel' ? env : 0, graze: s.kind === 'graze' ? env : 0, moving: false, dist: s.t0 };
}

/** How long until the lead next kneels at a bank (for tests / dev tools only). */
export function nextKneel(time: number): { at: number; bank: number } {
  const t = ((time % TL.period) + TL.period) % TL.period;
  for (const s of TL.segs) if (s.kind === 'kneel' && s.t0 + 2 > t) return { at: time + (s.t0 - t) + 3, bank: s.p.x < 25 ? 0 : 1 };
  const f = TL.segs.find(s => s.kind === 'kneel')!;
  return { at: time + (TL.period - t) + f.t0 + 3, bank: (f as any).p.x < 25 ? 0 : 1 };
}

interface Beast {
  root: THREE.Group; body: THREE.Group; neck: THREE.Group; legs: { hip: THREE.Group; knee: THREE.Group; side: number; front: boolean }[];
  lag: number; side: number; pos: THREE.Vector3; heading: number; y: number; phase: number; pods: THREE.Mesh[]; lead: boolean; splashT: number;
}

function uvs<T extends THREE.BufferGeometry>(g: T, su: number, sv: number): T {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

const BODY_Y = 3.4, KNEEL_DROP = 2.6, DECK_Y = 0.72;

/** A shaggy hanging coat: an open cylinder whose hem is torn into uneven locks. */
function coatGeo(rng: Rng, rTop: number, rBot: number, h: number, segs = 22) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, segs, 3, true);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const hem = new Map<number, number>();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < -h / 2 + 0.01) {
      const a = Math.round(Math.atan2(p.getZ(i), p.getX(i)) * 100);
      if (!hem.has(a)) hem.set(a, rng.range(0, 0.55) * (rng.next() < 0.3 ? 1.6 : 1));
      p.setY(i, y - hem.get(a)!);
      p.setX(i, p.getX(i) * 0.92); p.setZ(i, p.getZ(i) * 0.92);
    } else if (y > -h / 2 + 0.01 && y < h / 2 - 0.01) {
      const j = 1 + rng.range(-0.05, 0.07);
      p.setX(i, p.getX(i) * j); p.setZ(i, p.getZ(i) * j);
    }
  }
  g.computeVertexNormals();
  return g;
}

function buildBeast(rng: Rng, lead: boolean, coat: string): Beast {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const fur = mat(coat), dark = mat('furDark'), leg = plainMat(0x3b3128);
  body.position.y = BODY_Y;
  const torso = new THREE.Mesh(uvs(new THREE.SphereGeometry(1, 12, 8), 4, 2), fur);
  torso.scale.set(0.85, 0.7, 1.75); torso.castShadow = true; body.add(torso);
  // long matted coat hanging from the spine
  const mantle = new THREE.Mesh(uvs(coatGeo(rng, 0.62, 1.02, 1.35), 5, 1), fur);
  mantle.scale.set(1, 1, 1.65); mantle.position.y = -0.2; mantle.castShadow = true; body.add(mantle);
  const mantle2 = new THREE.Mesh(uvs(coatGeo(rng, 0.5, 0.82, 1.0, 16), 4, 1), dark);
  mantle2.scale.set(1, 1, 1.75); mantle2.position.y = -0.55; body.add(mantle2);
  // high withers and a long neck carried forward
  const neck = new THREE.Group(); neck.position.set(0, 0.35, -1.45); body.add(neck);
  const nk = new THREE.Mesh(uvs(new THREE.CylinderGeometry(0.2, 0.42, 2.9, 8), 1.2, 1.6), fur);
  nk.position.set(0, 1.15, -0.55); nk.rotation.x = -0.4; nk.castShadow = true; neck.add(nk);
  const mane = new THREE.Mesh(uvs(coatGeo(rng, 0.25, 0.5, 2.2, 10), 1.5, 1.2), dark);
  mane.position.set(0, 0.85, -0.35); mane.rotation.x = -0.4; neck.add(mane);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 1.0), dark);
  head.position.set(0, 2.45, -1.3); head.rotation.x = 0.5; head.castShadow = true; neck.add(head);
  const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.3), plainMat(0x2e2620));
  muzzle.position.set(0, 2.1, -1.72); muzzle.rotation.x = 0.5; neck.add(muzzle);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.14), dark);
    ear.position.set(s * 0.18, 2.72, -0.98); ear.rotation.z = s * 0.6; ear.rotation.x = 0.3; neck.add(ear);
  }
  // long wading legs: thin, dark, knobbed
  const legs: Beast['legs'] = [];
  for (const front of [true, false]) for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 0.48, -0.3, front ? -1.0 : 1.05); body.add(hip);
    const up = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.08, 1.75, 5), leg); up.position.y = -0.87; up.castShadow = true; hip.add(up);
    const knee = new THREE.Group(); knee.position.y = -1.75; hip.add(knee);
    const kn = new THREE.Mesh(new THREE.SphereGeometry(0.1, 5, 4), leg); knee.add(kn);
    const lo = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.055, 1.35, 5), leg); lo.position.y = -0.67; lo.castShadow = true; knee.add(lo);
    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.12, 6), plainMat(0x221d19)); hoof.position.y = -1.33; knee.add(hoof);
    legs.push({ hip, knee, side, front });
  }
  // bent withy poles with clusters of seedpod lanterns, pale paper husks lit from inside
  const pods: THREE.Mesh[] = [];
  const podMat = plainMat(0xd9bf8f, 0x8c4f1c);
  const capMat = plainMat(0x4a3b2a);
  const poles = lead ? [0] : [-1, 1];
  for (const s of poles) {
    const sx = s === 0 ? 0 : s;
    const pts = s === 0
      ? [new THREE.Vector3(0, 0.6, 1.3), new THREE.Vector3(0, 2.4, 1.6), new THREE.Vector3(0, 3.0, 0.9)]
      : [new THREE.Vector3(sx * 0.35, 0.55, 0.4), new THREE.Vector3(sx * 0.85, 2.0, 0.2), new THREE.Vector3(sx * 1.35, 2.5, -0.35)];
    const curve = new THREE.CatmullRomCurve3(pts);
    const pole = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.035, 4), mat('darkwood')); body.add(pole);
    const n = 3 + rng.int(0, 1);
    for (let k = 0; k < n; k++) {
      const p = curve.getPoint(0.62 + k * 0.12);
      const len = 0.3 + rng.range(0, 0.4);
      const holder = new THREE.Group(); holder.position.copy(p); body.add(holder);
      const string = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 3), mat('rope'));
      string.position.y = -len / 2; holder.add(string);
      const r = 0.11 + rng.range(0, 0.05);
      const pod = new THREE.Mesh(new THREE.SphereGeometry(r, 6, 5), podMat);
      pod.scale.y = 1.6; pod.position.y = -len - r * 1.4; holder.add(pod);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.7, r * 0.6, 5), capMat); cap.position.y = -len - r * 0.05; holder.add(cap);
      pods.push(holder as unknown as THREE.Mesh);
    }
  }
  return { root, body, neck, legs, lag: 0, side: 0, pos: new THREE.Vector3(), heading: 0, y: 0, phase: rng.range(0, 6), pods, lead, splashT: 0 };
}

export function buildCrossing(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const rng = new Rng(plan.seed);
  const beasts: Beast[] = [buildBeast(rng, true, 'fur'), buildBeast(rng, false, 'furPale'), buildBeast(rng, false, 'fur')];
  beasts[1].lag = 7; beasts[1].side = 2.2; beasts[2].lag = 13; beasts[2].side = -1.8;
  for (const be of beasts) b.group.add(be.root);
  const ground = (x: number, z: number) => { const h = ctx.w.height(x, z); return Number.isNaN(h) ? ctx.w.baseHeight(x, z) : h; };

  // ---------------------------------------------------------- the keeper's platform
  const lead = beasts[0];
  const pk = new Kit();
  const DW = 1.9, DL = 2.3; // width (x), length (z)
  pk.box('wattle', 0, 0, 0, DW, 0.12, DL);
  for (const s of [-1, 1]) pk.box('darkwood', s * (DW / 2), 0.08, 0, 0.12, 0.16, DL + 0.1, 0, { collide: false });
  // front and back rails (the sides open for stepping on and off)
  pk.box('darkwood', 0, 0.6, -DL / 2, DW, 0.08, 0.08, 0, { collide: false });
  pk.box('darkwood', 0, 0.6, DL / 2, DW, 0.08, 0.08, 0, { collide: false });
  for (const [x, z] of [[-DW / 2, -DL / 2], [DW / 2, -DL / 2], [-DW / 2, DL / 2], [DW / 2, DL / 2]]) pk.box('darkwood', x, 0.32, z, 0.08, 0.64, 0.08);
  pk.box('darkwood', 0, 0.5, -DL / 2, DW, 1.0, 0.1, 0, { visible: false });
  pk.box('darkwood', 0, 0.5, DL / 2, DW, 1.0, 0.1, 0, { visible: false });
  // girth straps under the beast
  for (const z of [-0.7, 0.7]) pk.add('rope', new THREE.TorusGeometry(0.98, 0.04, 3, 14, Math.PI), trs(0, -0.02, z, 0, 0, Math.PI), { collide: false });
  const plat = pk.build('platform');
  const platHolder = new THREE.Group(); platHolder.add(plat.group);
  platHolder.position.set(0, DECK_Y, 0.15);
  lead.body.add(platHolder);
  let platCol: Collider | null = null;
  if (plat.collider) { platCol = ctx.col.make(plan.id + ':platform', plat.collider, new THREE.Matrix4(), 'moving', 'wood', true); ctx.col.add(platCol); b.colliders.push(platCol); }
  // side boards: hinged at the deck edge, they fold up into low screens while walking
  // and swing down into ramps to the ground when the beast kneels
  const RL = 2.35;
  const ramps: { holder: THREE.Group; col: Collider | null; s: number; rail: Collider | null }[] = [];
  const railKit = new Kit(); railKit.box('darkwood', 0, 0.5, 0, 0.1, 1.0, DL, 0, { visible: false });
  const railBuilt = railKit.build('rail');
  for (const s of [-1, 1]) {
    const rk = new Kit();
    rk.box('plank', s * RL / 2, 0, 0, RL, 0.07, 1.0);
    for (let i = 1; i < 6; i++) rk.box('darkwood', s * i * RL / 6, 0.05, 0, 0.06, 0.05, 1.0, 0, { collide: false });
    const rb = rk.build('ramp');
    const h = new THREE.Group(); h.add(rb.group); h.position.set(s * DW / 2, 0.02, 0.3); platHolder.add(h);
    const c = rb.collider ? ctx.col.make(plan.id + ':ramp' + s, rb.collider, new THREE.Matrix4(), 'moving', 'wood', true) : null;
    if (c) { ctx.col.add(c); b.colliders.push(c); }
    const rail = railBuilt.collider ? ctx.col.make(plan.id + ':rail' + s, railBuilt.collider, new THREE.Matrix4(), 'moving', 'wood', true) : null;
    if (rail) { ctx.col.add(rail); b.colliders.push(rail); }
    ramps.push({ holder: h, col: c, s, rail });
  }
  // the keeper: hooded, seated at the front of the platform, staff in hand
  const keeper = new THREE.Group();
  const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.05, 7), mat('indigoDeep')); cloak.position.y = 0.52; keeper.add(cloak);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 5), mat('indigoDeep')); hood.position.y = 1.12; keeper.add(hood);
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.04), mat('skin')); face.position.set(0, 1.1, -0.17); keeper.add(face);
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.2, 4), mat('darkwood')); staff.position.set(0.32, 0.9, -0.2); staff.rotation.x = -0.25; keeper.add(staff);
  keeper.position.set(0, 0.06, -DL / 2 + 0.45);
  platHolder.add(keeper);

  // ---------------------------------------------------------- hoofprints and trampled ground at the banks
  {
    const pr = new THREE.CircleGeometry(0.17, 6).rotateX(-Math.PI / 2);
    const pm = plainMat(0x2b261c);
    const meshes: THREE.Matrix4[] = [];
    const { P, kneel } = TL;
    for (const k of kneel) {
      const c = P[k];
      for (let i = 0; i < 80; i++) {
        const a = rng.range(0, Math.PI * 2), r = rng.range(0, 6.5);
        const x = c.x + Math.cos(a) * r, z = c.y + Math.sin(a) * r;
        const gy = ground(x, z), wa = ctx.w.staticWater(x, z);
        if (wa && wa.level > gy - 0.02) continue;
        meshes.push(new THREE.Matrix4().compose(new THREE.Vector3(x, gy + 0.03, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng.range(0, 3), 0)), new THREE.Vector3(1, 1, 1.3)));
      }
    }
    for (let i = 0; i < P.length - 1; i++) for (let t = 0; t < 1; t += 0.04) {
      const x = lerp(P[i].x, P[i + 1].x, t) + rng.range(-1.2, 1.2), z = lerp(P[i].y, P[i + 1].y, t) + rng.range(-1.2, 1.2);
      const gy = ground(x, z), wa = ctx.w.staticWater(x, z);
      if (wa && wa.level > gy - 0.02) continue;
      meshes.push(new THREE.Matrix4().compose(new THREE.Vector3(x, gy + 0.03, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1.3)));
    }
    const im = new THREE.InstancedMesh(pr, pm, meshes.length);
    meshes.forEach((m, i) => im.setMatrixAt(i, m));
    im.receiveShadow = true;
    b.group.add(im);
  }

  // ---------------------------------------------------------- splashes
  const splashMat = new THREE.MeshBasicMaterial({ color: 0xdfe8e4, transparent: true, opacity: 0.8, depthWrite: false });
  const splashes: { m: THREE.Mesh; life: number; v: THREE.Vector3 }[] = [];
  const splashGeo = new THREE.PlaneGeometry(0.18, 0.18);
  const spawnSplash = (p: THREE.Vector3) => {
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(splashGeo, splashMat); m.position.copy(p); b.group.add(m);
      splashes.push({ m, life: 0.7, v: new THREE.Vector3(rng.range(-1, 1), rng.range(1.5, 3), rng.range(-1, 1)) });
    }
  };

  let callT = 20;
  const tmp = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), tmpM = new THREE.Matrix4();
  const inst = b.finish((dt, time, eye) => {
    for (const be of beasts) {
      const pose = herdPose(time - be.lag);
      // lateral offset for followers
      const sx = Math.cos(pose.heading) * be.side, sz = -Math.sin(pose.heading) * be.side;
      const x = pose.x + sx, z = pose.z + sz;
      const gy = ground(x, z);
      const moved = Math.hypot(x - be.pos.x, z - be.pos.z);
      if (be.pos.lengthSq() === 0 || moved > 20) { be.pos.set(x, gy, z); be.heading = pose.heading; be.y = gy; }
      be.heading += angleDiff(be.heading, pose.heading) * Math.min(1, dt * 1.5);
      be.y = lerp(be.y, gy, Math.min(1, dt * 3));
      be.pos.set(x, be.y, z);
      be.phase += moved * 1.15;
      // only the lead kneels; the others lower their heads to drink while they wait
      const k = be.lead ? pose.kneel : 0;
      const graze = be.lead ? pose.graze : Math.max(pose.graze, pose.kneel * 0.8);
      be.root.position.copy(be.pos);
      be.root.rotation.y = be.heading;
      // body: bob while walking, sinks when kneeling, dips to graze
      const walk = pose.moving ? 1 : 0;
      be.body.position.y = BODY_Y - k * KNEEL_DROP + Math.sin(be.phase * 2) * 0.05 * walk;
      be.body.rotation.x = Math.sin(be.phase) * 0.02 * walk;
      be.neck.rotation.x = -graze * 0.9 + k * 0.4 + Math.sin(time * 0.6 + be.lag) * 0.05;
      for (const L of be.legs) {
        const ph = be.phase + (L.front ? 0 : Math.PI) + (L.side > 0 ? Math.PI / 2 : 0);
        const swing = Math.sin(ph) * 0.42 * walk;
        const lift = Math.max(0, Math.cos(ph)) * 0.6 * walk;
        // kneel: thighs swing out flat, shanks fold back under the belly
        L.hip.rotation.x = swing * (1 - k) + k * (L.front ? -1.25 : 1.3);
        L.knee.rotation.x = (L.front ? lift : -lift) * (1 - k) + k * (L.front ? 2.75 : -2.7);
      }
      for (const p of be.pods) { p.rotation.z = Math.sin(time * 1.3 + p.position.x * 3) * 0.15 * (1 + walk); p.rotation.x = Math.sin(time * 1.1 + p.position.z * 2) * 0.1 * (1 + walk); }
      // wading: splashes and sound
      const wa = ctx.w.staticWater(x, z);
      if (wa && wa.level > gy + 0.2 && pose.moving) {
        be.splashT -= dt;
        if (be.splashT <= 0) {
          be.splashT = 0.45;
          tmp.set(x + Math.sin(be.phase) * 0.6, wa.level, z);
          spawnSplash(tmp);
          if (tmp.distanceTo(eye) < 80) ctx.audio.splash(tmp, 1.4);
        }
      }
    }
    // platform and ramps (ramps fold down only while kneeling)
    const lp = herdPose(time);
    // ramps fold down to the ground only while the beast kneels; rails stand in while it walks
    const kd = smoothstep(0.55, 0.95, lp.kneel);
    const deckH = BODY_Y - lp.kneel * KNEEL_DROP + DECK_Y;
    const reach = Math.asin(clamp((deckH - 0.05) / RL, 0, 1));
    for (const r of ramps) r.holder.rotation.z = r.s * lerp(-1.52, -reach, kd);
    keeper.rotation.y = Math.sin(time * 0.3) * 0.3;
    lead.root.updateMatrixWorld(true);
    if (platCol) { m4.copy(plat.group.matrixWorld); ctx.col.setMatrix(platCol, m4); }
    for (const r of ramps) {
      r.holder.updateMatrixWorld(true);
      if (r.col) ctx.col.setMatrix(r.col, r.holder.children[0].matrixWorld);
      if (r.rail) {
        if (kd > 0.5) m4.makeTranslation(0, -500, 0);
        else m4.copy(plat.group.matrixWorld).multiply(tmpM.makeTranslation(r.s * (DW / 2 - 0.05), 0, 0));
        ctx.col.setMatrix(r.rail, m4);
      }
    }
    // splashes
    for (let i = splashes.length - 1; i >= 0; i--) {
      const s = splashes[i]; s.life -= dt;
      s.v.y -= 9 * dt; s.m.position.addScaledVector(s.v, dt); s.m.lookAt(eye);
      if (s.life <= 0) { b.group.remove(s.m); splashes.splice(i, 1); }
    }
    // the herd calls now and then; you can hear where it is
    callT -= dt;
    if (callT <= 0) { callT = 25 + rng.next() * 40; tmp.copy(beasts[1].pos).setY(beasts[1].pos.y + 4); ctx.audio.herdCall(tmp); }
  });
  return inst;
}
