import * as THREE from 'three';

export interface Interactable {
  id: string;
  pos: THREE.Vector3; // world position (owners update it if it moves)
  radius: number;
  range?: number;
  /** verb to show when in range and looked at; null = nothing to do right now */
  verb(): string | null;
  use(): void;
}

export interface Ladder { id: string; bottom: THREE.Vector3; top: THREE.Vector3; exitTop: THREE.Vector3; exitBottom: THREE.Vector3; yaw: number }
export interface Seat { pos: THREE.Vector3; yaw: number }
export interface Zone { min: THREE.Vector3; max: THREE.Vector3; kind: 'squeeze' | 'enclosed' | 'resonant'; amount: number; tag?: string }

export function zoneHas(z: Zone, p: THREE.Vector3) {
  return p.x >= z.min.x && p.x <= z.max.x && p.y >= z.min.y && p.y <= z.max.y && p.z >= z.min.z && p.z <= z.max.z;
}

export class InteractionSet {
  items = new Set<Interactable>();
  zones = new Set<Zone>();
  ladders = new Set<Ladder>();
  add(i: Interactable) { this.items.add(i); return i; }
  remove(i: Interactable) { this.items.delete(i); }

  /** Pick the interactable the player is looking at. */
  focus(eye: THREE.Vector3, dir: THREE.Vector3, blocked: (dist: number) => number): Interactable | null {
    let best: Interactable | null = null, bestT = Infinity;
    const tmp = new THREE.Vector3();
    for (const it of this.items) {
      const range = it.range ?? 2.6;
      tmp.subVectors(it.pos, eye);
      const t = tmp.dot(dir);
      if (t < 0 || t > range + it.radius) continue;
      const perp = Math.sqrt(Math.max(0, tmp.lengthSq() - t * t));
      if (perp > it.radius) continue;
      if (tmp.length() > range + it.radius) continue;
      if (t < bestT) {
        if (it.verb() === null) continue;
        bestT = t; best = it;
      }
    }
    if (best) {
      const wall = blocked(bestT + best.radius);
      if (wall < Math.max(0, bestT - best.radius - 0.15)) return null;
    }
    return best;
  }
}
