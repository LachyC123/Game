import * as THREE from 'three';
import * as P from './painter';
import { spriteUniforms } from './sprites';

// Each named material has a texture tile size in metres (texel density ~32/m).
interface MatDef { tex: () => P.Tex; tile: number; color?: number; emissive?: number; side?: THREE.Side; alphaTest?: number; flat?: boolean }

const DEFS: Record<string, MatDef> = {
  bronze: { tex: () => P.texBronze(7, false), tile: 4 },
  bronzeIn: { tex: () => P.texBronze(17, true), tile: 4 },
  wood: { tex: () => P.texPlanks(8, 'wood', 64, 8), tile: 2 },
  darkwood: { tex: () => P.texPlanks(18, 'darkwood', 64, 10), tile: 2 },
  beam: { tex: () => P.texPlanks(28, 'wood', 64, 32), tile: 2 },
  ochreStone: { tex: () => P.texStoneWall(9, 'ochreStone', 128, 10), tile: 4 },
  greyGranite: { tex: () => P.texStoneWall(19, 'greyGranite', 128, 12), tile: 4 },
  blueVein: { tex: () => P.texStoneWall(29, 'blueVein', 128, 11), tile: 4 },
  basalt: { tex: () => P.texStoneWall(39, 'basalt', 128, 16), tile: 4 },
  whiteLime: { tex: () => P.texStoneWall(49, 'whiteLime', 128, 10), tile: 4 },
  limeWhite: { tex: () => P.texPlaster(10, 'plaster', 128), tile: 4 },
  ochrePlaster: { tex: () => P.texPlaster(20, 'ochreStone', 128), tile: 4 },
  rosePlaster: { tex: () => P.texPlaster(30, 'terracotta', 128), tile: 4 },
  greyPlaster: { tex: () => P.texPlaster(40, 'greyGranite', 128), tile: 4 },
  rock: { tex: () => P.texRock(5, 'rock', 128), tile: 4 },
  caveRock: { tex: () => P.texRock(15, 'cave', 128), tile: 4 },
  basaltRock: { tex: () => P.texRock(25, 'basalt', 128), tile: 4 },
  chalk: { tex: () => P.texRock(35, 'whiteLime', 128), tile: 4 },
  indigo: { tex: () => P.texCloth(11, 'indigo'), tile: 2, side: THREE.DoubleSide },
  indigoDeep: { tex: () => P.texCloth(51, 'indigoDeep'), tile: 2, side: THREE.DoubleSide },
  indigoPale: { tex: () => P.texCloth(61, 'indigoPale'), tile: 2, side: THREE.DoubleSide },
  madder: { tex: () => P.texCloth(21, 'madder'), tile: 2, side: THREE.DoubleSide },
  weld: { tex: () => P.texCloth(31, 'weld'), tile: 2, side: THREE.DoubleSide },
  undyed: { tex: () => P.texCloth(41, 'undyed'), tile: 2, side: THREE.DoubleSide },
  thatch: { tex: () => P.texThatch(12), tile: 2 },
  slate: { tex: () => P.texSlate(13), tile: 2 },
  turf: { tex: () => P.texThatch(22, 'turf'), tile: 2 },
  shingle: { tex: () => P.texSlate(23, 'shingle'), tile: 2 },
  fur: { tex: () => P.texFur(14), tile: 2 },
  wool: { tex: () => P.texSimple(36, 'mud', 16, 0.3, 0.7, 3), tile: 0.5 },
  furPale: { tex: () => P.texFur(17, 'bone'), tile: 2 },
  furDark: { tex: () => P.texFur(24, 'mud'), tile: 2 },
  moss: { tex: () => P.texFur(34, 'moss'), tile: 2 },
  rope: { tex: () => P.texRope(15), tile: 0.5 },
  iron: { tex: () => P.texSimple(16, 'iron', 32), tile: 1 },
  bark: { tex: () => P.texBark(16), tile: 1 },
  tile: { tex: () => P.texTile(17), tile: 2 },
  bone: { tex: () => P.texBone(18), tile: 2 },
  fossil: { tex: () => P.texBone(28, 'rock'), tile: 2 },
  hay: { tex: () => P.texThatch(32, 'hay'), tile: 2 },
  salt: { tex: () => P.texSimple(33, 'salt', 64, 0.3, 0.9), tile: 2 },
  mud: { tex: () => P.texMud(3), tile: 4 },
  gravel: { tex: () => P.texGravel(4), tile: 4 },
  terracotta: { tex: () => P.texSimple(34, 'terracotta', 32), tile: 1 },
  skin: { tex: () => P.texSimple(35, 'skin', 16, 0.4, 0.8, 2), tile: 0.3 },
  sleeve: { tex: () => P.texFur(36, 'sleeve', 32), tile: 0.5 },
  paper: { tex: () => P.texSimple(37, 'paper', 32, 0.5, 0.95, 3), tile: 1 },
  ceramic: { tex: () => P.texSimple(38, 'whiteLime', 16, 0.5, 0.95), tile: 0.5 },
  wattle: { tex: () => P.texThatch(42, 'darkwood'), tile: 1.5 },
  plank: { tex: () => P.texPlanks(48, 'wood', 64, 16), tile: 2 },
  vatIndigo: { tex: () => P.texSimple(39, 'indigo', 32, 0.1, 0.5), tile: 1 },
};

const texCache = new Map<string, THREE.Texture>();
const matCache = new Map<string, THREE.MeshLambertMaterial>();

export function makeTexture(t: P.Tex, repeat = true): THREE.DataTexture {
  const tex = new THREE.DataTexture(t.data, t.w, t.h, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export function tileOf(name: string) { return DEFS[name]?.tile ?? 2; }

export function texture(name: string): THREE.Texture {
  let t = texCache.get(name);
  if (!t) { t = makeTexture(DEFS[name].tex()); texCache.set(name, t); }
  return t;
}

/** Shared lantern uniform so every Lambert material is lit warmly by the lantern. */
export const lanternUniform = { value: new THREE.Vector4(0, -1000, 0, 0) };
export const caveDarkUniform = { value: 0 };

export function patchLantern(m: THREE.Material) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLantern = lanternUniform;
    // (instanced meshes carry their own per-instance matrix)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n#ifdef USE_INSTANCING\nvWP = (modelMatrix * instanceMatrix * vec4(transformed,1.0)).xyz;\n#else\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform vec4 uLantern;')
      .replace('#include <opaque_fragment>', `
        { float ld = length(vWP - uLantern.xyz); float lf = uLantern.w * max(0.0, 1.0 - ld/10.0); lf *= lf;
          outgoingLight += diffuseColor.rgb * vec3(1.0,0.7,0.4) * lf * 1.5; }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'lantern';
}

export function mat(name: string, opts: { vertexColors?: boolean; emissive?: number } = {}): THREE.MeshLambertMaterial {
  const key = name + (opts.vertexColors ? ':vc' : '') + (opts.emissive ? ':e' + opts.emissive : '');
  let m = matCache.get(key);
  if (m) return m;
  const d = DEFS[name];
  if (!d) throw new Error('unknown material ' + name);
  m = new THREE.MeshLambertMaterial({ map: texture(name), side: d.side ?? THREE.FrontSide, vertexColors: !!opts.vertexColors });
  if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveMap = texture(name); }
  if (d.alphaTest) m.alphaTest = d.alphaTest;
  patchLantern(m);
  matCache.set(key, m);
  return m;
}

export function plainMat(color: number, emissive = 0): THREE.MeshLambertMaterial {
  const key = 'plain' + color + ':' + emissive;
  let m = matCache.get(key);
  if (m) return m;
  m = new THREE.MeshLambertMaterial({ color, emissive });
  patchLantern(m);
  matCache.set(key, m);
  return m;
}

// ------------------------------------------------------------------ terrain
let terrainArray: THREE.DataArrayTexture | null = null;
export const TERRAIN_LAYERS = ['sedge', 'olive', 'mud', 'gravel', 'rock', 'path'];
function terrainTextures(): THREE.DataArrayTexture {
  if (terrainArray) return terrainArray;
  const layers = [P.texSedge(1), P.texOlive(2), P.texMud(3), P.texGravel(4), P.texRock(5), P.texPath(6)];
  const S = 128;
  const data = new Uint8Array(S * S * 4 * layers.length);
  layers.forEach((l, i) => data.set(l.data, i * S * S * 4));
  const t = new THREE.DataArrayTexture(data, S, S, layers.length);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.generateMipmaps = true;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  terrainArray = t;
  return t;
}

let terrainMat: THREE.MeshLambertMaterial | null = null;
export function terrainMaterial(): THREE.MeshLambertMaterial {
  if (terrainMat) return terrainMat;
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const arr = terrainTextures();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tLayers = { value: arr };
    sh.uniforms.uLantern = lanternUniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aW0; attribute vec3 aW1; attribute vec2 aUv; attribute float aH;
        varying vec3 vW0; varying vec3 vW1; varying vec2 vTUv; varying vec3 vNrm; varying float vH; varying vec3 vWP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vW0 = aW0; vW1 = aW1; vTUv = aUv; vNrm = normal; vH = aH;`)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray tLayers; uniform vec4 uLantern;
        varying vec3 vW0; varying vec3 vW1; varying vec2 vTUv; varying vec3 vNrm; varying float vH; varying vec3 vWP;
        float bay(vec2 p){ vec2 q = mod(floor(p), 4.0); float a = mod(q.x + q.y*2.0, 4.0); return (fract(sin(dot(floor(p), vec2(12.9898,78.233)))*43758.5453) + a*0.25)*0.5; }`)
      .replace('#include <map_fragment>', `
        vec2 uvT = vTUv / 4.0;
        // triplanar-ish for steep rock: sample with the dominant horizontal axis
        vec3 an = abs(normalize(vNrm));
        vec2 uvR = an.x > an.z ? vec2(vTUv.y, -vH) / 4.0 : vec2(vTUv.x, -vH) / 4.0;
        if (an.y > 0.75) uvR = uvT;
        float w[6]; w[0]=vW0.x; w[1]=vW0.y; w[2]=vW0.z; w[3]=vW1.x; w[4]=vW1.y; w[5]=vW1.z;
        // dithered hard transitions (pixel-art blend): jitter weights by a stable screen-space pattern
        float j = bay(vTUv * 32.0) * 0.35;
        int best = 0; float bv = -1.0; int second = 0; float sv = -1.0;
        for (int i = 0; i < 6; i++) { float v = w[i] + (i==int(mod(floor(vTUv.x*8.0)+floor(vTUv.y*8.0),6.0)) ? 0.0 : 0.0);
          if (v > bv) { sv = bv; second = best; bv = v; best = i; } else if (v > sv) { sv = v; second = i; } }
        int pick = (bv - sv) < j ? second : best;
        vec4 tc = texture(tLayers, vec3(pick == 4 ? uvR : uvT, float(pick)));
        diffuseColor.rgb *= tc.rgb;`)
      .replace('#include <opaque_fragment>', `
        { float ld = length(vWP - uLantern.xyz); float lf = uLantern.w * max(0.0, 1.0 - ld/10.0); lf *= lf;
          outgoingLight += diffuseColor.rgb * vec3(1.0,0.7,0.4) * lf * 1.5; }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'terrain-splat';
  terrainMat = m;
  return m;
}

// -------------------------------------------------------------------- water
export const waterUniforms = {
  uTime: { value: 0 },
  uSky: { value: new THREE.Color(0.75, 0.82, 0.82) },
  uDeep: { value: new THREE.Color(0.18, 0.26, 0.24) },
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
  uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
  uAmb: { value: new THREE.Color(0.5, 0.55, 0.55) },
  uLantern: lanternUniform,
};
let waterMat: THREE.ShaderMaterial | null = null;
export function waterMaterial(): THREE.ShaderMaterial {
  if (waterMat) return waterMat;
  waterMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    vertexShader: /* glsl */`
      #include <common>
      #include <fog_pars_vertex>
      attribute float aDepth; attribute vec2 aFlow; attribute vec3 aTint; attribute vec2 aUv;
      varying float vDepth; varying vec2 vFlow; varying vec3 vTint; varying vec2 vUv; varying vec3 vWP;
      void main(){
        vDepth = aDepth; vFlow = aFlow; vTint = aTint; vUv = aUv;
        vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime; uniform vec3 uSky; uniform vec3 uDeep; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmb; uniform vec4 uLantern;
      varying float vDepth; varying vec2 vFlow; varying vec3 vTint; varying vec2 vUv; varying vec3 vWP;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
      void main(){
        // quantise to the texel grid (32/m) so ripples read as pixel clusters
        vec2 p = floor(vUv * 16.0) / 16.0;
        vec2 fl = vFlow * uTime;
        float r1 = vn(p * vec2(1.3, 3.2) - fl * 1.1 + vec2(uTime*0.05, 0.0));
        float r2 = vn(p * vec2(3.1, 1.2) - fl * 1.6 - vec2(0.0, uTime*0.07));
        float rip = r1 * 0.6 + r2 * 0.4;
        vec3 V = normalize(cameraPosition - vWP);
        float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
        float shallow = clamp(vDepth / 1.4, 0.0, 1.0);
        vec3 deep = mix(uDeep * 1.6, uDeep, shallow) * vTint;
        vec3 col = mix(deep * (uAmb + uSunCol*0.35), uSky, clamp(0.35 + fres*0.6 + (rip-0.5)*0.3, 0.0, 1.0));
        // broken pale highlights
        float glint = step(0.84 - fres*0.08, rip) * step(0.2, uSunDir.y);
        col = mix(col, vec3(0.93,0.95,0.92)*uSunCol, glint*0.7);
        // pale edge foam / reflective margin in the shallows
        float edge = 1.0 - smoothstep(0.02, 0.18, vDepth);
        col = mix(col, uSky*1.06, edge*0.55);
        float a = mix(0.55, 0.92, shallow) ;
        a = max(a, fres*0.9);
        float ld = length(vWP - uLantern.xyz); float lf = uLantern.w * max(0.0, 1.0 - ld/10.0);
        col += vec3(1.0,0.7,0.4) * lf * lf * 0.6;
        gl_FragColor = vec4(col, a);
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true,
  });
  for (const k of Object.keys(waterUniforms)) (waterMat.uniforms as any)[k] = (waterUniforms as any)[k];
  return waterMat;
}

// ---------------------------------------------------------------------- sky
export const skyUniforms = {
  uZenith: { value: new THREE.Color(0.33, 0.56, 0.72) },
  uHorizon: { value: new THREE.Color(0.78, 0.84, 0.82) },
  uSunDir: { value: new THREE.Vector3(0.4, 0.6, -0.5) },
  uSunCol: { value: new THREE.Color(1, 0.96, 0.86) },
  uTime: { value: 0 },
  uCloud: { value: new THREE.Color(0.95, 0.95, 0.92) },
  uCloudShade: { value: new THREE.Color(0.62, 0.68, 0.72) },
  uStars: { value: 0 },
  uRes: { value: new THREE.Vector2(480, 270) },
};
export function skyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uZenith, uHorizon, uSunDir, uSunCol, uCloud, uCloudShade; uniform float uTime, uStars; uniform vec2 uRes;
      varying vec3 vDir;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<5;i++){ s+=a*vn(p); p*=2.03; a*=0.5;} return s; }
      float bay(vec2 p){ vec2 q = mod(floor(p), 4.0); return mod(q.x*2.0 + q.y*3.0 + floor(q.x*q.y), 4.0)/4.0; }
      void main(){
        vec3 d = normalize(vDir);
        float y = d.y;
        float t = pow(clamp(y, 0.0, 1.0), 0.55);
        vec3 col = mix(uHorizon, uZenith, t);
        if (y < 0.0) col = uHorizon * (1.0 + y*0.6);
        // banded, dithered gradient so the sky reads as painted steps
        float bands = 14.0;
        float b = bay(gl_FragCoord.xy) / bands;
        col = floor(col * bands + b * bands * 0.9) / bands;
        // sun
        float sd = dot(d, normalize(uSunDir));
        col = mix(col, uSunCol * 1.2, smoothstep(0.9993, 0.9997, sd));
        col += uSunCol * pow(max(sd, 0.0), 60.0) * 0.18;
        // clouds on a plane
        if (y > 0.02) {
          vec2 cp = d.xz / (y + 0.12) * 1.4 + vec2(uTime * 0.006, uTime * 0.002);
          float c = fbm(cp);
          float cov = smoothstep(0.52, 0.62, c + bay(gl_FragCoord.xy)*0.03);
          float under = fbm(cp + normalize(d.xz + 1e-4) * 0.09);
          float shade = step(0.6, under) * step(0.58, c) * (1.0 - step(0.7, c + 0.08 * bay(gl_FragCoord.xy)));
          vec3 cc = mix(uCloud, uCloudShade, shade * 0.85);
          col = mix(col, cc, cov * smoothstep(0.02, 0.12, y));
        }
        // stars
        if (uStars > 0.0 && y > 0.05) { vec2 sp = floor(d.xz / (y+0.3) * 220.0); float s = step(0.9965, h21(sp)); col += vec3(s) * uStars * 0.8; }
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
  });
}

export { spriteUniforms };
