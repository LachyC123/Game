// Time of day, sun/hemisphere lighting, sky colours, fog and wind.
import * as THREE from 'three';
import { skyUniforms, waterUniforms, spriteUniforms, skyMaterial } from './materials';
import { clamp, smoothstep, lerp } from '../core/math';
import type { WorldGen } from '../world/worldgen';

export const DAY_LENGTH = 2400; // seconds of play per day
export const START_TIME = DAY_LENGTH * 0.32; // a bright morning

const lin = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

export class Atmosphere {
  sun = new THREE.DirectionalLight(0xffffff, 2.4);
  hemi = new THREE.HemisphereLight(0x9fb8b8, 0x5a5a3a, 1.1);
  sky: THREE.Mesh;
  fog = new THREE.Fog(0xc8d0c8, 60, 900);
  wind = new THREE.Vector2(1, 0.3);
  windStrength = 1;
  sunDir = new THREE.Vector3();
  dayFrac = 0;
  darkness = 0; // 0 day .. 1 night
  private zen = new THREE.Color(); private hor = new THREE.Color(); private haze = new THREE.Color();
  enclosure = 0; // 0 open sky .. 1 deep underground (driven by the player's surroundings)

  constructor(scene: THREE.Scene, shadows: boolean, private farDist: number) {
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 24, 16), skyMaterial());
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);
    scene.add(this.sun, this.sun.target, this.hemi);
    scene.fog = this.fog;
    this.sun.castShadow = shadows;
    const s = this.sun.shadow;
    s.mapSize.set(2048, 2048);
    s.camera.left = -70; s.camera.right = 70; s.camera.top = 70; s.camera.bottom = -70;
    s.camera.near = 1; s.camera.far = 400;
    s.bias = -0.0008; s.normalBias = 0.04;
  }

  update(time: number, dt: number, cam: THREE.Vector3, world: WorldGen) {
    const t = ((time / DAY_LENGTH) % 1 + 1) % 1;
    this.dayFrac = t;
    // the dome travels with the eye; the world goes on for ever, the sky must not end at the origin
    this.sky.position.copy(cam);
    // sun path: rises in the east (+x), sets in the west, leaning south (+z)
    const ang = (t - 0.25) * Math.PI * 2;
    const elev = Math.sin(ang);
    this.sunDir.set(Math.cos(ang) * 0.85, elev, 0.42).normalize();
    const day = smoothstep(-0.12, 0.25, elev);
    const golden = smoothstep(0.35, 0.05, Math.abs(elev)) * smoothstep(-0.15, 0.02, elev);
    this.darkness = 1 - day;

    // province sky
    const b = world.provinceAt(cam.x, cam.z);
    const z = [0, 0, 0], h = [0, 0, 0], hz = [0, 0, 0];
    for (let i = 0; i < b.cells.length; i++) {
      const sk = b.cells[i].type.sky, w = b.weights[i];
      for (let k = 0; k < 3; k++) { z[k] += sk.zenith[k] * w; h[k] += sk.horizon[k] * w; hz[k] += sk.haze[k] * w; }
    }
    const night = [0.035, 0.05, 0.085], nightH = [0.07, 0.09, 0.12];
    const gold = [0.95, 0.62, 0.42];
    const mixc = (a: number[], bb: number[], k: number) => a.map((v, i) => lerp(v, bb[i], k));
    let Z = mixc(night, z, day), Hc = mixc(nightH, h, day), HZ = mixc(nightH, hz, day);
    Hc = mixc(Hc, gold, golden * 0.55); HZ = mixc(HZ, gold, golden * 0.35);
    this.zen.copy(lin(Z[0], Z[1], Z[2])); this.hor.copy(lin(Hc[0], Hc[1], Hc[2])); this.haze.copy(lin(HZ[0], HZ[1], HZ[2]));
    skyUniforms.uZenith.value.copy(this.zen); skyUniforms.uHorizon.value.copy(this.hor);
    skyUniforms.uSunDir.value.copy(this.sunDir);
    skyUniforms.uSunCol.value.copy(lin(1, lerp(0.95, 0.7, golden), lerp(0.85, 0.5, golden)));
    skyUniforms.uTime.value = time;
    skyUniforms.uCloud.value.copy(lin(lerp(0.25, 0.96, day), lerp(0.27, lerp(0.95, 0.8, golden), day), lerp(0.32, lerp(0.92, 0.72, golden), day)));
    skyUniforms.uCloudShade.value.copy(lin(lerp(0.12, 0.74, day), lerp(0.14, lerp(0.78, 0.66, golden), day), lerp(0.2, lerp(0.84, 0.64, golden), day)));
    skyUniforms.uStars.value = smoothstep(0.1, 0.6, this.darkness);

    // underground / enclosed: the fog becomes darkness
    const enc = this.enclosure;
    this.fog.color.copy(this.haze).lerp(new THREE.Color(0.012, 0.014, 0.013), enc);
    this.fog.near = lerp(40, 4, enc);
    this.fog.far = lerp(this.farDist, 70, enc);

    // lights
    const sunCol = lin(1, lerp(0.95, 0.72, golden), lerp(0.86, 0.55, golden));
    this.sun.color.copy(sunCol);
    this.sun.intensity = 2.6 * smoothstep(-0.05, 0.2, elev) * (1 - enc * 0.6);
    const moon = (1 - day) * 0.25;
    this.hemi.color.copy(lin(lerp(0.12, 0.62, day), lerp(0.16, 0.74, day), lerp(0.26, 0.78, day)));
    this.hemi.groundColor.copy(lin(lerp(0.05, 0.42, day), lerp(0.06, 0.4, day), lerp(0.08, 0.28, day)));
    this.hemi.intensity = (1.25 + moon) * (1 - enc * 0.94);
    // keep the shadow camera on the player
    const sd = this.sunDir.y > 0.02 ? this.sunDir : new THREE.Vector3(0.3, 0.6, 0.2).normalize();
    this.sun.position.set(cam.x + sd.x * 200, cam.y + sd.y * 200, cam.z + sd.z * 200);
    this.sun.target.position.set(cam.x, cam.y, cam.z);
    // snap shadow camera to texels to avoid shimmer
    this.sun.target.updateMatrixWorld();

    // wind: slow veering plus gusts
    const wa = 0.6 + Math.sin(time * 0.003) * 0.8 + Math.sin(time * 0.011) * 0.3;
    const gust = 0.7 + 0.35 * Math.sin(time * 0.21) + 0.25 * Math.sin(time * 0.53 + 1.3) + 0.15 * Math.sin(time * 1.7);
    let windy = 1;
    for (let i = 0; i < b.cells.length; i++) windy += (b.cells[i].type.windiness - 1) * b.weights[i];
    this.windStrength = clamp(gust * windy, 0.2, 2) * (1 - enc);
    this.wind.set(Math.cos(wa), Math.sin(wa)).multiplyScalar(this.windStrength);

    // shader uniforms
    spriteUniforms.uTime.value = time; spriteUniforms.uWind.value.copy(this.wind);
    spriteUniforms.uSunDir.value.copy(this.sunDir);
    spriteUniforms.uSunCol.value.copy(sunCol).multiplyScalar(this.sun.intensity / 2.6 * 1.1);
    spriteUniforms.uAmb.value.copy(this.hemi.color).multiplyScalar(this.hemi.intensity * 0.6);
    waterUniforms.uTime.value = time;
    waterUniforms.uSky.value.copy(this.hor).lerp(this.zen, 0.25).multiplyScalar(lerp(0.15, 1, 1 - enc));
    waterUniforms.uSunDir.value.copy(this.sunDir);
    waterUniforms.uSunCol.value.copy(sunCol).multiplyScalar(this.sun.intensity / 2.6);
    waterUniforms.uAmb.value.copy(this.hemi.color).multiplyScalar(this.hemi.intensity * 0.6);
    void dt;
  }

  clock(time: number): string {
    const t = ((time / DAY_LENGTH) % 1 + 1) % 1;
    const hh = Math.floor(t * 24), mm = Math.floor((t * 24 - hh) * 60);
    return `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
  }
}
