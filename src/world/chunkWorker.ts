/// <reference lib="webworker" />
import { WorldGen } from './worldgen';
import { buildChunk, buildFar } from './chunkData';
import { buildCaveMesh } from './caveMesh';

let world: WorldGen | null = null;

self.onmessage = (ev: MessageEvent) => {
  const m = ev.data;
  if (m.type === 'init') { world = new WorldGen(m.seed); return; }
  if (!world) return;
  if (m.type === 'chunk') {
    const d = buildChunk(world, m.cx, m.cz, m.lod, m.veg);
    const t = d.terrain;
    const transfer: Transferable[] = [t.pos.buffer, t.nrm.buffer, t.w0.buffer, t.w1.buffer, t.col.buffer, t.uv.buffer, t.hh.buffer, t.index.buffer];
    if (d.collide) transfer.push(d.collide.pos.buffer, d.collide.index.buffer);
    if (d.water) transfer.push(d.water.pos.buffer, d.water.depth.buffer, d.water.flow.buffer, d.water.tint.buffer, d.water.uv.buffer, d.water.index.buffer);
    if (d.veg) transfer.push(d.veg.off.buffer, d.veg.spr.buffer);
    if (d.trunks) transfer.push(d.trunks.buffer);
    (self as unknown as Worker).postMessage({ type: 'chunk', id: m.id, data: d }, transfer);
  } else if (m.type === 'cave') {
    const plan = world.sitesNear(m.x, m.z, 5).find(p => p.id === m.site);
    const def = plan?.params.cave;
    if (!def) { (self as unknown as Worker).postMessage({ type: 'cave', id: m.id, data: null }); return; }
    const c = buildCaveMesh(world, def, m.cell ?? 0.6);
    (self as unknown as Worker).postMessage({ type: 'cave', id: m.id, data: c }, [c.pos.buffer, c.nrm.buffer, c.col.buffer, c.uv.buffer, c.index.buffer]);
  } else if (m.type === 'far') {
    const f = buildFar(world, m.cx, m.cz, m.step, m.cells, m.hole);
    const t = f.terrain;
    (self as unknown as Worker).postMessage({ type: 'far', id: m.id, data: f, cx: m.cx, cz: m.cz }, [t.pos.buffer, t.nrm.buffer, t.w0.buffer, t.w1.buffer, t.col.buffer, t.uv.buffer, t.hh.buffer, t.index.buffer]);
  }
};
