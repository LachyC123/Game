import * as THREE from 'three';
import { CHUNK, ChunkData, MeshArrays } from './chunkData';
import { terrainMaterial, waterMaterial, mat } from '../render/materials';
import { makeSpriteMesh } from '../render/sprites';
import { CollisionWorld, Collider } from '../player/collision';
import type { CaveMesh } from './caveMesh';

interface ChunkRec {
  key: string; cx: number; cz: number; lod: number; wantLod: number;
  group: THREE.Group | null; collider: Collider | null; pending: boolean; lastUsed: number;
}

export interface StreamSettings { nearRadius: number; lod1: number; lod2: number; radius: number; veg: number; shadows: boolean }

function terrainGeometry(t: MeshArrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(t.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(t.nrm, 3));
  g.setAttribute('aW0', new THREE.BufferAttribute(t.w0, 3));
  g.setAttribute('aW1', new THREE.BufferAttribute(t.w1, 3));
  g.setAttribute('color', new THREE.BufferAttribute(t.col, 3));
  g.setAttribute('aUv', new THREE.BufferAttribute(t.uv, 2));
  g.setAttribute('aH', new THREE.BufferAttribute(t.hh, 1));
  g.setIndex(new THREE.BufferAttribute(t.index, 1));
  g.computeBoundingSphere();
  return g;
}

let trunkGeo: THREE.BufferGeometry | null = null;
function trunkGeometry() {
  if (!trunkGeo) {
    trunkGeo = new THREE.CylinderGeometry(0.75, 1, 1, 6, 1, true);
    trunkGeo.translate(0, 0.5, 0);
    const uv = trunkGeo.getAttribute('uv') as THREE.BufferAttribute, p = trunkGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), -p.getY(i) * 6);
  }
  return trunkGeo;
}

export class Streamer {
  chunks = new Map<string, ChunkRec>();
  private workers: Worker[] = [];
  private busy: number[] = [];
  private queue: { key: string; lod: number; pri: number }[] = [];
  private inflight = new Map<number, { key: string; lod: number }>();
  private nextId = 1;
  root = new THREE.Group();
  far: THREE.Mesh | null = null;
  private farCenter = { x: 1e9, z: 1e9 };
  private farPending = false;
  private frame = 0;
  ready = false;
  onChunkReady?: (cx: number, cz: number, lod: number) => void;

  constructor(private seed: number, private col: CollisionWorld, public settings: StreamSettings, nWorkers = 3) {
    this.root.name = 'terrain';
    for (let i = 0; i < nWorkers; i++) {
      const wk = new Worker(new URL('./chunkWorker.ts', import.meta.url), { type: 'module' });
      wk.postMessage({ type: 'init', seed });
      wk.onmessage = (ev) => this.onMessage(i, ev.data);
      this.workers.push(wk); this.busy.push(0);
    }
  }

  key(cx: number, cz: number) { return cx + ',' + cz; }

  private caveCbs = new Map<number, (d: CaveMesh | null) => void>();
  /** Mesh a site's cave in a worker. */
  requestCave(site: string, x: number, z: number, cell = 0.6): Promise<CaveMesh | null> {
    return new Promise((res) => {
      const id = this.nextId++;
      const wi = this.busy.indexOf(Math.min(...this.busy));
      this.busy[wi]++;
      this.caveCbs.set(id, res);
      this.workers[wi].postMessage({ type: 'cave', id, site, x, z, cell });
    });
  }

  private lodFor(d: number) {
    const s = this.settings;
    return d <= s.nearRadius ? 0 : d <= s.lod1 ? 1 : d <= s.lod2 ? 2 : 3;
  }

  update(px: number, pz: number) {
    this.frame++;
    const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
    const R = this.settings.radius;
    const want = new Set<string>();
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dz));
      if (d > R) continue;
      const cx = pcx + dx, cz = pcz + dz, k = this.key(cx, cz);
      want.add(k);
      const lod = this.lodFor(d);
      let rec = this.chunks.get(k);
      if (!rec) { rec = { key: k, cx, cz, lod: -1, wantLod: lod, group: null, collider: null, pending: false, lastUsed: this.frame }; this.chunks.set(k, rec); }
      rec.wantLod = lod; rec.lastUsed = this.frame;
      if (rec.lod !== lod && !rec.pending) {
        rec.pending = true;
        // collision and visible near paths first
        this.queue.push({ key: k, lod, pri: d * 10 + lod * 3 + (rec.lod < 0 ? 0 : 5) });
      }
    }
    // evict beyond radius (bounded)
    for (const [k, rec] of this.chunks) {
      if (!want.has(k) && !rec.pending) this.dispose(rec);
    }
    this.queue.sort((a, b) => a.pri - b.pri);
    this.pump();
    // far field
    const fx = Math.round(px / 256) * 256, fz = Math.round(pz / 256) * 256;
    if (!this.farPending && (Math.abs(fx - this.farCenter.x) > 255 || Math.abs(fz - this.farCenter.z) > 255)) {
      this.farPending = true;
      const id = this.nextId++;
      const wi = this.busy.indexOf(Math.min(...this.busy));
      this.busy[wi]++;
      this.inflight.set(id, { key: 'far', lod: 9 });
      this.workers[wi].postMessage({ type: 'far', id, cx: fx, cz: fz, step: 48, cells: 110, hole: (R - 1) * CHUNK });
    }
    this.ready = this.isReadyAround(px, pz);
  }

  isReadyAround(px: number, pz: number) {
    const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const r = this.chunks.get(this.key(pcx + dx, pcz + dz));
      if (!r || r.lod !== 0) return false;
    }
    return true;
  }

  private pump() {
    while (this.queue.length) {
      let wi = -1, best = 1e9;
      for (let i = 0; i < this.busy.length; i++) if (this.busy[i] < 2 && this.busy[i] < best) { best = this.busy[i]; wi = i; }
      if (wi < 0) break;
      const job = this.queue.shift()!;
      const rec = this.chunks.get(job.key);
      if (!rec) continue;
      if (rec.wantLod !== job.lod) { rec.pending = false; continue; }
      const id = this.nextId++;
      this.inflight.set(id, { key: job.key, lod: job.lod });
      this.busy[wi]++;
      this.workers[wi].postMessage({ type: 'chunk', id, cx: rec.cx, cz: rec.cz, lod: job.lod, veg: this.settings.veg });
    }
  }

  private onMessage(wi: number, m: any) {
    this.busy[wi]--;
    const job = this.inflight.get(m.id);
    this.inflight.delete(m.id);
    if (m.type === 'cave') { const cb = this.caveCbs.get(m.id); this.caveCbs.delete(m.id); cb?.(m.data); this.pump(); return; }
    if (m.type === 'far') { this.farPending = false; this.setFar(m.data, m.cx, m.cz); this.pump(); return; }
    if (!job) return;
    const rec = this.chunks.get(job.key);
    if (!rec) { this.pump(); return; }
    rec.pending = false;
    this.install(rec, m.data as ChunkData);
    if (rec.wantLod !== rec.lod) { rec.pending = true; this.queue.push({ key: rec.key, lod: rec.wantLod, pri: 5 }); }
    this.pump();
  }

  private setFar(f: { terrain: MeshArrays; ox: number; oz: number }, cx: number, cz: number) {
    if (this.far) { this.root.remove(this.far); this.far.geometry.dispose(); }
    const m = new THREE.Mesh(terrainGeometry(f.terrain), terrainMaterial());
    m.position.set(f.ox, 0, f.oz);
    m.name = 'far';
    this.far = m;
    this.farCenter = { x: cx, z: cz };
    this.root.add(m);
  }

  private install(rec: ChunkRec, d: ChunkData) {
    const old = rec.group, oldCol = rec.collider;
    const g = new THREE.Group();
    g.position.set(d.cx * CHUNK, 0, d.cz * CHUNK);
    g.name = 'chunk ' + rec.key;
    const tm = new THREE.Mesh(terrainGeometry(d.terrain), terrainMaterial());
    tm.receiveShadow = true; tm.castShadow = d.lod === 0 && this.settings.shadows;
    g.add(tm);
    if (d.water) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.BufferAttribute(d.water.pos, 3));
      wg.setAttribute('aDepth', new THREE.BufferAttribute(d.water.depth, 1));
      wg.setAttribute('aFlow', new THREE.BufferAttribute(d.water.flow, 2));
      wg.setAttribute('aTint', new THREE.BufferAttribute(d.water.tint, 3));
      wg.setAttribute('aUv', new THREE.BufferAttribute(d.water.uv, 2));
      wg.setIndex(new THREE.BufferAttribute(d.water.index, 1));
      wg.computeBoundingSphere();
      const wm = new THREE.Mesh(wg, waterMaterial());
      wm.renderOrder = 2;
      g.add(wm);
    }
    if (d.veg) {
      const sm = makeSpriteMesh(d.veg.off, d.veg.spr);
      sm.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(32, (d.minY + d.maxY) / 2, 32), 60 + (d.maxY - d.minY));
      sm.frustumCulled = true;
      g.add(sm);
    }
    if (d.trunks) {
      const n = d.trunks.length / 6;
      const im = new THREE.InstancedMesh(trunkGeometry(), mat('bark'), n);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < n; i++) {
        const t = d.trunks.subarray(i * 6, i * 6 + 6);
        const lean = (t[0] * 13.1 + t[2] * 7.7) % 0.12 - 0.06;
        m4.compose(new THREE.Vector3(t[0], t[1] - 0.3, t[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, 0, lean * 0.7)), new THREE.Vector3(t[4], t[3] * (t[5] === 0 ? 0.92 : 0.7), t[4]));
        im.setMatrixAt(i, m4);
      }
      im.castShadow = this.settings.shadows; im.receiveShadow = true;
      g.add(im);
    }
    this.root.add(g);
    rec.group = g; rec.lod = d.lod;
    rec.collider = null;
    if (d.collide && d.collide.index.length) {
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.BufferAttribute(d.collide.pos, 3));
      cg.setIndex(new THREE.BufferAttribute(d.collide.index, 1));
      const c = this.col.make('terrain ' + rec.key, cg, new THREE.Matrix4().makeTranslation(d.cx * CHUNK, 0, d.cz * CHUNK), 'terrain', 'grass');
      c.chunk = rec.key;
      this.col.add(c);
      rec.collider = c;
    }
    if (old) { this.root.remove(old); disposeGroup(old); }
    if (oldCol) this.col.remove(oldCol);
    this.onChunkReady?.(d.cx, d.cz, d.lod);
  }

  private dispose(rec: ChunkRec) {
    if (rec.group) { this.root.remove(rec.group); disposeGroup(rec.group); }
    if (rec.collider) this.col.remove(rec.collider);
    this.chunks.delete(rec.key);
  }

  hasCollisionAt(x: number, z: number) {
    const r = this.chunks.get(this.key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)));
    return !!r && r.lod === 0 && !!r.collider;
  }

  stats() {
    let n = 0, l0 = 0; for (const r of this.chunks.values()) { if (r.group) n++; if (r.lod === 0) l0++; }
    return { chunks: n, lod0: l0, queue: this.queue.length, inflight: this.inflight.size };
  }

  reset() { for (const r of [...this.chunks.values()]) if (!r.pending) this.dispose(r); }
}

export function disposeGroup(g: THREE.Object3D) {
  g.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.geometry && m.geometry !== trunkGeo && !(m.geometry as any).__shared) m.geometry.dispose();
  });
}
