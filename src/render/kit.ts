// Geometry kit: primitives with UVs in metres (consistent texel density), merged per
// material so a site is a handful of draw calls, plus a merged collision mesh.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mat, tileOf } from './materials';

export type Surf = 'stone' | 'wood' | 'bronze' | 'earth' | 'grass' | 'water' | 'cloth' | 'hay' | 'bone' | 'metal';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3(1, 1, 1);
const _p = new THREE.Vector3();

export function trs(x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): THREE.Matrix4 {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

/** Box with metre UVs; tile = metres per texture repeat. Origin at centre. */
export function boxGeo(w: number, h: number, d: number, tile: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.getAttribute('position') as THREE.BufferAttribute, nrm = g.getAttribute('normal') as THREE.BufferAttribute, uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
    let u: number, v: number;
    if (ny > 0.5) { u = x; v = z; } else if (nx > 0.5) { u = z * Math.sign(nrm.getX(i)); v = -y; } else { u = -x * Math.sign(nrm.getZ(i)); v = -y; }
    uv.setXY(i, u / tile, v / tile);
  }
  return g;
}

export function cylGeo(rt: number, rb: number, h: number, seg: number, tile: number, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  const pos = g.getAttribute('position') as THREE.BufferAttribute, uv = g.getAttribute('uv') as THREE.BufferAttribute, nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const circ = Math.PI * 2 * Math.max(rt, rb);
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(nrm.getY(i)) > 0.9) uv.setXY(i, pos.getX(i) / tile, pos.getZ(i) / tile);
    else uv.setXY(i, uv.getX(i) * circ / tile, -pos.getY(i) / tile);
  }
  return g;
}

/** Generic quad from 4 points (counter-clockwise when seen from the front). */
export function quadGeo(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, tile: number, uvMode: 'wall' | 'floor' = 'wall'): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const p = [a, b, c, a, c, d];
  const pos = new Float32Array(18), uv = new Float32Array(12);
  const e1 = new THREE.Vector3().subVectors(b, a), e2 = new THREE.Vector3().subVectors(d, a);
  const lu = e1.length(), lv = e2.length();
  const uvOf = (q: THREE.Vector3) => {
    if (uvMode === 'floor') return [q.x / tile, q.z / tile];
    const rel = new THREE.Vector3().subVectors(q, a);
    return [rel.dot(e1) / lu / tile, -rel.dot(e2) / lv / tile];
  };
  p.forEach((q, i) => { pos[i * 3] = q.x; pos[i * 3 + 1] = q.y; pos[i * 3 + 2] = q.z; const u = uvOf(q); uv[i * 2] = u[0]; uv[i * 2 + 1] = u[1]; });
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export interface AddOpts { collide?: boolean; cast?: boolean; surf?: Surf; visible?: boolean }

export class Kit {
  private parts = new Map<string, THREE.BufferGeometry[]>();
  private col: THREE.BufferGeometry[] = [];
  private colSurf: { surf: Surf; tris: number }[] = [];
  extra: THREE.Object3D[] = [];

  add(material: string, g: THREE.BufferGeometry, m?: THREE.Matrix4, o: AddOpts = {}) {
    if (m) g.applyMatrix4(m);
    if (!g.index) { /* fine */ }
    const keep = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(keep.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') keep.deleteAttribute(k);
    if (!keep.getAttribute('normal')) keep.computeVertexNormals();
    if (o.visible !== false) {
      let arr = this.parts.get(material);
      if (!arr) { arr = []; this.parts.set(material, arr); }
      arr.push(keep);
    }
    if (o.collide !== false) {
      const c = new THREE.BufferGeometry();
      c.setAttribute('position', keep.getAttribute('position').clone());
      this.col.push(c);
    }
    return keep;
  }
  box(material: string, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, o: AddOpts = {}, rx = 0, rz = 0) {
    return this.add(material, boxGeo(w, h, d, tileOf(material)), trs(x, y, z, ry, rx, rz), o);
  }
  cyl(material: string, x: number, y: number, z: number, rt: number, rb: number, h: number, seg = 8, ry = 0, o: AddOpts = {}, rx = 0, rz = 0) {
    return this.add(material, cylGeo(rt, rb, h, seg, tileOf(material)), trs(x, y, z, ry, rx, rz), o);
  }
  /** A beam between two points (square section). */
  beam(material: string, a: THREE.Vector3, b: THREE.Vector3, size: number, o: AddOpts = {}) {
    const d = new THREE.Vector3().subVectors(b, a); const L = d.length();
    const g = boxGeo(size, size, L, tileOf(material));
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), d, Math.abs(d.y / L) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
    m.setPosition(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5));
    return this.add(material, g, m, o);
  }
  rod(material: string, a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 6, o: AddOpts = {}) {
    const d = new THREE.Vector3().subVectors(b, a); const L = d.length();
    const g = cylGeo(r, r, L, seg, tileOf(material), true);
    g.rotateX(Math.PI / 2);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), d, Math.abs(d.y / L) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
    m.setPosition(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5));
    return this.add(material, g, m, o);
  }
  /** Ramp used for stairs in collision (and optionally visible). */
  ramp(material: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, width: number, o: AddOpts = {}) {
    const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1);
    const dir = new THREE.Vector3(x1 - x0, 0, z1 - z0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(width / 2);
    const g = quadGeo(a.clone().sub(side), a.clone().add(side), b.clone().add(side), b.clone().sub(side), tileOf(material), 'floor');
    // ensure the ramp faces up
    const n = g.getAttribute('normal');
    if (n.getY(0) < 0) { g.scale(1, 1, 1); const p = g.getAttribute('position') as THREE.BufferAttribute; for (let i = 0; i < p.count; i += 3) { const t = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)]; p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)); p.setXYZ(i + 2, t[0], t[1], t[2]); } g.computeVertexNormals(); }
    return this.add(material, g, undefined, o);
  }
  /** Visible steps with a smooth ramp collider underneath. */
  stairs(material: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, width: number, steps: number, o: AddOpts = {}) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const run = Math.hypot(dx, dz);
    const ry = Math.atan2(dx, dz);
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps, t1 = (i + 1) / steps;
      const h = dy * t1;
      const cx = x0 + dx * (t0 + t1) / 2, cz = z0 + dz * (t0 + t1) / 2;
      const top = y0 + h, bottom = Math.min(y0, y1) - 0.3;
      this.box(material, cx, (top + bottom) / 2, cz, width, top - bottom, run / steps + 0.02, ry, { ...o, collide: false });
    }
    this.ramp(material, x0, y0 + dy / steps * 0.5, z0, x1, y1, z1, width, { ...o, visible: false });
  }
  /** Wall panel from (x0,z0) to (x1,z1), with rectangular openings along its length. */
  wall(material: string, x0: number, z0: number, x1: number, z1: number, yb: number, h: number, thick: number, openings: { at: number; w: number; y0: number; y1: number }[] = [], o: AddOpts = {}) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const ry = Math.atan2(z1 - z0, x1 - x0);
    const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
    const segs: [number, number, number, number][] = []; // s0, s1, y0, y1 (local)
    const ops = openings.slice().sort((a, b) => a.at - b.at);
    let s = 0;
    for (const op of ops) {
      const a = op.at - op.w / 2, b = op.at + op.w / 2;
      if (a > s) segs.push([s, a, 0, h]);
      if (op.y0 > 0) segs.push([a, b, 0, op.y0]);
      if (op.y1 < h) segs.push([a, b, op.y1, h]);
      s = b;
    }
    if (s < L) segs.push([s, L, 0, h]);
    for (const [a, b, y0, y1] of segs) {
      const mid = (a + b) / 2;
      this.box(material, x0 + ux * mid, yb + (y0 + y1) / 2, z0 + uz * mid, b - a, y1 - y0, thick, -ry, o);
    }
  }
  /** Gable roof over a rectangle (local frame rotated by ry around (cx,cz)). */
  gable(material: string, cx: number, cz: number, ry: number, hw: number, hd: number, eave: number, rise: number, over = 0.4, o: AddOpts = {}) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (lx: number, y: number, lz: number) => new THREE.Vector3(cx + lx * c + lz * s, y, cz - lx * s + lz * c);
    const W = hw + over, D = hd + over;
    const tile = tileOf(material);
    // two slopes, ridge along local z
    const l1 = quadGeo(P(-W, eave, D), P(-W, eave, -D), P(0, eave + rise, -D), P(0, eave + rise, D), tile);
    const l2 = quadGeo(P(W, eave, -D), P(W, eave, D), P(0, eave + rise, D), P(0, eave + rise, -D), tile);
    this.add(material, l1, undefined, o); this.add(material, l2, undefined, o);
    // undersides
    const u1 = quadGeo(P(0, eave + rise - 0.08, D), P(0, eave + rise - 0.08, -D), P(-W, eave - 0.08, -D), P(-W, eave - 0.08, D), tile);
    const u2 = quadGeo(P(0, eave + rise - 0.08, -D), P(0, eave + rise - 0.08, D), P(W, eave - 0.08, D), P(W, eave - 0.08, -D), tile);
    this.add(material, u1, undefined, { ...o, collide: false }); this.add(material, u2, undefined, { ...o, collide: false });
  }
  /** Gable end triangles (walls under the roof). */
  gableEnds(material: string, cx: number, cz: number, ry: number, hw: number, hd: number, eave: number, rise: number) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (lx: number, y: number, lz: number) => new THREE.Vector3(cx + lx * c + lz * s, y, cz - lx * s + lz * c);
    for (const sz of [1, -1]) {
      const g = new THREE.BufferGeometry();
      const a = P(-hw * sz, eave, hd * sz), b = P(hw * sz, eave, hd * sz), t = P(0, eave + rise, hd * sz);
      const pos = new Float32Array([a.x, a.y, a.z, b.x, b.y, b.z, t.x, t.y, t.z]);
      const tile = tileOf(material);
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2 * hw / tile, 0, hw / tile, -rise / tile]), 2));
      g.computeVertexNormals();
      this.add(material, g, undefined, { collide: false });
      const g2 = g.clone(); const p2 = g2.getAttribute('position') as THREE.BufferAttribute; const tmp = [p2.getX(1), p2.getY(1), p2.getZ(1)]; p2.setXYZ(1, p2.getX(2), p2.getY(2), p2.getZ(2)); p2.setXYZ(2, tmp[0], tmp[1], tmp[2]); g2.computeVertexNormals();
      this.add(material, g2, undefined, { collide: false });
    }
  }
  /** Ladder: two rails + rungs; returns the climb segment for the interaction system. */
  ladder(material: string, x: number, z: number, y0: number, y1: number, ry: number, width = 0.55, o: AddOpts = {}) {
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const side of [-1, 1]) {
      const ox = c * side * width / 2, oz = -s * side * width / 2;
      this.box(material, x + ox, (y0 + y1) / 2, z + oz, 0.07, y1 - y0, 0.07, ry, { ...o, collide: false });
    }
    for (let y = y0 + 0.3; y < y1 - 0.05; y += 0.33) this.box(material, x, y, z, width, 0.05, 0.05, ry, { ...o, collide: false });
  }

  build(name = 'kit'): { group: THREE.Group; collider: THREE.BufferGeometry | null; meshes: THREE.Mesh[] } {
    const group = new THREE.Group();
    group.name = name;
    const meshes: THREE.Mesh[] = [];
    for (const [m, arr] of this.parts) {
      const merged = arr.length === 1 ? arr[0] : mergeGeometries(arr, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat(m));
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.name = m;
      group.add(mesh); meshes.push(mesh);
    }
    for (const e of this.extra) group.add(e);
    let collider: THREE.BufferGeometry | null = null;
    if (this.col.length) collider = mergeGeometries(this.col, false);
    return { group, collider, meshes };
  }
}
