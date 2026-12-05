// The hand-drawn map: only ground the father has walked is inked. Water he has
// stood beside is washed in; places he has named are written where they are.
// Nothing he has not seen appears, and nothing points anywhere.
import { trailCell, TRAIL_CELL } from '../save/store';
import type { WorldGen } from '../world/worldgen';
import { Rng } from '../core/rng';

export interface MapInput {
  trail: Set<number>;
  visited: Record<string, { name: string; x: number; z: number; family: string }>;
  marks: { x: number; z: number }[];
  pos: { x: number; z: number; yaw: number };
  world: WorldGen;
}

export function drawMap(cv: HTMLCanvasElement, m: MapInput, scale: number) {
  const W = cv.width, H = cv.height;
  const g = cv.getContext('2d')!;
  // paper
  g.fillStyle = '#d9ceb0'; g.fillRect(0, 0, W, H);
  const r = new Rng(7);
  for (let i = 0; i < 900; i++) { g.fillStyle = r.next() < 0.5 ? 'rgba(120,100,70,0.06)' : 'rgba(255,250,230,0.08)'; g.fillRect(r.int(0, W), r.int(0, H), r.int(1, 3), 1); }
  const cx = m.pos.x, cz = m.pos.z;
  const toPx = (x: number, z: number) => [W / 2 + (x - cx) / scale, H / 2 + (z - cz) / scale] as const;
  const cellPx = TRAIL_CELL / scale;
  // water washes first (sampled only inside walked cells and their neighbours)
  g.fillStyle = 'rgba(96,124,128,0.45)';
  const seen = new Set<number>();
  for (const k of m.trail) {
    const { cx: tx, cz: tz } = trailCell(k);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const kk = (tx + dx) * 100003 + (tz + dz);
      if (seen.has(kk)) continue; seen.add(kk);
      const wx = (tx + dx + 0.5) * TRAIL_CELL, wz = (tz + dz + 0.5) * TRAIL_CELL;
      const w = m.world.staticWater(wx, wz);
      const h = m.world.height(wx, wz);
      if (w && w.level > h) { const [px, py] = toPx(wx, wz); g.fillRect(px - cellPx / 2, py - cellPx / 2, cellPx + 0.5, cellPx + 0.5); }
    }
  }
  // the walked ground: little ink hatches, jittered so it reads drawn, not plotted
  g.strokeStyle = 'rgba(52,40,28,0.75)'; g.lineWidth = Math.max(1, 1.2 / Math.sqrt(scale));
  for (const k of m.trail) {
    const { cx: tx, cz: tz } = trailCell(k);
    const [px, py] = toPx((tx + 0.5) * TRAIL_CELL, (tz + 0.5) * TRAIL_CELL);
    if (px < -10 || py < -10 || px > W + 10 || py > H + 10) continue;
    const jr = new Rng(k);
    g.beginPath();
    const n = scale < 2 ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const ox = jr.range(-cellPx / 2, cellPx / 2), oy = jr.range(-cellPx / 2, cellPx / 2), a = jr.range(0, Math.PI), l = Math.max(1.2, cellPx * 0.35);
      g.moveTo(px + ox - Math.cos(a) * l / 2, py + oy - Math.sin(a) * l / 2); g.lineTo(px + ox + Math.cos(a) * l / 2, py + oy + Math.sin(a) * l / 2);
    }
    g.stroke();
  }
  // named and visited places: a small cross and his own words
  g.font = 'italic 11px Georgia, serif'; g.fillStyle = '#3a2c1d'; g.strokeStyle = '#3a2c1d';
  for (const id in m.visited) {
    const v = m.visited[id];
    const [px, py] = toPx(v.x, v.z);
    if (px < 0 || py < 0 || px > W || py > H) continue;
    g.beginPath(); g.moveTo(px - 3, py - 3); g.lineTo(px + 3, py + 3); g.moveTo(px + 3, py - 3); g.lineTo(px - 3, py + 3); g.stroke();
    if (v.name) g.fillText(v.name, px + 5, py - 4);
  }
  // his own marks
  g.fillStyle = '#7a2e1e';
  for (const mk of m.marks) { const [px, py] = toPx(mk.x, mk.z); g.beginPath(); g.arc(px, py, 2.5, 0, Math.PI * 2); g.fill(); }
  // where he stands
  g.save(); g.translate(W / 2, H / 2); g.rotate(-m.pos.yaw);
  g.fillStyle = '#2a1f15'; g.beginPath(); g.moveTo(0, -6); g.lineTo(3.5, 4); g.lineTo(0, 2); g.lineTo(-3.5, 4); g.closePath(); g.fill();
  g.restore();
  // a hand-ruled border
  g.strokeStyle = 'rgba(60,45,30,0.6)'; g.lineWidth = 1; g.strokeRect(3.5, 3.5, W - 7, H - 7);
}
