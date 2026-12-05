// Turns the current frame into a small graphite-and-wash journal sketch:
// edges become pencil strokes, tones collapse into a few hatch levels on paper.
export function sketchFrom(src: HTMLCanvasElement, W = 192, H = 108): string {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  // crop to 16:9 from the middle of the source
  const sw = src.width, sh = src.height;
  const tw = Math.min(sw, sh * 16 / 9), th = tw * 9 / 16;
  g.drawImage(src, (sw - tw) / 2, (sh - th) / 2, tw, th, 0, 0, W, H);
  const im = g.getImageData(0, 0, W, H), d = im.data;
  const L = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
  const out = g.createImageData(W, H), o = out.data;
  let seed = 9;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const l = L[i];
    const xm = Math.max(0, x - 1), xp = Math.min(W - 1, x + 1), ym = Math.max(0, y - 1), yp = Math.min(H - 1, y + 1);
    const gx = L[y * W + xp] - L[y * W + xm], gy = L[yp * W + x] - L[ym * W + x];
    const edge = Math.min(1, Math.hypot(gx, gy) * 3.2);
    // hatching: diagonal lines in the darker tones
    const tone = l < 0.22 ? 3 : l < 0.38 ? 2 : l < 0.55 ? 1 : 0;
    let ink = 0;
    if (tone >= 1 && (x + y) % 4 === 0) ink = 0.35;
    if (tone >= 2 && (x - y + 400) % 4 === 0) ink = Math.max(ink, 0.45);
    if (tone >= 3 && (x + y) % 2 === 0) ink = Math.max(ink, 0.55);
    ink = Math.max(ink, edge > 0.35 ? edge * 0.85 : 0);
    ink *= 0.85 + rnd() * 0.3;
    // paper with a faint wash of the real colour
    const pr = 226, pg = 214, pb = 186;
    const wr = d[i * 4] * 0.18 + pr * 0.82, wg = d[i * 4 + 1] * 0.18 + pg * 0.82, wb = d[i * 4 + 2] * 0.18 + pb * 0.82;
    o[i * 4] = wr * (1 - ink) + 52 * ink; o[i * 4 + 1] = wg * (1 - ink) + 46 * ink; o[i * 4 + 2] = wb * (1 - ink) + 40 * ink; o[i * 4 + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return cv.toDataURL('image/jpeg', 0.72);
}
