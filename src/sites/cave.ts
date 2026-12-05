// Caves (the rift beneath the Reach, and generated sinkholes): mesh arrives from a
// worker; pools, light from openings and drips are added here.
import * as THREE from 'three';
import { SiteBuilder, SiteCtx, SiteInstance, waterSheet } from './core';
import type { SitePlan } from '../world/types';
import type { CaveDef } from '../world/shapes';
import { mat } from '../render/materials';
import { Rng } from '../core/rng';

/** A soft shaft of daylight falling through an opening. */
export function lightShaft(x: number, yTop: number, z: number, yBot: number, r0: number, r1: number, strength = 0.22): THREE.Mesh {
  const g = new THREE.CylinderGeometry(r0, r1, yTop - yBot, 12, 1, true);
  const m = new THREE.ShaderMaterial({
    uniforms: { uS: { value: strength } },
    // thin haze: faint where the shaft wall is seen edge-on, fades out close to the eye (standing in
    // it should not grey the view) and toward its foot; both walls add, so each carries half
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; varying float vD; void main(){ vY = uv.y; vec4 wp = modelMatrix*vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vec3 d = cameraPosition - wp.xyz; vD = length(d); vV = d / vD; gl_Position = projectionMatrix*viewMatrix*wp; }',
    fragmentShader: 'uniform float uS; varying float vY; varying vec3 vN; varying vec3 vV; varying float vD; void main(){ float edge = pow(abs(dot(vN, vV)), 2.5); float a = 0.5 * uS * edge * smoothstep(0.0, 0.7, vY) * smoothstep(1.5, 9.0, vD); gl_FragColor = vec4(vec3(1.0,0.95,0.82)*a, 1.0); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, (yTop + yBot) / 2, z);
  mesh.renderOrder = 5;
  return mesh;
}

export function buildCave(plan: SitePlan, ctx: SiteCtx): SiteInstance {
  const b = new SiteBuilder(plan, ctx, 0, 0);
  const def = plan.params.cave as CaveDef;
  const rng = new Rng(plan.seed);
  let alive = true;
  let colliderAdded: ReturnType<typeof ctx.col.make> | null = null;
  ctx.requestCave(plan.id, plan.x, plan.z).then((c) => {
    if (!alive || !c) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(c.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(c.nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(c.col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(c.uv, 2));
    g.setIndex(new THREE.BufferAttribute(c.index, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat(plan.params.rock ?? 'caveRock', { vertexColors: true }));
    m.receiveShadow = true;
    b.group.add(m);
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(c.pos.slice(), 3));
    cg.setIndex(new THREE.BufferAttribute(c.index.slice(), 1));
    colliderAdded = ctx.col.make(plan.id + ':cave', cg, new THREE.Matrix4(), 'site', 'stone');
    ctx.col.add(colliderAdded);
    inst.colliders.push(colliderAdded);
    ready = true;
  });
  let ready = false;
  // underground pools
  for (const wd of plan.waters) {
    const sheet = waterSheet(0, 0, wd.minX, wd.maxX, wd.minZ, wd.maxZ, 0.5, (x, z) => wd.level(x, z, 0), 1.4, [0, 0], [0.7, 0.85, 0.9]);
    if (sheet) b.group.add(sheet);
  }
  // light falling through openings
  for (const o of (plan.params.openings ?? []) as { x: number; z: number; top: number; bottom: number; r0: number; r1: number; s?: number }[]) {
    b.group.add(lightShaft(o.x, o.top, o.z, o.bottom, o.r0, o.r1, o.s));
  }
  // a few mineral glints that catch the lantern, and stalactite drips
  const drips: THREE.Vector3[] = [];
  for (let k = 0; k < Math.min(12, def.route.length); k++) {
    const p = def.route[rng.int(0, def.route.length - 1)];
    drips.push(new THREE.Vector3(p.x + rng.range(-1, 1), p.y + 2.2, p.z + rng.range(-1, 1)));
  }
  let dripT = 2;
  const inst = b.finish((dt, time, eye) => {
    dripT -= dt;
    if (dripT <= 0 && ready) {
      dripT = 0.6 + rng.next() * 2.5;
      let best: THREE.Vector3 | null = null, bd = 30;
      for (const d of drips) { const dd = d.distanceTo(eye); if (dd < bd) { bd = dd; best = d; } }
      if (best) ctx.audio.tone(best, 1400 + rng.next() * 900, 0.04, 0.12, 'sine', 0.002, 2);
    }
    plan.params.onUpdate?.(dt, time, eye, ctx);
  }, () => { alive = false; });
  inst.ready = () => ready;
  return inst;
}
