// Vegetation and small-figure sprite atlas painted procedurally, plus an
// instanced, wind-swayed cylindrical billboard material.
import * as THREE from 'three';
import { Rng } from '../core/rng';
import { RAMPS } from './painter';
import { clamp } from '../core/math';

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export interface SpriteDef { id: string; x: number; y: number; w: number; h: number; worldH: number; sway: number; emissive?: number }

const ATLAS = 512;
class Atlas {
  data = new Uint8ClampedArray(ATLAS * ATLAS * 4);
  put(x: number, y: number, c: [number, number, number], a = 255) {
    if (x < 0 || y < 0 || x >= ATLAS || y >= ATLAS) return;
    const k = (y * ATLAS + x) * 4;
    this.data[k] = c[0]; this.data[k + 1] = c[1]; this.data[k + 2] = c[2]; this.data[k + 3] = a;
  }
  alpha(x: number, y: number) { return this.data[(y * ATLAS + x) * 4 + 3]; }
}

function ramp(name: string) { return RAMPS[name].map(hex); }

// Painting helpers operate inside a cell; y grows downward, sprite base at bottom.
type Put = (x: number, y: number, c: [number, number, number]) => void;
function cell(a: Atlas, d: SpriteDef): Put {
  return (x, y, c) => { if (x >= 0 && y >= 0 && x < d.w && y < d.h) a.put(d.x + x, d.y + y, c); };
}

function stalk(put: Put, x0: number, y0: number, len: number, curve: number, rp: [number, number, number][], t0: number, w = 1) {
  for (let i = 0; i < len; i++) {
    const t = i / len;
    const x = Math.round(x0 + curve * t * t * len * 0.25);
    const tone = clamp(Math.round(t0 + t * 2.5), 0, rp.length - 1);
    for (let q = 0; q < w; q++) put(x + q, y0 - i, rp[tone]);
  }
  return { x: Math.round(x0 + curve * len * 0.25), y: y0 - len };
}

function paintReeds(put: Put, d: SpriteDef, seed: number, plumes: boolean) {
  const r = new Rng(seed);
  const sd = ramp('sedge'), ol = ramp('olive'), th = ramp('thatch');
  const n = r.int(9, 14);
  for (let k = 0; k < n; k++) {
    const x0 = r.int(3, d.w - 4), len = r.int(Math.floor(d.h * 0.55), d.h - 4);
    const curve = r.range(-1.6, 1.6);
    const rp = r.chance(0.55) ? sd : ol;
    const tip = stalk(put, x0, d.h - 1, len, curve, rp, r.int(0, 2));
    if (plumes && r.chance(0.6)) {
      for (let i = 0; i < 7; i++) { put(tip.x + (i % 2), tip.y + i, th[clamp(5 - (i >> 1), 0, 6)]); put(tip.x - 1 + (i % 3 === 0 ? 0 : 2), tip.y + i + 1, th[3]); }
    }
    // a leaf blade leaning out
    if (r.chance(0.5)) {
      const ly = d.h - 1 - r.int(4, Math.floor(len * 0.6)), dir = r.chance(0.5) ? 1 : -1;
      for (let i = 0; i < 6; i++) put(x0 + dir * i, ly - Math.floor(i * 0.6), rp[clamp(3 + (i >> 1), 0, 6)]);
    }
  }
}

function paintTuft(put: Put, d: SpriteDef, seed: number, rpName: string, blades: number) {
  const r = new Rng(seed);
  const rp = ramp(rpName);
  for (let k = 0; k < blades; k++) {
    const x0 = d.w / 2 + r.gauss() * d.w * 0.22, len = r.int(Math.floor(d.h * 0.35), d.h - 2);
    stalk(put, Math.round(x0), d.h - 1, len, (x0 - d.w / 2) * 0.35 + r.range(-1, 1), rp, r.int(0, 2));
  }
}

function blob(put: Put, cx: number, cy: number, rx: number, ry: number, rp: [number, number, number][], r: Rng, lightBias = 1) {
  for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) {
    const d = (x * x) / (rx * rx) + (y * y) / (ry * ry) + r.range(-0.25, 0.25);
    if (d > 1) continue;
    const lit = clamp(Math.round((-y / ry) * 1.6 * lightBias + (-x / rx) * 0.6 + (1 - d) * 1.2 + r.range(-0.7, 0.7) + 1.5), 0, rp.length - 1);
    put(cx + x, cy + y, rp[lit]);
  }
}

function paintGorse(put: Put, d: SpriteDef, seed: number) {
  const r = new Rng(seed);
  const ol = ramp('olive'), wd = ramp('weld');
  for (let k = 0; k < 9; k++) blob(put, r.int(8, d.w - 9), r.int(Math.floor(d.h * 0.35), d.h - 7), r.int(5, 9), r.int(4, 7), ol, r);
  // spiky edge
  for (let k = 0; k < 140; k++) { const x = r.int(2, d.w - 3), y = r.int(4, d.h - 3); put(x, y, ol[r.int(1, 3)]); }
  // yellow flowers clustered on the lit upper side
  for (let k = 0; k < 70; k++) {
    const x = r.int(4, d.w - 5), y = r.int(Math.floor(d.h * 0.3), d.h - 6);
    const t = r.int(3, 6);
    put(x, y, wd[t]); if (r.chance(0.6)) put(x + 1, y, wd[t - 1]); if (r.chance(0.4)) put(x, y - 1, wd[6]);
  }
}

function paintFlowers(put: Put, d: SpriteDef, seed: number, petal: string) {
  const r = new Rng(seed);
  const ol = ramp('olive'), pr = ramp(petal);
  for (let k = 0; k < 5; k++) {
    const x = r.int(2, d.w - 3), len = r.int(4, d.h - 4);
    stalk(put, x, d.h - 1, len, r.range(-1, 1), ol, 1);
    const top = d.h - 1 - len;
    put(x, top, pr[6] ?? pr[pr.length - 1]); put(x - 1, top + 1, pr[4]); put(x + 1, top + 1, pr[4]); put(x, top + 2, pr[3]); put(x, top + 1, ramp('weld')[5]);
  }
}

function paintSpikes(put: Put, d: SpriteDef, seed: number) {
  const r = new Rng(seed);
  const ol = ramp('olive'), md = ramp('madder');
  const purple: [number, number, number][] = [[58, 30, 64], [86, 46, 92], [118, 64, 122], [150, 92, 150], [180, 128, 176]];
  for (let k = 0; k < 6; k++) {
    const x = r.int(3, d.w - 4), len = r.int(Math.floor(d.h * 0.5), d.h - 3);
    const tip = stalk(put, x, d.h - 1, len, r.range(-1, 1), ol, 0);
    const sl = r.int(8, 16);
    for (let i = 0; i < sl; i++) { const t = clamp(Math.round(3 - i / sl * 3 + r.range(-0.6, 0.6)), 0, 4); put(tip.x + (i % 2 ? 1 : -1) * (i % 3 === 0 ? 0 : 1), tip.y + i, purple[4 - t]); put(tip.x, tip.y + i, purple[3 - Math.min(3, t)]); }
  }
  void md;
}

function paintCattail(put: Put, d: SpriteDef, seed: number) {
  paintReeds(put, d, seed, false);
  const r = new Rng(seed + 1);
  const br: [number, number, number][] = [[46, 30, 20], [72, 46, 28], [98, 64, 38]];
  for (let k = 0; k < 4; k++) {
    const x = r.int(5, d.w - 6), len = r.int(Math.floor(d.h * 0.6), d.h - 6);
    const tip = stalk(put, x, d.h - 1, len, 0, ramp('olive'), 1);
    for (let i = 0; i < 7; i++) { put(tip.x, tip.y + 2 + i, br[i < 2 ? 2 : 1]); put(tip.x + 1, tip.y + 2 + i, br[0]); }
  }
}

function paintClump(put: Put, d: SpriteDef, seed: number, rpName: string, needles: boolean) {
  const r = new Rng(seed);
  const rp = ramp(rpName);
  const cx = d.w / 2, cy = d.h / 2;
  for (let k = 0; k < 16; k++) {
    const a = r.range(0, Math.PI * 2), rr = r.range(0, d.w * 0.28);
    blob(put, Math.round(cx + Math.cos(a) * rr), Math.round(cy + Math.sin(a) * rr * 0.8), r.int(5, 10), r.int(4, 8), rp, r);
  }
  if (needles) for (let k = 0; k < 200; k++) { const x = r.int(4, d.w - 5), y = r.int(4, d.h - 5); put(x, y, rp[r.int(0, 2)]); put(x + 1, y + 1, rp[r.int(2, 4)]); }
  else for (let k = 0; k < 120; k++) { const x = r.int(4, d.w - 5), y = r.int(3, d.h - 4); put(x, y, rp[r.int(4, rp.length - 1)]); }
}

function paintGlow(put: Put, d: SpriteDef) {
  const c: [number, number, number][] = [[120, 90, 40], [200, 160, 70], [245, 214, 120], [255, 244, 196]];
  const cx = d.w / 2 - 0.5, cy = d.h / 2 - 0.5;
  for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) {
    const dd = Math.hypot((x - cx) / (d.w / 2), (y - cy) / (d.h / 2));
    if (dd > 0.95) continue;
    put(x, y, c[clamp(Math.floor((1 - dd) * 4.6), 0, 3)]);
  }
}

function paintFigure(put: Put, d: SpriteDef, seed: number, coat: string) {
  // a small distant figure: hood, coat, staff
  const cr = ramp(coat), sk = ramp('skin');
  const cx = Math.floor(d.w / 2);
  for (let y = 4; y < d.h - 2; y++) {
    const t = (y - 4) / (d.h - 6);
    const w = Math.round(2 + t * 3.2);
    for (let x = -w; x <= w; x++) put(cx + x, y, cr[clamp(Math.round(3 - x / w * 1.5 - t), 0, cr.length - 1)]);
  }
  for (let y = 1; y < 5; y++) for (let x = -2; x <= 2; x++) put(cx + x, y, cr[2]);
  put(cx - 1, 3, sk[3]); put(cx, 3, sk[4]);
  for (let y = d.h - 2; y < d.h; y++) { put(cx - 2, y, cr[0]); put(cx + 2, y, cr[0]); }
  for (let y = 0; y < d.h; y++) put(cx + 6, y, ramp('wood')[3]);
}

export const SPRITES: SpriteDef[] = [];
let atlasTex: THREE.DataTexture | null = null;

function def(id: string, x: number, y: number, w: number, h: number, worldH: number, sway: number, emissive = 0) {
  const d = { id, x, y, w, h, worldH, sway, emissive };
  SPRITES.push(d);
  return d;
}

export function spriteIndex(id: string) { return SPRITES.findIndex(s => s.id === id); }

export function buildAtlas(): THREE.DataTexture {
  if (atlasTex) return atlasTex;
  const a = new Atlas();
  const add = (d: SpriteDef, f: (put: Put, d: SpriteDef) => void) => f(cell(a, d), d);
  add(def('reedA', 0, 0, 32, 80, 2.4, 1), (p, d) => paintReeds(p, d, 101, true));
  add(def('reedB', 32, 0, 32, 80, 2.2, 1), (p, d) => paintReeds(p, d, 102, true));
  add(def('reedC', 64, 0, 32, 64, 1.7, 1), (p, d) => paintReeds(p, d, 103, false));
  add(def('cattail', 96, 0, 32, 80, 2.2, 0.9), (p, d) => paintCattail(p, d, 104));
  add(def('spikes', 128, 0, 32, 64, 1.3, 0.8), (p, d) => paintSpikes(p, d, 105));
  add(def('sedgeA', 160, 0, 32, 32, 0.7, 0.9), (p, d) => paintTuft(p, d, 106, 'sedge', 26));
  add(def('sedgeB', 192, 0, 32, 32, 0.6, 0.9), (p, d) => paintTuft(p, d, 107, 'sedge', 20));
  add(def('grassA', 224, 0, 32, 32, 0.55, 0.9), (p, d) => paintTuft(p, d, 108, 'olive', 24));
  add(def('heather', 256, 0, 32, 24, 0.45, 0.4), (p, d) => { paintTuft(p, d, 109, 'turf', 18); const r = new Rng(9); for (let k = 0; k < 40; k++) p(r.int(4, 27), r.int(2, 14), [r.int(110, 150), r.int(60, 80), r.int(110, 140)]); });
  add(def('fern', 288, 0, 32, 32, 0.8, 0.6), (p, d) => { const r = new Rng(110); const ol = ramp('moss'); for (let k = 0; k < 7; k++) { const a = -Math.PI / 2 + r.range(-1.1, 1.1); for (let i = 0; i < 14; i++) { const x = Math.round(16 + Math.cos(a) * i), y = Math.round(31 + Math.sin(a) * i + i * i * 0.04); p(x, y, ol[clamp(2 + (i >> 2), 0, 5)]); if (i % 2) { p(x + 1, y + 1, ol[3]); p(x - 1, y + 1, ol[2]); } } } });
  add(def('flowerW', 320, 0, 16, 16, 0.3, 0.6), (p, d) => paintFlowers(p, d, 111, 'whiteLime'));
  add(def('flowerY', 336, 0, 16, 16, 0.3, 0.6), (p, d) => paintFlowers(p, d, 112, 'weld'));
  add(def('glow', 352, 0, 16, 16, 0.5, 0, 1), (p, d) => paintGlow(p, d));
  add(def('figure', 368, 0, 16, 32, 1.75, 0), (p, d) => paintFigure(p, d, 113, 'madder'));
  add(def('figureB', 384, 0, 16, 32, 1.7, 0), (p, d) => paintFigure(p, d, 114, 'slate'));
  add(def('gorse', 0, 80, 64, 48, 1.4, 0.25), (p, d) => paintGorse(p, d, 115));
  add(def('gorseB', 64, 80, 64, 48, 1.1, 0.25), (p, d) => paintGorse(p, d, 116));
  add(def('thorn', 128, 80, 64, 48, 1.6, 0.2), (p, d) => { paintClump(p, d, 117, 'turf', true); const r = new Rng(3); for (let k = 0; k < 30; k++) p(r.int(8, 56), r.int(8, 40), [220, 220, 205]); });
  add(def('birchLeaf', 192, 80, 64, 64, 3.2, 0.35, 2), (p, d) => paintClump(p, d, 118, 'olive', false));
  add(def('birchLeafY', 256, 80, 64, 64, 3.0, 0.35, 2), (p, d) => paintClump(p, d, 119, 'weld', false));
  add(def('pineClump', 320, 80, 64, 64, 3.6, 0.2, 2), (p, d) => paintClump(p, d, 120, 'moss', true));
  add(def('hayTuft', 384, 80, 32, 24, 0.5, 0.5), (p, d) => paintTuft(p, d, 121, 'hay', 22));
  add(def('saltReed', 416, 80, 32, 80, 2.6, 0.8), (p, d) => { paintReeds(p, d, 122, false); const r = new Rng(5); for (let k = 0; k < 30; k++) p(r.int(4, 28), r.int(20, 78), [230, 228, 220]); });
  const tex = new THREE.DataTexture(a.data, ATLAS, ATLAS, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.generateMipmaps = true;
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  atlasTex = tex;
  return tex;
}

// --------------------------------------------------------------------------
// Instanced billboard material. Per-instance: offset(xyz), scale, sprite index, tint.
// --------------------------------------------------------------------------
export const spriteUniforms = {
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector2(1, 0.3) },
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
  uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
  uAmb: { value: new THREE.Color(0.45, 0.5, 0.5) },
  uLantern: { value: new THREE.Vector4(0, -1000, 0, 0) },
  uFade: { value: new THREE.Vector2(70, 95) },
  uPlayer: { value: new THREE.Vector3() },
};

let spriteRects: THREE.DataTexture | null = null;
function rectsTexture() {
  if (spriteRects) return spriteRects;
  const n = SPRITES.length;
  const d = new Float32Array(n * 4 * 2);
  for (let i = 0; i < n; i++) {
    const s = SPRITES[i];
    d[i * 4] = s.x / ATLAS; d[i * 4 + 1] = s.y / ATLAS; d[i * 4 + 2] = s.w / ATLAS; d[i * 4 + 3] = s.h / ATLAS;
    d[(n + i) * 4] = s.worldH * (s.w / s.h); d[(n + i) * 4 + 1] = s.worldH; d[(n + i) * 4 + 2] = s.sway; d[(n + i) * 4 + 3] = s.emissive ?? 0;
  }
  spriteRects = new THREE.DataTexture(d, n, 2, THREE.RGBAFormat, THREE.FloatType);
  spriteRects.needsUpdate = true;
  return spriteRects;
}

let spriteMat: THREE.ShaderMaterial | null = null;
export function spriteMaterial(): THREE.ShaderMaterial {
  if (spriteMat) return spriteMat;
  buildAtlas();
  spriteMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null }, rects: { value: null }, nSprites: { value: SPRITES.length } }]),
    vertexShader: /* glsl */`
      #include <common>
      #include <fog_pars_vertex>
      attribute vec4 iOff; // xyz offset, w scale
      attribute vec2 iSpr; // sprite index, tint shift
      uniform sampler2D rects; uniform float nSprites;
      uniform float uTime; uniform vec2 uWind; uniform vec3 uPlayer; uniform vec2 uFade;
      varying vec2 vUv; varying float vTint; varying float vEmis; varying vec3 vWorld; varying float vFade;
      void main(){
        float idx = iSpr.x;
        vec4 r = texture2D(rects, vec2((idx+0.5)/nSprites, 0.25));
        vec4 g = texture2D(rects, vec2((idx+0.5)/nSprites, 0.75));
        vec3 base = (modelMatrix * vec4(iOff.xyz, 1.0)).xyz;
        // cylindrical billboard: face the camera around Y
        vec3 toCam = cameraPosition - base; toCam.y = 0.0;
        vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-5);
        float w = g.x * iOff.w, h = g.y * iOff.w;
        float sx = (position.x) * w, sy = position.y * h;
        float sway = g.z * position.y * position.y;
        float ph = dot(base.xz, vec2(0.13, 0.17));
        float gust = sin(uTime*1.7 + ph) * 0.5 + sin(uTime*3.1 + ph*2.3) * 0.25 + sin(uTime*0.5 + ph*0.3);
        vec3 wdir = vec3(uWind.x, 0.0, uWind.y);
        // push away from the player when walking through
        vec3 dp = base - uPlayer; float pd = length(dp.xz);
        vec3 push = pd < 1.2 ? normalize(vec3(dp.x,0.0,dp.z)+1e-4) * (1.2-pd) * 0.6 : vec3(0.0);
        vec3 wp = base + right * sx + vec3(0.0, sy, 0.0) + (wdir * gust * 0.12 * length(uWind) + push) * sway * h;
        vUv = vec2(r.x + (position.x + 0.5) * r.z, r.y + (1.0 - position.y) * r.w);
        vTint = iSpr.y; vEmis = g.w > 1.5 ? 0.0 : g.w; vWorld = wp;
        float farK = g.w > 1.5 ? 3.6 : 1.0;
        float dist = length(cameraPosition - base);
        vFade = 1.0 - smoothstep(uFade.x * farK, uFade.y * farK, dist);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D map; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmb; uniform vec4 uLantern;
      varying vec2 vUv; varying float vTint; varying float vEmis; varying vec3 vWorld; varying float vFade;
      float bayer4(vec2 p){ int x=int(mod(p.x,4.0)), y=int(mod(p.y,4.0)); int i=x+y*4;
        int b[16]; b[0]=0;b[1]=8;b[2]=2;b[3]=10;b[4]=12;b[5]=4;b[6]=14;b[7]=6;b[8]=3;b[9]=11;b[10]=1;b[11]=9;b[12]=15;b[13]=7;b[14]=13;b[15]=5;
        return (float(b[i])+0.5)/16.0; }
      void main(){
        vec4 c = texture2D(map, vUv);
        if (c.a < 0.5) discard;
        if (vFade < bayer4(gl_FragCoord.xy)) discard;
        vec3 col = c.rgb;
        col *= 1.0 + vTint * 0.12;
        float sun = clamp(uSunDir.y * 0.6 + 0.4, 0.0, 1.0);
        vec3 lit = col * (uAmb + uSunCol * sun * 0.75);
        float ld = length(vWorld - uLantern.xyz);
        lit += col * vec3(1.0, 0.72, 0.42) * uLantern.w * max(0.0, 1.0 - ld / 9.0) * 1.6;
        if (vEmis > 0.5) lit = c.rgb * 1.4;
        gl_FragColor = vec4(lit, 1.0);
        #include <fog_fragment>
      }`,
    fog: true,
    side: THREE.DoubleSide,
  });
  spriteMat.uniforms.map.value = buildAtlas();
  spriteMat.uniforms.rects.value = rectsTexture();
  for (const k of Object.keys(spriteUniforms)) (spriteMat.uniforms as any)[k] = (spriteUniforms as any)[k];
  return spriteMat;
}

let quad: THREE.PlaneGeometry | null = null;
export function spriteQuad() {
  if (!quad) { quad = new THREE.PlaneGeometry(1, 1, 1, 2); quad.translate(0, 0.5, 0); }
  return quad;
}

/** Build an instanced sprite mesh from packed arrays (offset xyzs + sprite/tint). */
export function makeSpriteMesh(off: Float32Array, spr: Float32Array): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  const q = spriteQuad();
  g.index = q.index; g.setAttribute('position', q.getAttribute('position'));
  g.setAttribute('iOff', new THREE.InstancedBufferAttribute(off, 4));
  g.setAttribute('iSpr', new THREE.InstancedBufferAttribute(spr, 2));
  g.instanceCount = off.length / 4;
  const m = new THREE.Mesh(g, spriteMaterial());
  m.frustumCulled = false;
  return m;
}
