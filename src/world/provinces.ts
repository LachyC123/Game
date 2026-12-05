// Province = large region with a stable climate, relief character, palette and
// a weighting over discovery families. Data-driven: add a new entry to PROVINCE_TYPES
// and give it families; nothing in the streamer needs to change.
import { Noise, hashInts, hash01 } from '../core/rng';
import { smoothstep, clamp } from '../core/math';

export const PROVINCE_SIZE = 2400;

export type RGB = [number, number, number];

export interface ProvinceType {
  id: string;
  label: string; // developer-facing only
  base: number; // base elevation
  hillAmp: number; hillScale: number;
  ridgeAmp: number; ridgeScale: number;
  terrace: number; // >0 quantises relief into steps of this height (basalt)
  basinAmp: number; // negative blobs (salt basins)
  wetness: number; // marsh pools
  grassTint: RGB; drygrassTint: RGB; rockTint: RGB; mudTint: RGB;
  rockiness: number; // how readily slopes show rock
  sky: { zenith: RGB; horizon: RGB; haze: RGB };
  veg: { reeds: number; sedge: number; gorse: number; flowers: number; heather: number; birch: number; pine: number; thorn: number; grass: number };
  families: Record<string, number>; // site family -> weight
  stone: string[]; // stone materials used by structures here
  windiness: number;
}

export const PROVINCE_TYPES: Record<string, ProvinceType> = {
  reach: {
    id: 'reach', label: 'Bellwater Reach (ochre river marsh)', base: 2, hillAmp: 7, hillScale: 1 / 320, ridgeAmp: 3, ridgeScale: 1 / 500, terrace: 0, basinAmp: 0, wetness: 0.6,
    grassTint: [1.0, 1.0, 0.95], drygrassTint: [1.04, 0.98, 0.88], rockTint: [1, 0.96, 0.88], mudTint: [1, 1, 1], rockiness: 0.6,
    sky: { zenith: [0.33, 0.56, 0.72], horizon: [0.78, 0.84, 0.82], haze: [0.74, 0.79, 0.74] },
    veg: { reeds: 1, sedge: 1, gorse: 0.8, flowers: 0.8, heather: 0.2, birch: 0.35, pine: 0, thorn: 0.1, grass: 1 },
    families: { hamlet: 2, cranePool: 3, ferryPost: 2, shepherdHut: 2, sinkhole: 1, ribs: 0.5, cairn: 1, drownedLane: 0.6, walker: 0.6, millHouse: 1.4 },
    stone: ['ochreStone'], windiness: 1,
  },
  ochreMarsh: {
    id: 'ochreMarsh', label: 'Ochre marsh lowland', base: 3, hillAmp: 9, hillScale: 1 / 300, ridgeAmp: 4, ridgeScale: 1 / 600, terrace: 0, basinAmp: 0, wetness: 0.7,
    grassTint: [1.02, 1.0, 0.92], drygrassTint: [1.06, 0.98, 0.84], rockTint: [1, 0.95, 0.86], mudTint: [1, 1, 1], rockiness: 0.6,
    sky: { zenith: [0.34, 0.55, 0.7], horizon: [0.8, 0.84, 0.8], haze: [0.76, 0.79, 0.72] },
    veg: { reeds: 1.1, sedge: 1, gorse: 0.6, flowers: 0.7, heather: 0.1, birch: 0.3, pine: 0, thorn: 0.2, grass: 1 },
    families: { hamlet: 2, cranePool: 3, ferryPost: 2, shepherdHut: 1, drownedLane: 1.2, walker: 1.4, millHouse: 1.5, cairn: 0.6, ribs: 0.3 },
    stone: ['ochreStone'], windiness: 1,
  },
  birchMoor: {
    id: 'birchMoor', label: 'Birch moor with granite tors', base: 24, hillAmp: 26, hillScale: 1 / 480, ridgeAmp: 10, ridgeScale: 1 / 260, terrace: 0, basinAmp: 0, wetness: 0.25,
    grassTint: [0.9, 1.0, 0.92], drygrassTint: [0.96, 0.9, 0.86], rockTint: [0.92, 0.93, 0.98], mudTint: [0.95, 0.95, 1], rockiness: 0.8,
    sky: { zenith: [0.36, 0.52, 0.68], horizon: [0.78, 0.82, 0.86], haze: [0.72, 0.76, 0.8] },
    veg: { reeds: 0.2, sedge: 0.6, gorse: 0.3, flowers: 0.5, heather: 1.2, birch: 1.3, pine: 0.2, thorn: 0.2, grass: 1 },
    families: { shepherdHut: 2, cairn: 2, sinkhole: 1.5, balconies: 1.2, hamlet: 1, windOrgan: 1.5, quarry: 0.35, walker: 0.8, millHouse: 1 },
    stone: ['greyGranite', 'blueVein'], windiness: 1.3,
  },
  basaltSteps: {
    id: 'basaltSteps', label: 'Basalt steps and ravines', base: 38, hillAmp: 22, hillScale: 1 / 420, ridgeAmp: 34, ridgeScale: 1 / 700, terrace: 7, basinAmp: 0, wetness: 0.15,
    grassTint: [0.86, 0.94, 0.86], drygrassTint: [0.9, 0.88, 0.82], rockTint: [0.6, 0.62, 0.7], mudTint: [0.8, 0.8, 0.85], rockiness: 1.3,
    sky: { zenith: [0.3, 0.46, 0.64], horizon: [0.74, 0.78, 0.82], haze: [0.66, 0.7, 0.76] },
    veg: { reeds: 0.1, sedge: 0.5, gorse: 0.2, flowers: 0.3, heather: 0.4, birch: 0.2, pine: 1.0, thorn: 0.1, grass: 0.8 },
    families: { balconies: 2.5, sinkhole: 2.5, cairn: 1.2, shepherdHut: 1, quarry: 0.3, windOrgan: 0.8, ribs: 0.4 },
    stone: ['basalt'], windiness: 1.4,
  },
  saltFlats: {
    id: 'saltFlats', label: 'Salt basins and drowned lanes', base: 0.5, hillAmp: 5, hillScale: 1 / 260, ridgeAmp: 2, ridgeScale: 1 / 400, terrace: 0, basinAmp: 5, wetness: 0.4,
    grassTint: [1.04, 1.0, 0.9], drygrassTint: [1.1, 1.02, 0.9], rockTint: [1.1, 1.06, 1.02], mudTint: [1.15, 1.1, 1.08], rockiness: 0.4,
    sky: { zenith: [0.36, 0.58, 0.76], horizon: [0.86, 0.88, 0.86], haze: [0.84, 0.84, 0.8] },
    veg: { reeds: 0.6, sedge: 0.7, gorse: 0.2, flowers: 0.4, heather: 0, birch: 0.05, pine: 0, thorn: 0.4, grass: 0.6 },
    families: { drownedLane: 3, ferryPost: 1.5, hamlet: 1.5, cranePool: 1.2, walker: 1.2, ribs: 1.5, cairn: 0.5 },
    stone: ['whiteLime', 'blueVein'], windiness: 1.2,
  },
  chalkDowns: {
    id: 'chalkDowns', label: 'Chalk downs with buried bones', base: 16, hillAmp: 34, hillScale: 1 / 650, ridgeAmp: 6, ridgeScale: 1 / 300, terrace: 0, basinAmp: 0, wetness: 0.1,
    grassTint: [0.92, 1.02, 0.86], drygrassTint: [1.0, 0.98, 0.84], rockTint: [1.25, 1.22, 1.15], mudTint: [1.1, 1.05, 1.0], rockiness: 0.7,
    sky: { zenith: [0.34, 0.55, 0.74], horizon: [0.82, 0.86, 0.86], haze: [0.78, 0.8, 0.8] },
    veg: { reeds: 0.1, sedge: 0.4, gorse: 0.7, flowers: 1.1, heather: 0.2, birch: 0.2, pine: 0, thorn: 1.0, grass: 1.2 },
    families: { ribs: 3, windOrgan: 2, quarry: 0.5, cairn: 1.2, shepherdHut: 1.2, hamlet: 1, balconies: 0.5, walker: 0.6 },
    stone: ['blueVein', 'whiteLime'], windiness: 1.5,
  },
};

const RANDOM_TYPES = ['ochreMarsh', 'birchMoor', 'basaltSteps', 'saltFlats', 'chalkDowns'];

export interface ProvinceCell { i: number; j: number; cx: number; cz: number; type: ProvinceType }
export interface ProvinceBlend { cells: ProvinceCell[]; weights: number[]; dominant: ProvinceCell }

export class Provinces {
  private cache = new Map<string, ProvinceCell>();
  constructor(private seed: number, private noise: Noise) {}

  cell(i: number, j: number): ProvinceCell {
    const k = i + ',' + j;
    let c = this.cache.get(k);
    if (c) return c;
    let cx = (i + 0.2 + 0.6 * hash01(this.seed, 11, i, j)) * PROVINCE_SIZE - PROVINCE_SIZE / 2;
    let cz = (j + 0.2 + 0.6 * hash01(this.seed, 12, i, j)) * PROVINCE_SIZE - PROVINCE_SIZE / 2;
    let typeId: string;
    if (i === 0 && j === 0) { cx = 0; cz = 0; typeId = 'reach'; }
    else if (i === 1 && j === 0) typeId = 'saltFlats';
    else if (i === 0 && j === -1) typeId = 'birchMoor';
    else if (i === -1 && j === 0) typeId = 'basaltSteps';
    else if (i === 0 && j === 1) typeId = 'chalkDowns';
    else typeId = RANDOM_TYPES[hashInts(this.seed, 13, i, j) % RANDOM_TYPES.length];
    c = { i, j, cx, cz, type: PROVINCE_TYPES[typeId] };
    this.cache.set(k, c);
    if (this.cache.size > 4096) this.cache.clear();
    return c;
  }

  /** Smoothly blended province weights at a point (borders ~350 m wide, warped). */
  blend(x: number, z: number): ProvinceBlend {
    // domain warp so borders are not straight Voronoi lines
    const wx = x + this.noise.n2(x / 900, z / 900) * 260;
    const wz = z + this.noise.n2(x / 900 + 31, z / 900 - 17) * 260;
    const ci = Math.floor((wx + PROVINCE_SIZE / 2) / PROVINCE_SIZE), cj = Math.floor((wz + PROVINCE_SIZE / 2) / PROVINCE_SIZE);
    const cand: { c: ProvinceCell; d: number }[] = [];
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const c = this.cell(ci + di, cj + dj);
      // the Reach is held a little larger so its authored core never blends away
      const bias = c.type.id === 'reach' ? -250 : 0;
      cand.push({ c, d: Math.hypot(wx - c.cx, wz - c.cz) + bias });
    }
    cand.sort((a, b) => a.d - b.d);
    const d0 = cand[0].d;
    const cells: ProvinceCell[] = [], weights: number[] = [];
    let tot = 0;
    for (const k of cand) {
      const w = Math.exp(-(k.d - d0) / 110);
      if (w < 0.02) continue;
      cells.push(k.c); weights.push(w); tot += w;
    }
    for (let i = 0; i < weights.length; i++) weights[i] /= tot;
    return { cells, weights, dominant: cand[0].c };
  }
}

/** Natural relief for one province type (before rivers & sites). */
export function provinceRelief(t: ProvinceType, n: Noise, x: number, z: number): number {
  let h = t.base;
  h += n.fbm2(x * t.hillScale, z * t.hillScale, 5) * t.hillAmp;
  if (t.ridgeAmp > 0) h += (n.ridged2(x * t.ridgeScale + 50, z * t.ridgeScale - 20, 4) - 0.45) * t.ridgeAmp;
  if (t.basinAmp > 0) {
    const b = n.fbm2(x / 380 + 9, z / 380 - 4, 3);
    h -= smoothstep(0.05, 0.45, b) * t.basinAmp;
  }
  if (t.terrace > 0) {
    const s = t.terrace;
    const q = h / s, fl = Math.floor(q), fr = q - fl;
    const riser = smoothstep(0.72, 0.98, fr);
    h = (fl + riser) * s + fr * s * 0.12;
  }
  // fine roughness
  h += n.n2(x / 23, z / 23) * 0.6 + n.n2(x / 7.3, z / 7.3) * 0.18;
  return h;
}

export function blendRGB(cells: ProvinceCell[], w: number[], key: 'grassTint' | 'drygrassTint' | 'rockTint' | 'mudTint'): RGB {
  const o: RGB = [0, 0, 0];
  for (let i = 0; i < cells.length; i++) { const c = cells[i].type[key]; o[0] += c[0] * w[i]; o[1] += c[1] * w[i]; o[2] += c[2] * w[i]; }
  return o;
}

export function blendNum(cells: ProvinceCell[], w: number[], f: (t: ProvinceType) => number): number {
  let s = 0; for (let i = 0; i < cells.length; i++) s += f(cells[i].type) * w[i];
  return s;
}

export { clamp };
