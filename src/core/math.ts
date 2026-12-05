export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const fract = (v: number) => v - Math.floor(v);
export const TAU = Math.PI * 2;

export interface V2 { x: number; z: number }

/** Closest point on a segment in XZ. Returns distance, param t and the point. */
export function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = clamp(t, 0, 1);
  const cx = ax + dx * t, cz = az + dz * t;
  const ex = px - cx, ez = pz - cz;
  return { d: Math.sqrt(ex * ex + ez * ez), t, cx, cz, side: dx * (pz - az) - dz * (px - ax) };
}

export interface PolyHit { d: number; s: number; seg: number; t: number; cx: number; cz: number; side: number }

/** Distance from point to a polyline with cumulative arc-length param s. */
export function polyDist(px: number, pz: number, pts: V2[], cum: number[]): PolyHit {
  let best: PolyHit = { d: Infinity, s: 0, seg: 0, t: 0, cx: 0, cz: 0, side: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const r = segDist2(px, pz, a.x, a.z, b.x, b.z);
    if (r.d < best.d) best = { d: r.d, s: cum[i] + (cum[i + 1] - cum[i]) * r.t, seg: i, t: r.t, cx: r.cx, cz: r.cz, side: r.side };
  }
  return best;
}

export function cumulative(pts: V2[]): number[] {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return c;
}

/** Densify a control polyline with Catmull-Rom. */
export function catmull(ctrl: V2[], stepsPer = 8): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    for (let s = 0; s < stepsPer; s++) {
      const t = s / stepsPer, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ ...ctrl[ctrl.length - 1] });
  return out;
}

export function angleDiff(a: number, b: number) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/** Interpolate a value along cumulative arc length table. */
export function sampleAlong(cum: number[], vals: number[], s: number): number {
  if (s <= cum[0]) return vals[0];
  for (let i = 1; i < cum.length; i++) {
    if (s <= cum[i]) { const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1); return vals[i - 1] + (vals[i] - vals[i - 1]) * t; }
  }
  return vals[vals.length - 1];
}
