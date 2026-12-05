// Offline sampler: plans thousands of district addresses (no rendering) and
// reports what the generator actually produces. It separates three things that are
// easy to blur together:
//   - families (the rules that exist),
//   - signatures (what the place asks of you: topology, verbs, relation to the land),
//   - layouts (the coarse geometry: counts, kinds, sizes bucketed so near-identical
//     places count as duplicates).
// The number of possible seeds is NOT reported as a number of places.
//
// Usage: npx tsx tools/sample-sites.ts [districts=3000] [seed=1717]
import { WorldGen, GENERATOR_VERSION, MAX_SITE_RADIUS } from '../src/world/worldgen';
import { planCore, DISTRICT } from '../src/world/planner';
import { Rng } from '../src/core/rng';
import { BUILDERS } from '../src/sites/registry';
import type { SitePlan } from '../src/world/types';
import { searchersIn } from '../src/world/searchers';

const N = +(process.argv[2] ?? 3000);
const seed = +(process.argv[3] ?? 1717);
const w = new WorldGen(seed);
const rng = new Rng(99);

const b = (v: number, step: number) => Math.round(v / step) * step;
/** Coarse geometric fingerprint: two plans with the same value would feel like the same place. */
function layout(p: SitePlan): string {
  const P = p.params as any;
  const s = p.sig;
  const base = `${s.family}|${s.topology}|${s.silhouette}|${s.relation.replace(/\d+m/, m => b(parseInt(m), 40) + 'm')}`;
  switch (p.family) {
    case 'cairn': return base + `|${P.kind}|h${b(P.h, 2)}`;
    case 'shepherdHut': return base + `|${b(P.hw, 0.5)}x${b(P.hd, 0.5)}|pen${+P.pen}|lean${+P.lean}|${P.roof}|${P.stone}|hearth${+P.hearth}|bunk${+P.bunk}`;
    case 'hamlet': return base + `|n${P.houses.length}|two${P.houses.filter((h: any) => h.two).length}|lived${P.houses.filter((h: any) => h.lived).length}|well${+P.well}|lines${P.lines}|${P.motif?.roof}|${P.motif?.plaster}`;
    case 'cranePool': return base + `|R${b(P.R, 3)}|c${P.cranes}|post${+P.post}`;
    case 'ferryPost': return base + `|w${b(P.halfW * 2, 4)}|hut${+P.hut}`;
    case 'millHouse': return base + `|${P.roof}|${P.plaster}|${P.stone}`;
    case 'walker': return base + `|huts${P.huts}|${P.species}|L${b(Math.hypot(P.pts[0].x - P.pts[P.pts.length - 1].x, P.pts[0].z - P.pts[P.pts.length - 1].z), 40)}`;
    case 'drownedLane': return base + `|n${P.houses.length}|roofs${P.houses.filter((h: any) => h.roof).length}|bath${P.bathAt}|tav${P.tavern}`;
    case 'sinkhole': return base + `|${P.style}|d${b(P.depth, 4)}|garden${+P.garden}|pool${+P.pool}`;
    case 'ribs': return base + `|n${P.pts.length}|span${b(P.span, 2)}|${P.bone}`;
    case 'balconies': return base + `|${P.style}|depth${b(P.depth, 3)}|half${b(P.half, 2)}`;
    case 'windOrgan': return base + `|pipes${P.pipes.length}|base${P.base}`;
    case 'quarry': return base + `|benches${P.benches}|w${b(P.width, 3)}|winch${+P.winch}`;
    case 'footbridge': return base + `|${P.arch ? 'arch' : 'timber'}|L${b(Math.hypot(P.A.x - P.B.x, P.A.z - P.B.z), 6)}|${P.stone}`;
    default: return base;
  }
}

const t0 = performance.now();
const famCount = new Map<string, number>();
const sigs = new Map<string, number>();
const layouts = new Map<string, number>();
const fallbacks = new Map<string, number>();
const failures = new Map<string, number>();
const provinces = new Map<string, number>();
let sites = 0, empty = 0, unbuilt = 0;
let searchers = 0; const looks = new Set<string>(), lines = new Set<string>(), poses = new Map<string, number>();
const seen = new Set<string>();
for (let n = 0; n < N; n++) {
  // addresses spread over a wide square (±120 districts = ±48 km), never the hand-made Reach
  let i = 0, j = 0;
  do { i = rng.int(-120, 120); j = rng.int(-120, 120); } while (Math.hypot(i, j) < 3 || seen.has(i + ',' + j));
  seen.add(i + ',' + j);
  const d = planCore(w, i, j);
  provinces.set(d.province.type.id, (provinces.get(d.province.type.id) ?? 0) + 1);
  if (!d.sites.length) empty++;
  for (const s of searchersIn(w, i, j)) {
    searchers++; lines.add(s.line); poses.set(s.pose, (poses.get(s.pose) ?? 0) + 1);
    const L = s.look; looks.add([L.coat, L.hat, L.hatCol, +L.staff, +L.lantern, +L.pack, L.skin, L.hair].join('|'));
  }
  for (const f of d.failures) { const reason = f.replace(/^.*?: /, '').replace(/[\d.]+/g, '#'); const fam = f.split('@')[0]; const k = fam + ': ' + reason; failures.set(k, (failures.get(k) ?? 0) + 1); }
  for (const p of d.sites) {
    sites++;
    if (p.radius > MAX_SITE_RADIUS) throw new Error(`${p.id} radius ${p.radius} exceeds MAX_SITE_RADIUS`);
    famCount.set(p.family, (famCount.get(p.family) ?? 0) + 1);
    if (!BUILDERS[p.family]) unbuilt++;
    const s = p.sig;
    const sk = `${s.family}|${s.topology}|${[...s.access].sort().join('+')}|${s.relation.replace(/\d+m/, 'Nm')}`;
    sigs.set(sk, (sigs.get(sk) ?? 0) + 1);
    const lk = layout(p);
    layouts.set(lk, (layouts.get(lk) ?? 0) + 1);
    for (const note of p.notes ?? []) if (note.startsWith('fallback')) fallbacks.set(note, (fallbacks.get(note) ?? 0) + 1);
  }
}
const ms = performance.now() - t0;
const dupLayouts = [...layouts.values()].filter(v => v > 1).reduce((a, v) => a + v - 1, 0);
const pct = (a: number, bb: number) => (100 * a / Math.max(1, bb)).toFixed(1) + '%';
console.log(`Generator v${GENERATOR_VERSION}, seed ${seed}: ${N} district addresses (${DISTRICT} m squares), ${(ms / 1000).toFixed(1)} s`);
console.log(`Places planned: ${sites} (${(sites / N).toFixed(2)} per district); districts with none: ${empty}; families without a builder: ${unbuilt}`);
console.log(`\nProvinces sampled:`); for (const [k, v] of [...provinces].sort((a, c) => c[1] - a[1])) console.log(`  ${k.padEnd(14)} ${v}`);
console.log(`\nFamilies (rules that produced places):`);
for (const [k, v] of [...famCount].sort((a, c) => c[1] - a[1])) console.log(`  ${k.padEnd(14)} ${String(v).padStart(5)}  ${pct(v, sites)}`);
console.log(`\nDistinct signatures (topology + verbs + relation): ${sigs.size}`);
console.log(`Distinct coarse layouts: ${layouts.size} of ${sites} places; ${dupLayouts} places (${pct(dupLayouts, sites)}) repeat an earlier layout exactly at this coarseness`);
{
  const per = new Map<string, number>();
  for (const k of layouts.keys()) { const f = k.split('|')[0]; per.set(f, (per.get(f) ?? 0) + 1); }
  console.log(`Distinct layouts per family (layouts / places):`);
  for (const [k, v] of [...famCount].sort((a, c) => c[1] - a[1])) console.log(`  ${k.padEnd(14)} ${String(per.get(k) ?? 0).padStart(5)} / ${v}`);
}
const top = [...layouts].sort((a, c) => c[1] - a[1]).slice(0, 8);
console.log(`Most repeated layouts:`); for (const [k, v] of top) console.log(`  ${v}×  ${k}`);
console.log(`\nOther searchers (people who can join you): ${searchers} in ${N} districts (${(searchers / N).toFixed(2)} per district, about one every ${(N * 0.16 / Math.max(1, searchers)).toFixed(2)} km²)`);
console.log(`  distinct looks: ${looks.size}; distinct opening lines: ${lines.size}; poses: ${[...poses].map(([k, v]) => k + ' ' + v).join(', ')}`);
console.log(`\nFallbacks used (a planned family that did not fit became a cairn): ${[...fallbacks.values()].reduce((a, v) => a + v, 0)}`);
for (const [k, v] of [...fallbacks].sort((a, c) => c[1] - a[1]).slice(0, 8)) console.log(`  ${v}×  ${k}`);
console.log(`\nMost common recorded failures (combination rejected, then retried or replaced):`);
for (const [k, v] of [...failures].sort((a, c) => c[1] - a[1]).slice(0, 12)) console.log(`  ${v}×  ${k}`);
