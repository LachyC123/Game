// Walking figures (other searchers and the people who follow you), drawn with one instanced
// mesh per body part. Twenty or a hundred people cost the same dozen draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mat, plainMat } from '../render/materials';
import type { Look } from '../world/searchers';

export type BodyPose = 'stand' | 'sit' | 'call' | 'kneel' | 'walk';

export interface Body {
  x: number; y: number; z: number; yaw: number;
  pose: BodyPose;
  /** 0..1 how much of a walking stride is showing */
  walk: number;
  phase: number;
  look: Look;
  /** seconds offset so idle motion is not in step */
  idle: number;
}

interface Part { mesh: THREE.InstancedMesh; color: (l: Look) => number }

const m4 = new THREE.Matrix4(), m5 = new THREE.Matrix4(), mRoot = new THREE.Matrix4();
const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
const col = new THREE.Color();
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
const WHITE = new THREE.Color(1, 1, 1);

function shade(c: number, k: number) { col.setHex(c).multiplyScalar(k); return col.getHex(); }

export class PeopleRenderer {
  root = new THREE.Group();
  private cap = 0;
  private parts: Record<string, Part> = {};
  private geos: Record<string, THREE.BufferGeometry> = {};

  constructor() {
    const g = this.geos;
    g.coat = new THREE.CylinderGeometry(0.17, 0.3, 0.92, 9).translate(0, 0.9, 0);
    g.collar = new THREE.CylinderGeometry(0.15, 0.2, 0.09, 9).translate(0, 1.33, 0);
    // the nose is skin, so it reads by its shading rather than as a dark mark (which looked like an open mouth)
    g.head = mergeGeometries([
      new THREE.SphereGeometry(0.125, 9, 7).translate(0, 1.5, -0.01),
      new THREE.BoxGeometry(0.032, 0.05, 0.04).translate(0, 1.475, -0.13),
    ]);
    // two dark eyes, enough at this pixel scale to give a face a direction
    g.eyes = mergeGeometries([
      new THREE.BoxGeometry(0.032, 0.024, 0.02).translate(-0.047, 1.512, -0.124),
      new THREE.BoxGeometry(0.032, 0.024, 0.02).translate(0.047, 1.512, -0.124),
    ]);
    // hoods and hair are open at the front (-z) so the face shows
    const OPEN = 1.7;
    g.hood = mergeGeometries([
      new THREE.SphereGeometry(0.16, 10, 7, Math.PI * 1.5 + OPEN / 2, Math.PI * 2 - OPEN, 0, Math.PI * 0.62).translate(0, 1.52, 0.015),
      new THREE.SphereGeometry(0.162, 10, 3, 0, Math.PI * 2, 0, Math.PI * 0.22).translate(0, 1.52, 0.015),
      new THREE.CylinderGeometry(0.15, 0.21, 0.2, 10, 1, true, Math.PI + OPEN / 2, Math.PI * 2 - OPEN).translate(0, 1.39, 0.02),
    ]);
    g.brim = mergeGeometries([
      new THREE.CylinderGeometry(0.26, 0.26, 0.025, 12).translate(0, 1.6, 0),
      new THREE.CylinderGeometry(0.115, 0.13, 0.14, 9).translate(0, 1.68, 0),
    ]);
    g.hair = mergeGeometries([
      new THREE.SphereGeometry(0.134, 10, 4, 0, Math.PI * 2, 0, Math.PI * 0.3).translate(0, 1.505, 0.01),
      new THREE.SphereGeometry(0.134, 10, 7, Math.PI * 1.5 + 1.4, Math.PI * 2 - 2.8, 0, Math.PI * 0.62).translate(0, 1.505, 0.012),
    ]);
    g.cap = new THREE.SphereGeometry(0.142, 9, 7, 0, Math.PI * 2, 0, Math.PI * 0.42).translate(0, 1.53, 0.005);
    // a leg hangs from its hip pivot, boot at the bottom
    g.leg = mergeGeometries([
      new THREE.BoxGeometry(0.12, 0.47, 0.13).translate(0, -0.235, 0),
      new THREE.BoxGeometry(0.125, 0.07, 0.21).translate(0, -0.47, -0.035),
    ]);
    g.arm = mergeGeometries([
      new THREE.BoxGeometry(0.095, 0.47, 0.105).translate(0, -0.235, 0),
      new THREE.BoxGeometry(0.08, 0.09, 0.08).translate(0, -0.5, 0),
    ]);
    g.staff = new THREE.CylinderGeometry(0.02, 0.026, 1.75, 5);
    g.lantern = mergeGeometries([new THREE.BoxGeometry(0.11, 0.15, 0.11), new THREE.BoxGeometry(0.02, 0.08, 0.02).translate(0, 0.11, 0)]);
    g.pack = mergeGeometries([new THREE.BoxGeometry(0.3, 0.36, 0.15).translate(0, 1.04, 0.2), new THREE.CylinderGeometry(0.07, 0.07, 0.34, 7).rotateZ(Math.PI / 2).translate(0, 1.27, 0.2)]);
    this.grow(64);
  }

  private grow(n: number) {
    for (const p of Object.values(this.parts)) { this.root.remove(p.mesh); p.mesh.dispose(); }
    this.cap = n;
    const cloth = mat('undyed'), skin = mat('skin'), wood = mat('darkwood');
    const mk = (geo: string, m: THREE.Material, color: (l: Look) => number, count = n, shadow = true): Part => {
      const mesh = new THREE.InstancedMesh(this.geos[geo], m, count);
      mesh.frustumCulled = false; // people move; their bounds are not worth tracking
      mesh.castShadow = shadow; mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, col.setHex(0xffffff));
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      this.root.add(mesh);
      return { mesh, color };
    };
    // the cloth texture is pale, so instance colours read as dyed cloth
    const k = 1.45;
    this.parts = {
      coat: mk('coat', cloth, l => shade(l.coat, k)),
      collar: mk('collar', cloth, l => shade(l.trim, k), n, false),
      eyes: mk('eyes', skin, l => col.setHex(l.skin).multiplyScalar(0.45).getHex(), n, false),
      head: mk('head', skin, l => col.setHex(l.skin).lerp(WHITE, 0.5).getHex(), n, false),
      hood: mk('hood', cloth, l => shade(l.hatCol, k), n, false),
      brim: mk('brim', cloth, l => shade(l.hatCol, k * 0.9), n, false),
      hair: mk('hair', cloth, l => shade(l.hair, 1.6), n, false),
      cap: mk('cap', cloth, l => shade(l.hatCol, k), n, false),
      legL: mk('leg', cloth, l => shade(l.legs, 1.5)),
      legR: mk('leg', cloth, l => shade(l.legs, 1.5)),
      armL: mk('arm', cloth, l => shade(l.coat, k * 0.85), n, false),
      armR: mk('arm', cloth, l => shade(l.coat, k * 0.85), n, false),
      staff: mk('staff', wood, () => 0xffffff, n, false),
      lantern: mk('lantern', plainMat(0x6b5a3a, 0xc98a3a), () => 0xffffff, n, false),
      pack: mk('pack', cloth, l => shade(0x6b5640 + (l.trim & 0x0f0f0f), 1.4), n, false),
    };
  }

  /** Draw everyone this frame. */
  draw(bodies: Body[], time: number) {
    if (bodies.length > this.cap) this.grow(Math.max(bodies.length + 16, this.cap * 2));
    const P = this.parts;
    for (const p of Object.values(P)) p.mesh.count = bodies.length;
    bodies.forEach((b, i) => {
      const L = b.look;
      const t = time + b.idle;
      // ---- pose
      let lift = 0, lean = 0, legL = 0, legR = 0, armL = 0.05, armR = 0.05, rollA = 0.08, bob = 0;
      const w = b.walk;
      const sw = Math.sin(b.phase);
      if (b.pose === 'sit') { lift = -0.47; lean = -0.12; legL = legR = 1.45; armL = armR = 0.75; rollA = 0.2; }
      else if (b.pose === 'kneel') { lift = -0.3; lean = 0.32; legL = 1.25; legR = 0.35; armL = 0.9; armR = 0.6; }
      else if (b.pose === 'call') { armR = 2.45 + Math.sin(t * 3.1) * 0.22; armL = 0.1; lean = -0.06; }
      else {
        // standing / walking
        legL = sw * 0.55 * w; legR = -sw * 0.55 * w;
        armL = -sw * 0.42 * w + 0.05; armR = sw * 0.42 * w + 0.05;
        bob = Math.abs(Math.cos(b.phase)) * 0.035 * w;
        lean = 0.06 * w + Math.sin(t * 0.7) * 0.012 * (1 - w);
      }
      if (b.pose !== 'walk' && b.pose !== 'stand') bob = 0;
      // ---- root
      sc.set(L.stout, L.height, L.stout);
      e.set(lean, b.yaw, 0, 'YXZ'); q.setFromEuler(e);
      v.set(b.x, b.y + lift + bob, b.z);
      mRoot.compose(v, q, sc);
      const put = (name: string, local: THREE.Matrix4 | null, show = true) => {
        const part = P[name];
        if (!show) { part.mesh.setMatrixAt(i, HIDE); return; }
        part.mesh.setMatrixAt(i, local ? m5.multiplyMatrices(mRoot, local) : mRoot);
        part.mesh.setColorAt(i, col.setHex(part.color(L)));
      };
      put('coat', null); put('collar', null); put('head', null); put('eyes', null);
      put('hood', null, L.hat === 'hood'); put('brim', null, L.hat === 'brim');
      put('hair', null, L.hat === 'bare' || L.hat === 'brim'); put('cap', null, L.hat === 'cap');
      put('pack', null, L.pack);
      const limb = (x: number, y: number, rx: number, rz: number) => {
        e.set(rx, 0, rz, 'XYZ'); q.setFromEuler(e); v.set(x, y, 0); sc.set(1, 1, 1);
        return m4.compose(v, q, sc);
      };
      put('legL', limb(-0.085, 0.5, legL, 0)); put('legR', limb(0.085, 0.5, legR, 0));
      const aL = limb(-0.215, 1.3, armL, -rollA).clone();
      const aR = limb(0.215, 1.3, armR, rollA).clone();
      put('armL', aL); put('armR', aR);
      // the staff is planted beside the right hand; the lantern hangs from the left
      if (L.staff) {
        const m = aR.clone().multiply(m4.makeTranslation(0, -0.5, 0)).multiply(new THREE.Matrix4().makeRotationX(-armR * 0.85));
        put('staff', m.multiply(m4.makeTranslation(0.02, 0.33, -0.06)));
      } else put('staff', null, false);
      if (L.lantern) {
        const m = aL.clone().multiply(m4.makeTranslation(0, -0.56, 0)).multiply(new THREE.Matrix4().makeRotationX(-armL + Math.sin(t * 2.3) * 0.08 * (1 + w)));
        put('lantern', m.multiply(m4.makeTranslation(0, -0.1, -0.02)));
      } else put('lantern', null, false);
    });
    for (const p of Object.values(P)) { p.mesh.instanceMatrix.needsUpdate = true; if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true; }
  }
}
