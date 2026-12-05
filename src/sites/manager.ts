// Loads site builders around the player and unloads them when far away. Builders
// are looked up by family; a plan whose family has no builder is reported, never
// silently dropped.
import type { SitePlan } from '../world/types';
import { SiteCtx, SiteInstance, Builder } from './core';
import { disposeGroup } from '../world/streamer';
import * as THREE from 'three';

export class SiteManager {
  loaded = new Map<string, SiteInstance>();
  root = new THREE.Group();
  missing = new Set<string>();
  private timer = 0;
  private queue: SitePlan[] = [];

  constructor(private ctx: SiteCtx, private builders: Record<string, Builder>) { this.root.name = 'sites'; }

  update(dt: number, time: number, eye: THREE.Vector3, force = false) {
    this.timer -= dt;
    if (this.timer <= 0 || force) {
      this.timer = 0.6;
      const near = this.ctx.w.sitesNear(eye.x, eye.z, 1500);
      const want = new Set<string>();
      for (const p of near) {
        const d = Math.hypot(p.x - eye.x, p.z - eye.z) - p.radius;
        if (d < p.loadRadius) want.add(p.id);
        if (d < p.loadRadius && !this.loaded.has(p.id) && !this.queue.includes(p)) this.queue.push(p);
      }
      for (const [id, inst] of this.loaded) {
        const d = Math.hypot(inst.plan.x - eye.x, inst.plan.z - eye.z) - inst.plan.radius;
        if (!want.has(id) && d > inst.plan.loadRadius * 1.15) this.unload(id);
      }
      this.queue.sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z));
    }
    // build at most one site per frame unless forced (keeps frames smooth)
    let n = force ? 99 : 1;
    while (n-- > 0 && this.queue.length) this.load(this.queue.shift()!);
    for (const s of this.loaded.values()) s.update?.(dt, time, eye);
  }

  load(p: SitePlan) {
    if (this.loaded.has(p.id)) return;
    const b = this.builders[p.family];
    if (!b) { this.missing.add(p.family); return; }
    let inst: SiteInstance;
    try { inst = b(p, this.ctx); } catch (e) { console.error('site build failed', p.id, e); this.missing.add(p.family + ' (error)'); return; }
    this.loaded.set(p.id, inst);
    this.root.add(inst.group);
    for (const i of inst.items) this.ctx.inter.add(i);
    for (const z of inst.zones) this.ctx.inter.zones.add(z);
    for (const l of inst.ladders) this.ctx.inter.ladders.add(l);
  }

  unload(id: string) {
    const inst = this.loaded.get(id); if (!inst) return;
    this.loaded.delete(id);
    this.root.remove(inst.group);
    for (const c of inst.colliders) this.ctx.col.remove(c);
    for (const i of inst.items) this.ctx.inter.remove(i);
    for (const z of inst.zones) this.ctx.inter.zones.delete(z);
    for (const l of inst.ladders) this.ctx.inter.ladders.delete(l);
    inst.dispose?.();
    disposeGroup(inst.group);
  }

  /** Are all sites that should exist around (x,z) built (so the player never stands on missing ground)? */
  readyAround(x: number, z: number) {
    for (const p of this.ctx.w.sitesNear(x, z, 60)) {
      const inst = this.loaded.get(p.id);
      if (!inst && this.builders[p.family]) return false;
      // a cave's mesh is built off the main thread: until it exists, nobody may stand over it
      if (inst?.ready && !inst.ready() && p.underground?.some(u => x >= u.minX && x <= u.maxX && z >= u.minZ && z <= u.maxZ)) return false;
    }
    return true;
  }
}
