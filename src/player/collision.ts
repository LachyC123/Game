// Capsule-vs-triangle collision over BVH colliders. Colliders keep geometry in their
// own local frame and a world matrix, so precision holds far from the origin and
// moving bodies (animals, rafts) can carry the player.
import * as THREE from 'three';
import { MeshBVH, ExtendedTriangle } from 'three-mesh-bvh';
import type { Surf } from '../render/kit';

export interface Collider {
  id: string;
  bvh: MeshBVH;
  matrix: THREE.Matrix4;
  inv: THREE.Matrix4;
  prev: THREE.Matrix4;
  moving: boolean;
  surf: Surf;
  bounds: THREE.Box3; // world bounds
  localBounds: THREE.Box3;
  enabled: boolean;
  kind: 'terrain' | 'site' | 'moving';
  owner?: unknown;
  /** world-space chunk key for terrain colliders */
  chunk?: string;
}

export interface ContactInfo { collider: Collider; ny: number }

const tmpSeg = new THREE.Line3();
const tmpBox = new THREE.Box3();
const tri = new THREE.Vector3();
const cap = new THREE.Vector3();
const dir = new THREE.Vector3();
const v1 = new THREE.Vector3();

export class CollisionWorld {
  colliders = new Set<Collider>();
  private terrainKeys = new Map<string, Collider>();

  make(id: string, geom: THREE.BufferGeometry, matrix: THREE.Matrix4, kind: Collider['kind'], surf: Surf = 'earth', moving = false): Collider {
    if (!geom.index) {
      // BVH needs an index; build a trivial one
      const n = geom.getAttribute('position').count;
      const idx = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      geom.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    const bvh = new MeshBVH(geom, { targetLeafSize: 12 });
    const localBounds = new THREE.Box3();
    bvh.getBoundingBox(localBounds);
    const c: Collider = { id, bvh, matrix: matrix.clone(), inv: matrix.clone().invert(), prev: matrix.clone(), moving, surf, bounds: localBounds.clone().applyMatrix4(matrix), localBounds, enabled: true, kind };
    return c;
  }
  add(c: Collider) {
    this.colliders.add(c);
    if (c.kind === 'terrain' && c.chunk) this.terrainKeys.set(c.chunk, c);
  }
  remove(c: Collider) {
    this.colliders.delete(c);
    if (c.kind === 'terrain' && c.chunk && this.terrainKeys.get(c.chunk) === c) this.terrainKeys.delete(c.chunk);
  }
  hasTerrain(key: string) { return this.terrainKeys.has(key); }

  /** Update a moving collider's world matrix (keeps the previous one for riders). */
  setMatrix(c: Collider, m: THREE.Matrix4) {
    c.prev.copy(c.matrix);
    c.matrix.copy(m);
    c.inv.copy(m).invert();
    c.bounds.copy(c.localBounds).applyMatrix4(m);
  }

  /**
   * Resolve a vertical capsule (segment + radius) against all colliders.
   * Walkable contacts push straight up so the player does not slide on slopes.
   */
  resolveCapsule(seg: THREE.Line3, radius: number, walkable = 0.62): { ground: ContactInfo | null; ceiling: boolean; wall: boolean } {
    let ground: ContactInfo | null = null;
    let ceiling = false, wall = false;
    const box = new THREE.Box3();
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      box.makeEmpty(); box.expandByPoint(seg.start); box.expandByPoint(seg.end); box.expandByScalar(radius + 0.05);
      for (const c of this.colliders) {
        if (!c.enabled || !c.bounds.intersectsBox(box)) continue;
        tmpSeg.copy(seg).applyMatrix4(c.inv);
        tmpBox.makeEmpty(); tmpBox.expandByPoint(tmpSeg.start); tmpBox.expandByPoint(tmpSeg.end); tmpBox.expandByScalar(radius);
        let changed = false;
        c.bvh.shapecast({
          intersectsBounds: (b: THREE.Box3) => b.intersectsBox(tmpBox),
          intersectsTriangle: (t: ExtendedTriangle) => {
            const dist = t.closestPointToSegment(tmpSeg, tri, cap);
            if (dist < radius) {
              const depth = radius - dist;
              dir.subVectors(cap, tri);
              if (dist < 1e-6) { t.getNormal(dir); } else dir.divideScalar(dist);
              // world-space normal direction (rotation only)
              v1.copy(dir).transformDirection(c.matrix);
              if (v1.y > walkable) {
                const up = Math.min(depth / Math.max(v1.y, 0.3), radius);
                // push straight up in world space
                const lu = new THREE.Vector3(0, up, 0).transformDirection(c.inv).multiplyScalar(up);
                tmpSeg.start.add(lu); tmpSeg.end.add(lu);
                if (!ground || v1.y > ground.ny) ground = { collider: c, ny: v1.y };
              } else {
                if (v1.y < -0.5) ceiling = true; else wall = true;
                // walls never lift the player
                if (v1.y > 0) { v1.y = 0; if (v1.lengthSq() < 1e-6) return false; v1.normalize(); dir.copy(v1).transformDirection(c.inv); }
                tmpSeg.start.addScaledVector(dir, depth);
                tmpSeg.end.addScaledVector(dir, depth);
              }
              changed = true;
            }
            return false;
          },
        });
        if (changed) {
          moved = true;
          tmpSeg.applyMatrix4(c.matrix);
          seg.copy(tmpSeg);
        }
      }
      if (!moved) break;
    }
    return { ground, ceiling, wall };
  }

  /** Probe directly below a point for ground support within maxDist. */
  groundBelow(x: number, y: number, z: number, maxDist: number): { dist: number; collider: Collider; ny: number } | null {
    const ray = new THREE.Ray(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0));
    const hit = this.raycast(ray, maxDist);
    return hit ? { dist: hit.dist, collider: hit.collider, ny: hit.normal.y } : null;
  }

  raycast(ray: THREE.Ray, far: number, filter?: (c: Collider) => boolean): { dist: number; point: THREE.Vector3; normal: THREE.Vector3; collider: Collider } | null {
    let best: { dist: number; point: THREE.Vector3; normal: THREE.Vector3; collider: Collider } | null = null;
    const end = ray.at(far, new THREE.Vector3());
    const box = new THREE.Box3().setFromPoints([ray.origin, end]);
    const lr = new THREE.Ray();
    for (const c of this.colliders) {
      if (!c.enabled || !c.bounds.intersectsBox(box)) continue;
      if (filter && !filter(c)) continue;
      lr.copy(ray).applyMatrix4(c.inv);
      const hit = c.bvh.raycastFirst(lr, THREE.DoubleSide);
      if (!hit) continue;
      const wp = hit.point.clone().applyMatrix4(c.matrix);
      const d = wp.distanceTo(ray.origin);
      if (d > far) continue;
      if (!best || d < best.dist) {
        const n = hit.face ? hit.face.normal.clone().transformDirection(c.matrix) : new THREE.Vector3(0, 1, 0);
        best = { dist: d, point: wp, normal: n, collider: c };
      }
    }
    return best;
  }
}
