// First-person hands. They stay out of sight while walking and only rise for a
// reason: holding the drawing (thumb smoothing the crease), carrying the lantern
// low at the left, gripping rungs on a ladder, and a brief push or reach when
// something is used.
import * as THREE from 'three';
import { mat, plainMat, patchLantern } from './materials';
import { clamp, lerp, smoothstep } from '../core/math';
import { Rng } from '../core/rng';

/** The child's drawing, painted once into a small canvas: two figures holding hands under a ridge. */
export function drawingTexture() {
  const W = 96, H = 72;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  const r = new Rng(31);
  g.fillStyle = '#e8dcc0'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 300; i++) { g.fillStyle = r.next() < 0.5 ? 'rgba(150,120,80,0.10)' : 'rgba(255,255,240,0.12)'; g.fillRect(r.int(0, W), r.int(0, H), 1, 1); }
  // crayon helper: jittered polyline, a little waxy gap here and there
  const crayon = (pts: [number, number][], col: string, w = 1) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      pts.forEach(([x, y], i) => { const jx = x + r.range(-0.5, 0.5), jy = y + r.range(-0.5, 0.5); if (i === 0) g.moveTo(jx, jy); else g.lineTo(jx, jy); });
      g.stroke();
    }
  };
  // the ridge, and a sun with too many rays
  crayon([[0, 40], [14, 30], [26, 36], [40, 24], [56, 34], [70, 26], [84, 33], [96, 30]], '#6f7f4a', 1.4);
  crayon([[80, 10], [83, 8], [86, 10], [84, 13], [80, 12], [80, 10]], '#d49a2a', 1.4);
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; crayon([[83 + Math.cos(a) * 5, 10.5 + Math.sin(a) * 5], [83 + Math.cos(a) * 8, 10.5 + Math.sin(a) * 8]], '#d49a2a', 0.8); }
  // a tall figure (him) and a small one (her), hands joined
  const fig = (x: number, top: number, h: number, col: string, hair: string) => {
    const hr = h * 0.13;
    g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); g.arc(x, top + hr, hr, 0, Math.PI * 2); g.stroke();
    crayon([[x - hr, top + hr * 0.4], [x - hr * 1.3, top + hr * 2.2]], hair, 1);
    crayon([[x + hr, top + hr * 0.4], [x + hr * 1.3, top + hr * 2.2]], hair, 1);
    crayon([[x, top + hr * 2], [x, top + h * 0.62]], col);
    crayon([[x, top + h * 0.62], [x - h * 0.12, top + h]], col);
    crayon([[x, top + h * 0.62], [x + h * 0.12, top + h]], col);
    return { y: top + h * 0.38 };
  };
  const a = fig(38, 30, 34, '#3b4a78', '#4a3420');
  const b = fig(57, 44, 20, '#7a3a54', '#c38a2a');
  crayon([[38, a.y], [32, a.y + 6]], '#3b4a78');
  crayon([[38, a.y], [57, b.y]], '#3b4a78');
  crayon([[57, b.y], [62, b.y + 4]], '#7a3a54');
  // ground with flowers
  crayon([[0, 64], [96, 65]], '#5a6d3a', 1.2);
  for (const x of [10, 22, 70, 86]) { crayon([[x, 64], [x, 60]], '#5a6d3a', 0.8); g.fillStyle = '#b44a3a'; g.fillRect(x - 1, 58, 2, 2); }
  // the fold: a soft crease right through his face, worn white along the ridge
  const fx = 38;
  const grd = g.createLinearGradient(fx - 3, 0, fx + 3, 0);
  grd.addColorStop(0, 'rgba(80,60,40,0)'); grd.addColorStop(0.45, 'rgba(80,60,40,0.28)'); grd.addColorStop(0.55, 'rgba(255,250,235,0.55)'); grd.addColorStop(1, 'rgba(80,60,40,0)');
  g.fillStyle = grd; g.fillRect(fx - 3, 0, 6, H);
  // grubby thumb-worn edge
  g.fillStyle = 'rgba(90,70,45,0.18)'; g.fillRect(0, 0, W, 3); g.fillRect(0, H - 3, W, 3); g.fillRect(0, 0, 3, H); g.fillRect(W - 3, 0, 3, H);
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Pose = { p: THREE.Vector3; r: THREE.Vector3 };
const P = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Pose => ({ p: new THREE.Vector3(x, y, z), r: new THREE.Vector3(rx, ry, rz) });

/** Hand in local space: fingers point +y, palm faces +z (toward the viewer at rest). */
function hand(side: number) {
  const g = new THREE.Group();
  const skin = mat('skin');
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.08, 0.026), skin); g.add(palm);
  const fingers: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Group(); f.position.set((-0.027 + i * 0.018) * side, 0.04, 0); g.add(f);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.06 - Math.abs(i - 1.5) * 0.008, 0.018), skin); m.position.y = 0.028; f.add(m);
    fingers.push(f);
  }
  const thumb = new THREE.Group(); thumb.position.set(0.038 * side, -0.01, 0.012); g.add(thumb);
  const th = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.05, 0.018), skin); th.position.y = 0.022; thumb.add(th);
  thumb.rotation.z = -0.7 * side;
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1, 6), mat('wool'));
  return { g, fingers, thumb, sleeve };
}

const UPV = new THREE.Vector3(0, 1, 0);

export class Hands {
  root = new THREE.Group();
  private L = hand(-1);
  private R = hand(1);
  private paper: THREE.Mesh;
  private lamp = new THREE.Group();
  private lampCore: THREE.Mesh;
  drawing = 0; drawingWant = false;
  private crease = 0; creaseRun = false;
  private push = 0;
  climbing = 0;
  lantern = 0;
  private t = 0;

  constructor() {
    this.root.add(this.L.g, this.R.g, this.L.sleeve, this.R.sleeve);
    const tex = drawingTexture();
    const pm = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    patchLantern(pm);
    // the paper is two halves meeting at the fold, slightly bent
    const pg = new THREE.PlaneGeometry(0.26, 0.195, 8, 1);
    const pos = pg.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); const fold = Math.abs(x - (-0.13 + 0.26 * 38 / 96)); pos.setZ(i, -Math.min(fold, 0.06) * 0.12 + Math.abs(x) * 0.08); }
    pg.computeVertexNormals();
    this.paper = new THREE.Mesh(pg, pm);
    this.root.add(this.paper);
    // the lantern: an iron cage with a warm horn window
    const iron = plainMat(0x2a2622);
    this.lampCore = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.1, 0.075), new THREE.MeshBasicMaterial({ color: 0xffc47a }));
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.05, 4), iron); cap.position.y = 0.075; cap.rotation.y = Math.PI / 4;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.015, 0.095), iron); base.position.y = -0.055;
    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.005, 3, 8, Math.PI), iron); bail.position.y = 0.1;
    const bars = new THREE.Group();
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.11, 0.008), iron); b.position.set(x * 0.042, 0, z * 0.042); bars.add(b); }
    this.lamp.add(this.lampCore, bars, cap, base, bail);
    this.root.add(this.lamp);
    this.root.traverse(o => { o.frustumCulled = false; });
  }

  startCrease() { this.creaseRun = true; this.crease = 0; }
  reach() { this.push = 1; }

  private place(h: ReturnType<typeof hand>, poses: [Pose, number][], side: number) {
    const p = new THREE.Vector3(), r = new THREE.Vector3();
    let wsum = 0;
    for (const [q, w] of poses) { if (w <= 0) continue; p.addScaledVector(q.p, w); r.addScaledVector(q.r, w); wsum += w; }
    p.divideScalar(wsum); r.divideScalar(wsum);
    h.g.position.copy(p); h.g.rotation.set(r.x, r.y, r.z);
    // forearm from the wrist down to just out of frame
    h.g.updateMatrix();
    const wrist = new THREE.Vector3(0, -0.05, 0).applyMatrix4(h.g.matrix);
    const elbow = new THREE.Vector3(side * 0.3, -0.62, -0.14);
    const d = elbow.clone().sub(wrist);
    h.sleeve.position.copy(wrist).addScaledVector(d, 0.5);
    h.sleeve.scale.set(1, d.length(), 1);
    h.sleeve.quaternion.setFromUnitVectors(UPV, d.normalize());
    const vis = p.y > -0.55;
    h.g.visible = vis; h.sleeve.visible = vis;
  }

  /** dt; walking speed (m/s); wind gust 0..1. */
  update(dt: number, speed: number, gust: number, reducedMotion: boolean) {
    this.t += dt;
    this.drawing = clamp(this.drawing + (this.drawingWant ? dt * 1.6 : -dt * 2.2), 0, 1);
    if (this.creaseRun) { this.crease += dt / 2.8; if (this.crease >= 1) { this.creaseRun = false; this.crease = 0; } }
    this.push = Math.max(0, this.push - dt * 2.2);
    const walk = clamp(speed / 2, 0, 1) * (reducedMotion ? 0.3 : 1);
    const sway = Math.sin(this.t * 3.4) * 0.008 * walk;
    const D = smoothstep(0, 1, this.drawing);
    const C = smoothstep(0, 1, this.climbing) * (1 - D);
    const Pu = Math.sin(this.push * Math.PI) * (1 - D) * (1 - C);
    const Lk = smoothstep(0, 1, this.lantern) * (1 - D) * (1 - C);
    const rest = 1 - Math.max(D, C, Lk);

    // ---- the drawing, held up in both hands
    const py = lerp(-0.62, -0.1, D) + sway, pz = -0.42;
    this.paper.visible = D > 0.01;
    this.paper.position.set(0, py, pz);
    this.paper.rotation.set(-0.32 + (1 - D) * -0.6, 0, 0);
    const rung = Math.sin(this.t * 4) * 0.5 + 0.5;
    // left hand
    this.place(this.L, [
      [P(-0.24, -0.75, -0.32), rest],
      [P(-0.13, py - 0.085, pz - 0.012, -0.32, 0, 0.35), D],
      [P(-0.19, -0.2 + Math.sin(this.t * 3.4 + 1) * 0.01 * walk, -0.4, -1.45, 0, 0.1), Lk],
      [P(-0.15, -0.04 + rung * 0.12, -0.34, -1.1, 0, 0.1), C],
    ], -1);
    this.L.fingers.forEach((f, i) => { f.rotation.x = lerp(0.2, 1.4, Math.max(Lk, C)) + i * 0.05; });
    // right hand: corner of the paper, or the thumb running up the crease, or a push, or cupping the flame
    const cr = this.creaseRun ? Math.sin(this.crease * Math.PI) : 0;
    const crY = this.creaseRun ? Math.sin(this.crease * Math.PI * 3) * 0.06 : 0;
    const shield = Lk * smoothstep(0.55, 0.85, gust) * (1 - Pu);
    const foldX = -0.13 + 0.26 * 38 / 96;
    this.place(this.R, [
      [P(0.24, -0.75, -0.32), Math.max(0, rest - Pu)],
      [P(lerp(0.13, foldX + 0.03, cr), py - 0.085 + cr * (0.07 + crY), pz - 0.012, -0.32, 0, -0.35 + cr * 0.4), D],
      [P(0.15, -0.04 + (1 - rung) * 0.12, -0.34, -1.1, 0, -0.1), C],
      [P(0.08, -0.08, -0.48, 0, Math.PI, 0), Pu],
      [P(-0.08, -0.17, -0.42, 0, -1.3, 0), shield],
    ], 1);
    this.R.thumb.rotation.x = -cr * 0.5;
    this.R.fingers.forEach((f, i) => { f.rotation.x = lerp(0.2, 1.4, C) * (1 - Pu) + i * 0.05; });
    // the lantern hangs from the left hand
    this.lamp.visible = Lk > 0.02;
    const lh = this.L.g.position;
    this.lamp.position.set(lh.x + 0.005, lh.y - 0.15 - (1 - Lk) * 0.3, lh.z + 0.01);
    this.lamp.rotation.z = Math.sin(this.t * 2.2) * 0.06 * (0.3 + walk);
    (this.lampCore.material as THREE.MeshBasicMaterial).color.setRGB(1, 0.75 + Math.sin(this.t * 13) * 0.04, 0.45);
  }
}
