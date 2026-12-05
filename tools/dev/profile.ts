// floor profile between two points through a site's cave mesh: npx tsx tools/dev/profile.ts i j x0 z0 x1 z1
import * as THREE from 'three';
import { WorldGen } from '../../src/world/worldgen';
import { planCore } from '../../src/world/planner';
import { buildCaveMesh } from '../../src/world/caveMesh';
const [i, j, x0, z0, x1, z1, y0] = process.argv.slice(2).map(Number);
const w = new WorldGen(1717);
const p = Number.isNaN(i) ? w.sitesNear(0, -150, 30).find(s => s.family === 'riftCave')! : planCore(w, i, j).sites.find(s => s.family === 'sinkhole')!;
const def: any = (p.params as any).cave;
const m = buildCaveMesh(w, def, 0.6);
const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setIndex(new THREE.BufferAttribute(m.index, 1));
const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
const rc = new THREE.Raycaster();
const L = Math.hypot(x1 - x0, z1 - z0);
for (let s = 0; s <= L + 0.01; s += 0.4) {
  const x = x0 + (x1 - x0) * s / L, z = z0 + (z1 - z0) * s / L;
  rc.set(new THREE.Vector3(x, (y0 || 0) + 4, z), new THREE.Vector3(0, -1, 0));
  const hits = rc.intersectObject(mesh).slice(0, 3).map(h => h.point.y.toFixed(2) + (h.face!.normal.y > 0 ? '^' : 'v'));
  const up = new THREE.Raycaster(new THREE.Vector3(x, (y0 || 0) - 3, z), new THREE.Vector3(0, 1, 0)).intersectObject(mesh).slice(0, 2).map(h => h.point.y.toFixed(2) + (h.face!.normal.y > 0 ? '^' : 'v'));
  console.log(s.toFixed(1), 'down', hits.join(' '), '| up from', ((y0||0) - 3).toFixed(1), up.join(' '));
}
// horizontal rays along the path at knee and chest height
for (const hy of [0.3, 0.9, 1.5]) {
  const o = new THREE.Vector3(x0, (y0 || 0) + hy, z0), dir = new THREE.Vector3(x1 - x0, 0, z1 - z0).normalize();
  const hs = new THREE.Raycaster(o, dir, 0, L).intersectObject(mesh).slice(0, 3).map(h => h.distance.toFixed(2) + '@' + h.point.y.toFixed(2) + ' n' + h.face!.normal.toArray().map(v => v.toFixed(1)).join(','));
  console.log('horizontal +' + hy, hs.join(' '));
}
for (let s = 0; s <= L; s += 0.4) { const x = x0 + (x1 - x0) * s / L, z = z0 + (z1 - z0) * s / L; console.log('terrain', s.toFixed(1), w.height(x, z).toFixed(2)); }
