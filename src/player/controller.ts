// First-person walker: capsule physics, wading, currents, ladders, seats, squeezes,
// riding moving bodies, safe-footing memory and stuck recovery.
import * as THREE from 'three';
import { CollisionWorld, Collider } from './collision';
import type { Input } from './input';
import type { WorldGen } from '../world/worldgen';
import { Ladder, Seat, Zone, zoneHas } from './interact';
import { clamp, lerp, angleDiff } from '../core/math';
import type { Surf } from '../render/kit';

export interface PlayerEvents {
  hint(msg: string): void;
  step(surf: Surf | 'water' | 'shallow', speed: number): void;
  splash(strength: number): void;
  land(v: number): void;
}

export interface SafePoint { x: number; y: number; z: number; yaw: number }

const UP = new THREE.Vector3(0, 1, 0);

export class Player {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0; pitch = 0; roll = 0;
  radius = 0.3; height = 1.72; eye = 1.6;
  grounded = false;
  ground: Collider | null = null;
  groundSurf: Surf = 'grass';
  mode: 'walk' | 'climb' | 'sit' = 'walk';
  ladder: Ladder | null = null;
  seat: Seat | null = null;
  squeeze = 0; // 0..1
  waterDepth = 0;
  waterKind = '';
  lastSafe: SafePoint | null = null;
  private safeTimer = 0;
  private stepDist = 0;
  bob = 0;
  speedNow = 0;
  frozen = false;
  private hintCooldown = 0;
  fov = 70;
  sitT = 0;
  riding: Collider | null = null;
  headBob = false;
  reducedMotion = true;
  noclip = false;
  private seg = new THREE.Line3();

  constructor(private col: CollisionWorld, private world: WorldGen, private ev: PlayerEvents) {}

  eyePos(out = new THREE.Vector3()) {
    let e = this.eye - this.squeeze * 0.12;
    if (this.mode === 'sit') e = lerp(this.eye, 1.05, this.sitT);
    out.set(this.pos.x, this.pos.y + e, this.pos.z);
    if (this.headBob && !this.reducedMotion && this.mode === 'walk') out.y += Math.sin(this.bob * 2) * 0.035 * clamp(this.speedNow / 2, 0, 1);
    return out;
  }
  lookDir(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  teleport(x: number, y: number, z: number, yaw?: number) {
    this.pos.set(x, y, z); this.vel.set(0, 0, 0);
    if (yaw !== undefined) this.yaw = yaw;
    this.mode = 'walk'; this.ladder = null; this.seat = null; this.ground = null; this.riding = null;
  }

  startClimb(l: Ladder) {
    this.mode = 'climb'; this.ladder = l; this.vel.set(0, 0, 0);
    // project onto the ladder line
    const t = clamp((this.pos.y - l.bottom.y) / (l.top.y - l.bottom.y), 0, 1);
    this.pos.lerpVectors(l.bottom, l.top, t);
  }
  sit(s: Seat) { this.mode = 'sit'; this.seat = s; this.sitT = 0; this.vel.set(0, 0, 0); }

  hint(msg: string) { if (this.hintCooldown <= 0) { this.ev.hint(msg); this.hintCooldown = 3; } }

  /** Water at this column, unless it is a surface sheet far overhead (walking a cave under a river). */
  private waterHere(x: number, z: number, time: number) {
    const w = this.world.waterAt(x, z, time);
    if (w && this.pos.y < w.level - 2 && this.world.underground(x, this.pos.y + 1, z)) return null;
    return w;
  }

  update(dt: number, input: Input, zones: Iterable<Zone>, time: number, chunkReady: (x: number, z: number) => boolean) {
    this.hintCooldown -= dt;
    // ---- look
    const sens = input.s.sensitivity * 0.0022;
    this.yaw -= input.lookX * sens;
    this.pitch -= input.lookY * sens * (input.s.invertY ? -1 : 1);
    this.pitch = clamp(this.pitch, -1.45, 1.45);

    // ---- carried by a moving body
    if (this.ground && this.ground.moving && this.mode === 'walk') {
      const c = this.ground;
      const delta = new THREE.Matrix4().multiplyMatrices(c.matrix, new THREE.Matrix4().copy(c.prev).invert());
      this.pos.applyMatrix4(delta);
      const q = new THREE.Quaternion().setFromRotationMatrix(delta);
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
      this.yaw += e.y;
      this.riding = c;
    } else this.riding = null;

    // ---- zones
    let sq = 0;
    for (const z of zones) if (z.kind === 'squeeze' && zoneHas(z, this.pos)) sq = Math.max(sq, z.amount);
    this.squeeze = lerp(this.squeeze, sq, Math.min(1, dt * 4));
    if (!this.reducedMotion) this.roll = lerp(this.roll, this.squeeze * 0.12 * Math.sin(time * 0.7), dt * 3); else this.roll = 0;

    const mv = input.move();
    if (this.mode === 'sit') {
      this.sitT = Math.min(1, this.sitT + dt * 2);
      if (this.seat) { this.pos.x = this.seat.pos.x; this.pos.z = this.seat.pos.z; this.pos.y = this.seat.pos.y; }
      if (Math.abs(mv.x) + Math.abs(mv.y) > 0.3 && this.sitT > 0.6) { this.mode = 'walk'; this.seat = null; }
      return;
    }
    if (this.mode === 'climb' && this.ladder) { this.climb(dt, mv); return; }

    if (this.noclip) {
      const f = this.lookDir(), r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const sp = input.brisk() ? 60 : 12;
      this.pos.addScaledVector(f, mv.y * sp * dt).addScaledVector(r, mv.x * sp * dt);
      if (input.keys.has('Space')) this.pos.y += sp * dt;
      if (input.keys.has('KeyC')) this.pos.y -= sp * dt;
      return;
    }

    // never fall through ground that has not streamed in yet
    if (!chunkReady(this.pos.x, this.pos.z)) { this.frozen = true; this.vel.set(0, 0, 0); return; }
    this.frozen = false;

    // ---- water at the feet
    const w = this.waterHere(this.pos.x, this.pos.z, time);
    this.waterDepth = w ? Math.max(0, w.level - this.pos.y) : 0;
    this.waterKind = w?.kind ?? '';

    // ---- desired velocity
    let speed = input.brisk() ? 3.5 : 1.85;
    if (this.waterDepth > 0.08) speed *= lerp(1, 0.42, clamp(this.waterDepth / 0.9, 0, 1));
    if (this.waterDepth > 0.08) speed = Math.min(speed, 1.6);
    speed *= 1 - this.squeeze * 0.55;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const wantX = (-sy * mv.y + cy * mv.x) * speed, wantZ = (-cy * mv.y - sy * mv.x) * speed;
    const acc = this.grounded ? 10 : 2;
    this.vel.x = lerp(this.vel.x, wantX, Math.min(1, dt * acc));
    this.vel.z = lerp(this.vel.z, wantZ, Math.min(1, dt * acc));
    // currents push along their flow
    if (w && this.waterDepth > 0.05 && w.speed > 0.4) {
      const push = w.speed * clamp(this.waterDepth * 4, 0, 1) * (w.kind === 'river' ? 0.25 : 0.95);
      this.vel.x += w.flow.x * push * dt * 6; this.vel.z += w.flow.z * push * dt * 6;
      const cap = push + 0.3;
      const along = this.vel.x * w.flow.x + this.vel.z * w.flow.z;
      if (along < -0.1 && push > 1.2) { this.vel.x += w.flow.x * (-along) * 0.9; this.vel.z += w.flow.z * (-along) * 0.9; this.hint('The water drags hard at your legs.'); }
      void cap;
    }
    this.vel.y -= 19 * dt;
    if (this.vel.y < -30) this.vel.y = -30;

    // ---- integrate with substeps
    const prev = this.pos.clone();
    const steps = Math.max(1, Math.ceil(this.vel.length() * dt / 0.12));
    const sdt = dt / steps;
    let grounded = false; let ground: Collider | null = null;
    for (let s = 0; s < steps; s++) {
      const before = this.pos.clone();
      this.pos.addScaledVector(this.vel, sdt);
      this.seg.start.set(this.pos.x, this.pos.y + this.radius, this.pos.z);
      this.seg.end.set(this.pos.x, this.pos.y + this.height - this.radius, this.pos.z);
      const r = this.col.resolveCapsule(this.seg, this.radius);
      this.pos.set(this.seg.start.x, this.seg.start.y - this.radius, this.seg.start.z);
      // step up: a wall contact while walking on the ground may only be a low ledge (a rock
      // lip, a sill, the seam where cave floor meets turf). Retry the move lifted by a step;
      // keep it if it gets further and lands on walkable ground within the step height.
      if (r.wall && (this.grounded || grounded) && this.vel.y <= 0.01) {
        const want = new THREE.Vector3(this.vel.x * sdt, 0, this.vel.z * sdt);
        const got = Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
        if (want.length() > 1e-4 && got < want.length() * 0.6) {
          const STEP = 0.38;
          this.seg.start.set(before.x, before.y + STEP + this.radius, before.z);
          this.seg.end.set(before.x, before.y + STEP + this.height - this.radius, before.z);
          const up = this.col.resolveCapsule(this.seg, this.radius);
          if (!up.ceiling) {
            this.seg.start.add(want); this.seg.end.add(want);
            this.col.resolveCapsule(this.seg, this.radius);
            const sx = this.seg.start.x, sz = this.seg.start.z, sy = this.seg.start.y - this.radius;
            const g = this.col.groundBelow(sx, sy + 0.02, sz, STEP + 0.1);
            if (g && g.ny > 0.62 && Math.hypot(sx - before.x, sz - before.z) > got + want.length() * 0.3) {
              this.pos.set(sx, sy + 0.02 - g.dist, sz);
              grounded = true; ground = g.collider;
            }
          }
          this.seg.start.set(this.pos.x, this.pos.y + this.radius, this.pos.z);
          this.seg.end.set(this.pos.x, this.pos.y + this.height - this.radius, this.pos.z);
        }
      }
      if (r.ground) { grounded = true; ground = r.ground.collider; }
      if (r.ceiling && this.vel.y > 0) this.vel.y = 0;
      const moved = this.pos.clone().sub(before);
      if (grounded && this.vel.y < 0) this.vel.y = 0;
      void moved;
    }
    // stay glued to slopes/stairs when walking downhill
    if (!grounded && this.grounded && this.vel.y <= 0) {
      const g = this.col.groundBelow(this.pos.x, this.pos.y + 0.3, this.pos.z, 0.75);
      if (g && g.ny > 0.6) { this.pos.y = this.pos.y + 0.3 - g.dist; grounded = true; ground = g.collider; this.vel.y = 0; }
    }
    if (grounded && !this.grounded && this.vel.y < -6) this.ev.land(-this.vel.y);
    this.grounded = grounded; this.ground = ground;
    if (ground) this.groundSurf = ground.surf;

    // ---- deep water stops the walk; you never get swept away or drown
    const w2 = this.waterHere(this.pos.x, this.pos.z, time);
    const d2 = w2 ? w2.level - this.pos.y : 0;
    if (d2 > 1.05 && d2 > this.waterDepth + 0.01 && !this.riding) {
      this.pos.x = prev.x; this.pos.z = prev.z; this.vel.x *= -0.2; this.vel.z *= -0.2;
      this.hint(w2?.kind === 'river' ? 'The river is too deep to wade here.' : 'Too deep to wade.');
    } else if (d2 > 1.4 && !this.riding) {
      // somehow in deep water: drift toward the shallows
      this.vel.y = Math.max(this.vel.y, 0);
      this.pos.y += (d2 - 1.3) * dt * 2;
    }
    if (this.waterDepth < 0.05 && d2 > 0.25 && this.speedNow > 0.5) this.ev.splash(0.6);

    // ---- safety nets
    const hgt = this.world.height(this.pos.x, this.pos.z);
    const under = this.world.underground(this.pos.x, this.pos.y + 1, this.pos.z);
    if (!under && !Number.isNaN(hgt) && this.pos.y < hgt - 1.2 && !this.riding) {
      this.pos.y = hgt + 0.05; this.vel.y = 0;
    }
    if (this.pos.y < -80) this.recover();

    // ---- footsteps
    const hs = Math.hypot(this.pos.x - prev.x, this.pos.z - prev.z) / Math.max(dt, 1e-4);
    this.speedNow = lerp(this.speedNow, grounded ? hs : 0, Math.min(1, dt * 8));
    if (grounded) {
      this.stepDist += hs * dt;
      this.bob += hs * dt * 1.7;
      const stride = input.brisk() ? 0.95 : 0.72;
      if (this.stepDist > stride) {
        this.stepDist = 0;
        this.ev.step(this.waterDepth > 0.3 ? 'water' : this.waterDepth > 0.03 ? 'shallow' : this.groundSurf, hs);
      }
    }
    // ---- remember safe footing (static ground, not deep water, not riding)
    this.safeTimer -= dt;
    if (grounded && ground && !ground.moving && this.waterDepth < 0.5 && this.squeeze < 0.1 && this.safeTimer <= 0) {
      this.lastSafe = { x: this.pos.x, y: this.pos.y + 0.05, z: this.pos.z, yaw: this.yaw };
      this.safeTimer = 1.0;
    }
  }

  private climb(dt: number, mv: { x: number; y: number }) {
    const l = this.ladder!;
    const L = l.top.distanceTo(l.bottom);
    let t = clamp(this.pos.clone().sub(l.bottom).dot(l.top.clone().sub(l.bottom)) / (L * L), 0, 1);
    // looking down while pressing forward climbs down
    const dirSign = this.pitch < -0.55 ? -1 : 1;
    t += mv.y * dirSign * dt * 1.05 / L;
    this.bob += Math.abs(mv.y) * dt * 3;
    if (Math.abs(mv.y) > 0.1) { this.stepDist += dt; if (this.stepDist > 0.42) { this.stepDist = 0; this.ev.step('wood', 1); } }
    if (t >= 1) { this.pos.copy(l.exitTop); this.mode = 'walk'; this.ladder = null; this.vel.set(0, 0, 0); return; }
    if (t <= 0 && mv.y * dirSign < 0) { this.pos.copy(l.exitBottom); this.mode = 'walk'; this.ladder = null; this.vel.set(0, 0, 0); return; }
    this.pos.lerpVectors(l.bottom, l.top, clamp(t, 0, 1));
    // gently face the ladder
    this.yaw += angleDiff(this.yaw, l.yaw) * Math.min(1, dt * 2) * 0.5;
    if (Math.abs(mv.x) > 0.5) { this.mode = 'walk'; this.ladder = null; this.pos.copy(t > 0.5 ? l.exitTop : l.exitBottom); }
  }

  recover() {
    const s = this.lastSafe;
    if (s) this.teleport(s.x, s.y + 0.2, s.z, s.yaw);
    else this.pos.y = this.world.height(this.pos.x, this.pos.z) + 0.5;
    this.vel.set(0, 0, 0);
    this.ev.hint('You find your footing again.');
  }
}
export { UP };
