// Site builder plumbing: a SitePlan (pure data) becomes geometry, colliders,
// interactables, ladders and zones through a builder registered per family.
import * as THREE from 'three';
import type { SitePlan } from '../world/types';
import type { WorldGen } from '../world/worldgen';
import { CollisionWorld, Collider } from '../player/collision';
import { InteractionSet, Interactable, Ladder, Zone, Seat } from '../player/interact';
import { Kit, Surf, trs } from '../render/kit';
import { tileOf, waterMaterial } from '../render/materials';
import type { Player } from '../player/controller';
import type { AudioEngine } from '../audio/engine';
import { hashInts } from '../core/rng';
import { Noise } from '../core/rng';

export interface SiteCtx {
  w: WorldGen;
  col: CollisionWorld;
  inter: InteractionSet;
  /** persistent per-site state (saved) */
  state(id: string): Record<string, any>;
  changed(): void;
  hint(msg: string): void;
  think(line: string, key: string): void;
  audio: AudioEngine;
  player: Player;
  time(): number;
  lantern(): number;
  sit(s: Seat): void;
  requestCave(site: string, x: number, z: number): Promise<import('../world/caveMesh').CaveMesh | null>;
}

export interface SiteInstance {
  plan: SitePlan;
  group: THREE.Group;
  colliders: Collider[];
  items: Interactable[];
  ladders: Ladder[];
  zones: Zone[];
  update?(dt: number, time: number, eye: THREE.Vector3): void;
  dispose?(): void;
  /** false while part of the site's walkable ground is still being built (a cave mesh) */
  ready?(): boolean;
}

export type Builder = (plan: SitePlan, ctx: SiteCtx) => SiteInstance;

const noiseCache = new Map<number, Noise>();
function nz(seed: number) { let n = noiseCache.get(seed); if (!n) { n = new Noise(seed); noiseCache.set(seed, n); } return n; }

/** Box-projected UVs (for lumpy rocks and organic shapes). */
export function boxUV(g: THREE.BufferGeometry, tile: number) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = -p.getY(i); } else { u = p.getX(i); v = -p.getY(i); }
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** A lumpy boulder (local origin at its centre). */
export function boulderGeo(r: number, seed: number, squash = 0.75, detail = 1): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g = g.index ? g.toNonIndexed() : g;
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = nz(seed);
  // displace shared positions consistently
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + n.n3(x * 1.3 + seed * 0.01, y * 1.3, z * 1.3) * 0.28 + n.n3(x * 3, y * 3, z * 3) * 0.08;
    const flat = y < -0.35 ? 0.6 : 1;
    p.setXYZ(i, x * r * k, y * r * k * squash * flat, z * r * k);
  }
  g.computeVertexNormals();
  boxUV(g, 2.2);
  return g;
}

/** Collects geometry per surface type so footsteps know what they walk on. */
export class SiteBuilder {
  kits = new Map<Surf, Kit>();
  group = new THREE.Group();
  colliders: Collider[] = [];
  items: Interactable[] = [];
  ladders: Ladder[] = [];
  zones: Zone[] = [];
  origin: THREE.Vector3;
  private rockN = 0;

  constructor(public plan: SitePlan, public ctx: SiteCtx, ox = plan.x, oz = plan.z) {
    this.origin = new THREE.Vector3(ox, 0, oz);
    this.group.position.copy(this.origin);
    this.group.name = 'site ' + plan.id;
  }
  kit(s: Surf) { let k = this.kits.get(s); if (!k) { k = new Kit(); this.kits.set(s, k); } return k; }
  get stone() { return this.kit('stone'); }
  get wood() { return this.kit('wood'); }
  get earth() { return this.kit('earth'); }

  rock(material: string, x: number, y: number, z: number, r: number, squash = 0.75, ry = 0, collide = true) {
    const g = boulderGeo(r, hashInts(this.plan.seed, this.rockN++) & 0xffff, squash);
    this.stone.add(material, g, trs(x, y, z, ry), { collide });
  }

  /** World position of a local point. */
  wp(x: number, y: number, z: number) { return new THREE.Vector3(x + this.origin.x, y, z + this.origin.z); }

  item(it: Interactable) { this.items.push(it); return it; }
  zone(kind: Zone['kind'], min: [number, number, number], max: [number, number, number], amount = 1, tag?: string) {
    const z: Zone = { kind, amount, tag, min: this.wp(min[0], min[1], min[2]), max: this.wp(max[0], max[1], max[2]) };
    this.zones.push(z); return z;
  }
  /** A ladder the player can climb (local coordinates; yaw = facing while climbing). */
  ladder(material: string, x: number, z: number, y0: number, y1: number, ry: number, exitTop: [number, number, number], exitBottom: [number, number, number], width = 0.55) {
    this.wood.ladder(material, x, z, y0, y1, ry, width);
    const fx = Math.sin(ry), fz = Math.cos(ry);
    const l: Ladder = {
      id: this.plan.id + ':ladder' + this.ladders.length,
      bottom: this.wp(x + fx * 0.38, y0, z + fz * 0.38), top: this.wp(x + fx * 0.38, y1 - 1.0, z + fz * 0.38),
      exitTop: this.wp(...exitTop), exitBottom: this.wp(...exitBottom), yaw: ry,
    };
    this.ladders.push(l);
    const p = this.ctx.player;
    this.item({
      id: l.id, pos: this.wp(x, (y0 + y1) / 2, z), radius: Math.max(0.8, (y1 - y0) / 2), range: 1.6,
      verb: () => (p.mode === 'climb' ? null : 'Climb'),
      use: () => p.startClimb(l),
    });
    return l;
  }

  finish(update?: SiteInstance['update'], dispose?: () => void): SiteInstance {
    const m = new THREE.Matrix4().makeTranslation(this.origin.x, 0, this.origin.z);
    for (const [surf, k] of this.kits) {
      const b = k.build(this.plan.id + ':' + surf);
      for (const mesh of b.meshes) { mesh.castShadow = true; mesh.receiveShadow = true; }
      this.group.add(b.group);
      if (b.collider) {
        const c = this.ctx.col.make(this.plan.id + ':' + surf, b.collider, m, 'site', surf);
        c.owner = this.plan.id;
        this.ctx.col.add(c); this.colliders.push(c);
      }
    }
    return { plan: this.plan, group: this.group, colliders: this.colliders, items: this.items, ladders: this.ladders, zones: this.zones, update, dispose };
  }
}

/** A swinging/sliding/rotating part that carries its own (moving) collider. */
export function movingPart(ctx: SiteCtx, id: string, kit: Kit, surf: Surf, parent: THREE.Object3D) {
  const b = kit.build(id);
  const holder = new THREE.Group();
  holder.add(b.group);
  parent.add(holder);
  let col: Collider | null = null;
  if (b.collider) {
    col = ctx.col.make(id, b.collider, new THREE.Matrix4(), 'moving', surf, true);
    ctx.col.add(col);
  }
  for (const m of b.meshes) { m.castShadow = true; m.receiveShadow = true; }
  return {
    holder, col,
    sync() {
      holder.updateMatrixWorld(true);
      if (col) ctx.col.setMatrix(col, holder.matrixWorld);
    },
  };
}

export { tileOf };

/** A water sheet over a rect (site-owned water: dynamic, underground or animated). */
export function waterSheet(ox: number, oz: number, minX: number, maxX: number, minZ: number, maxZ: number, res: number,
  level: (x: number, z: number) => number | null, depth = 1.2, flow: [number, number] = [0, 0], tint: [number, number, number] = [1, 1, 1]): THREE.Mesh | null {
  const pos: number[] = [], dep: number[] = [], fl: number[] = [], ti: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let z = minZ; z < maxZ - 1e-6; z += res) for (let x = minX; x < maxX - 1e-6; x += res) {
    const c = [[x, z], [x + res, z], [x, z + res], [x + res, z + res]];
    const lv = c.map(([a, b]) => level(a, b));
    const any = lv.find(v => v !== null);
    if (any === undefined || any === null) continue;
    const base = pos.length / 3;
    c.forEach(([a, b], k) => {
      pos.push(a - ox, lv[k] ?? any, b - oz); dep.push(lv[k] === null ? 0 : depth); fl.push(flow[0], flow[1]); ti.push(...tint); uv.push(a, b);
    });
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(fl, 2));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(ti, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, waterMaterial());
  m.renderOrder = 2;
  return m;
}
