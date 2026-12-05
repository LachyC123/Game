// The Bellwater Reach: the authored first region, kept as the regression seed and
// art benchmark. Its landforms are expressed as height functions relative to the
// river level so the generated country can blend around it.
import { V2, catmull, smoothstep, clamp } from '../core/math';
import type { Noise } from '../core/rng';

export const L = 1.0; // river surface level through the authored core
export const SPAWN = { x: 3, z: 6, yaw: -0.33 };

// Discovery anchors (world coordinates)
export const BELL = { x: -64, z: -185, floor: L + 3.6, rot: 0 }; // mouth centre at floor level, mouth faces +x
export const TERRACES = { x: 54, z: -132 }; // workshop / wheel area on the east bank
export const WHEEL = { x: 61, z: -132, axisY: L + 4.4, r: 3.0 };
export const RIFT = { x: 63, z: -114 };
export const SINKHOLE = { x: -108, z: -203 };
export const CAVE_EXIT = { x: 45.5, z: -84 };
export const CROSSING = { west: { x: 7, z: 58 }, east: { x: 43, z: 62 } };
export const GRAZE_E = { x: 190, z: -100 };
export const GRAZE_W = { x: -42, z: 112 };
export const FORD = { z0: 122, z1: 162 };

const ctrl: V2[] = [
  { x: 60, z: -800 }, { x: 52, z: -560 }, { x: 40, z: -380 }, { x: 31, z: -250 }, { x: 30, z: -170 }, { x: 27, z: -120 },
  { x: 23, z: -60 }, { x: 22, z: 0 }, { x: 25, z: 50 }, { x: 29, z: 92 }, { x: 36, z: 140 }, { x: 56, z: 210 },
  { x: 110, z: 290 }, { x: 200, z: 350 }, { x: 300, z: 420 }, { x: 380, z: 560 }, { x: 420, z: 800 },
];
export const REACH_RIVER_PTS = catmull(ctrl, 10);

export function reachRiverWidth(z: number): number {
  let w = 23;
  w += smoothstep(-200, 0, z) * 3; // widening toward spawn
  w += smoothstep(20, 70, z) * 3 * (1 - smoothstep(100, 125, z));
  w += smoothstep(100, 135, z) * 13 * (1 - smoothstep(160, 200, z)); // wide shallow ford
  return w;
}
export function reachRiverDepth(z: number): number {
  let d = 2.3;
  const ford = smoothstep(FORD.z0 - 18, FORD.z0, z) * (1 - smoothstep(FORD.z1, FORD.z1 + 18, z));
  d = d * (1 - ford) + 0.42 * ford;
  return d;
}

/** Ridge line of the bell escarpment (crest x as a function of z). */
export function crestX(z: number) { return -97 + 9 * Math.sin((z + 185) / 70) - 0.0 * z; }

/**
 * Authored relief of the Reach core. `nat` is the generated relief at this point;
 * we blend from authored to natural between r0 and r1 from the origin.
 */
export function reachRelief(x: number, z: number, n: Noise, nat: number): number {
  const r = Math.hypot(x * 0.8, z);
  const blend = smoothstep(560, 900, r);
  if (blend >= 1) return nat;

  // meadow base, gently rising away from the river
  let h = L + 1.1 + n.fbm2(x / 140, z / 140, 3) * 1.1 + n.n2(x / 31, z / 31) * 0.3;
  h += smoothstep(-40, -250, x) * 3; // west rises

  // --- the bell escarpment: a N–S ridge with a steep east face ---
  {
    const along = smoothstep(-420, -300, z) * (1 - smoothstep(-80, -10, z));
    if (along > 0) {
      const u = x - crestX(z);
      let p: number;
      if (u >= 0) {
        // east face: steep upper cliff band, softer toe
        const t = clamp(u / 36, 0, 1);
        p = 1 - (0.55 * smoothstep(0, 0.42, t) + 0.45 * smoothstep(0.3, 1, t));
      } else p = 1 - smoothstep(0, 140, -u) * 0.75;
      const crest = 23 + n.fbm2(z / 60, 7, 2) * 2.5;
      h = Math.max(h, h * (1 - along) + (L + 2 + crest * p) * along);
    }
  }

  // --- terrace hill (east bank, north) ---
  {
    const dx = x - 112, dz = (z + 186) * 0.9;
    const d = Math.hypot(dx, dz);
    const hill = (1 - smoothstep(20, 78, d)) * 19 + n.fbm2(x / 50, z / 50, 2) * 1.2 * (1 - smoothstep(40, 80, d));
    h = Math.max(h, L + 1.4 + hill);
  }
  // --- southern spur of the terrace hill meeting the river as a low cliff (cave exit) ---
  {
    const dx = x - 70, dz = (z + 86) * 1.3;
    const d = Math.hypot(dx, dz);
    let spur = (1 - smoothstep(8, 28, d)) * 6.5;
    // sheer west face toward the river
    if (x < 55) spur *= smoothstep(44.5, 49, x);
    h = Math.max(h, L + 1.2 + spur);
  }
  // --- east flats: very flat, at the water table, for the crossing and its pools ---
  {
    const inFlats = smoothstep(48, 70, x) * smoothstep(-50, -25, z) * (1 - smoothstep(230, 280, z)) * (1 - smoothstep(330, 420, x));
    const inFlats2 = smoothstep(60, 90, x) * smoothstep(-140, -110, z) * (1 - smoothstep(-40, -20, z)) * smoothstep(150, 175, x + 0.0); // north-east lobe to the far grazing
    const fl = Math.max(inFlats, inFlats2 * 0) ;
    if (fl > 0) {
      const flat = L + 0.32 + n.fbm2(x / 40, z / 40, 3) * 0.5 + n.n2(x / 9, z / 9) * 0.12;
      h = h * (1 - fl) + flat * fl;
    }
    // corridor from the flats north-east to the far grazing ground behind the hill
    const cx = clamp((x - 120) / 80, 0, 1);
    const corridorZ = -40 - 60 * cx;
    const dc = Math.abs(z - corridorZ);
    const corr = smoothstep(110, 130, x) * (1 - smoothstep(230, 260, x)) * (1 - smoothstep(14, 30, dc));
    if (corr > 0) h = h * (1 - corr) + (L + 0.6 + n.n2(x / 30, z / 30) * 0.3) * corr;
    const gE = 1 - smoothstep(25, 60, Math.hypot(x - GRAZE_E.x, z - GRAZE_E.z));
    if (gE > 0) h = h * (1 - gE) + (L + 0.9 + n.n2(x / 20, z / 20) * 0.3) * gE;
  }
  // west grazing meadow by the crossing
  {
    const g = 1 - smoothstep(30, 70, Math.hypot(x - GRAZE_W.x, z - GRAZE_W.z));
    if (g > 0) h = h * (1 - g * 0.6) + (L + 1.3) * g * 0.6;
  }
  // the rain gully: a cleft down the escarpment north of the bell (z ~ -224)
  {
    const gz = -224, along = smoothstep(-90, -78, x) * (1 - smoothstep(-58, -48, x));
    const dz = Math.abs(z - gz - (x + 70) * 0.12);
    const cut = (1 - smoothstep(1.2, 4.5, dz)) * along;
    if (cut > 0) {
      const floor = L + 2 + clamp((-48 - x) / 30, 0, 1) * 10.6;
      h = h * (1 - cut) + Math.min(h, floor) * cut;
    }
  }
  return h * (1 - blend) + nat * blend;
}

/** Reach-specific marsh pools: water table across the east flats. */
export function reachPoolLevel(x: number, z: number): number | null {
  if (x > 52 && x < 420 && z > -50 && z < 270) return L + 0.22;
  if (x > 118 && x < 250 && z > -140 && z < -20) return L + 0.4;
  return null;
}

export function reachLevelAt(t: number, lowEntry: number, lowExit: number): number {
  // pinned to the generated network at both ends, held at L through the core
  const a = smoothstep(0.0, 0.22, t), b = smoothstep(0.7, 1.0, t);
  return lowEntry * (1 - a) + L * a * (1 - b) + lowExit * b;
}
