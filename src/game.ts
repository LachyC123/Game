// Top-level wiring: world generation, streaming, sites, player, interface, audio, saves.
import * as THREE from 'three';
import { Pipeline } from './render/pipeline';
import { Atmosphere, START_TIME } from './render/atmosphere';
import { Streamer } from './world/streamer';
import { CollisionWorld } from './player/collision';
import { Player } from './player/controller';
import { Input } from './player/input';
import { InteractionSet, Interactable, zoneHas } from './player/interact';
import { WorldGen, DEFAULT_SEED } from './world/worldgen';
import { SPAWN } from './world/reach';
import { loadSettings, saveSettings, qualityParams, Settings } from './ui/settings';
import { lanternUniform, caveDarkUniform } from './render/materials';
import { spriteUniforms } from './render/sprites';
import { SIM } from './world/simstate';
import { clamp, lerp } from './core/math';
import { SiteManager } from './sites/manager';
import { SiteCtx } from './sites/core';
import { BUILDERS } from './sites/registry';
import { AudioEngine } from './audio/engine';

export class Game {
  settings: Settings = loadSettings();
  pipe: Pipeline;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  world!: WorldGen;
  col = new CollisionWorld();
  streamer!: Streamer;
  atmo!: Atmosphere;
  player!: Player;
  input: Input;
  inter = new InteractionSet();
  audio = new AudioEngine();
  sites!: SiteManager;
  siteState: Record<string, Record<string, any>> = {};
  thoughts = new Set<string>();
  dirty = false;
  private lineTimer = 0;
  seed = DEFAULT_SEED;
  time = START_TIME;
  running = false;
  paused = true;
  lantern = false;
  lanternK = 0;
  focus: Interactable | null = null;
  dev = new URLSearchParams(location.search).has('dev');
  fps = { frames: 0, acc: 0, value: 0, worst: 0, samples: [] as number[] };
  private last = 0;
  private hintTimer = 0;
  private el = (id: string) => document.getElementById(id)!;

  constructor(public canvas: HTMLCanvasElement) {
    this.pipe = new Pipeline(canvas);
    this.pipe.renderer.info.autoReset = false;
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 16 / 9, 0.08, 6000);
    this.camera.rotation.order = 'YXZ';
    this.input = new Input(canvas, this.settings);
    this.input.stickEl = this.el('stick'); this.input.stickKnob = this.el('stick').firstElementChild as HTMLElement;
    window.addEventListener('resize', () => this.onResize());
  }

  boot() {
    this.startWorld(this.seed);
    this.bindUI();
    this.onResize();
    requestAnimationFrame((t) => this.frame(t));
  }

  startWorld(seed: number) {
    this.seed = seed;
    this.world = new WorldGen(seed);
    const q = qualityParams(this.settings.quality);
    this.pipe.targetH = q.targetH;
    this.streamer = new Streamer(seed, this.col, q, q.workers);
    this.scene.add(this.streamer.root);
    this.atmo = new Atmosphere(this.scene, q.shadows, q.far);
    this.pipe.renderer.shadowMap.enabled = q.shadows;
    this.player = new Player(this.col, this.world, {
      hint: (m) => this.hint(m),
      step: () => {}, splash: () => {}, land: () => {},
    });
    this.player.headBob = this.settings.headBob; this.player.reducedMotion = this.settings.reducedMotion;
    const ctx: SiteCtx = {
      w: this.world, col: this.col, inter: this.inter, audio: this.audio, player: this.player,
      state: (id) => (this.siteState[id] ??= {}),
      changed: () => { this.dirty = true; },
      hint: (m) => this.hint(m),
      think: (line, key) => this.think(line, key),
      time: () => this.time,
      lantern: () => this.lanternK,
      sit: (s) => this.player.sit(s),
      requestCave: (site, x, z) => this.streamer.requestCave(site, x, z),
    };
    this.sites = new SiteManager(ctx, BUILDERS);
    this.scene.add(this.sites.root);
    const y = this.world.height(SPAWN.x, SPAWN.z);
    this.player.teleport(SPAWN.x, y + 0.05, SPAWN.z, SPAWN.yaw);
  }

  /** Developer teleport (dev tools and automated tests only). */
  tp(x: number, z: number, yaw = this.player.yaw, pitch = 0, y?: number) {
    const h = y ?? this.world.height(x, z);
    this.player.teleport(x, (Number.isNaN(h) ? this.world.baseHeight(x, z) : h) + 0.05, z, yaw);
    this.player.pitch = pitch;
    this.streamer.update(x, z);
    this.sites.update(0, this.time, this.player.pos, true);
  }

  onResize() {
    this.pipe.resize();
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** The father's own words: shown once per key, quietly. */
  think(line: string, key: string, secs = 6) {
    if (this.thoughts.has(key)) return;
    this.thoughts.add(key); this.dirty = true;
    const l = this.el('line'); l.textContent = line; l.classList.add('on'); this.lineTimer = secs;
  }

  hint(msg: string, secs = 4) {
    const h = this.el('hint'); h.textContent = msg; h.classList.add('on'); this.hintTimer = secs;
  }

  // ------------------------------------------------------------------ UI
  bindUI() {
    const start = this.el('start');
    this.el('bBegin').onclick = () => { start.classList.remove('on'); this.audio.start(); this.resume(); };
    const menu = this.el('menu');
    const s = this.settings;
    const bindRange = (id: string, key: keyof Settings, apply?: () => void) => {
      const i = this.el(id) as HTMLInputElement; i.value = String(s[key]);
      i.oninput = () => { (s as any)[key] = parseFloat(i.value); saveSettings(s); apply?.(); };
    };
    const bindCheck = (id: string, key: keyof Settings, apply?: () => void) => {
      const i = this.el(id) as HTMLInputElement; i.checked = !!s[key];
      i.onchange = () => { (s as any)[key] = i.checked; saveSettings(s); apply?.(); };
    };
    bindRange('sSens', 'sensitivity'); bindCheck('sInv', 'invertY');
    bindRange('sFov', 'fov', () => { this.camera.fov = s.fov; this.camera.updateProjectionMatrix(); });
    bindRange('sVol', 'volume');
    bindCheck('sRm', 'reducedMotion', () => { this.player.reducedMotion = s.reducedMotion; });
    bindCheck('sBob', 'headBob', () => { this.player.headBob = s.headBob; });
    bindCheck('sBt', 'briskToggle'); bindCheck('sPrompts', 'prompts'); bindCheck('sClock', 'showClock');
    const sq = this.el('sQ') as HTMLSelectElement; sq.value = s.quality;
    sq.onchange = () => { s.quality = sq.value as Settings['quality']; saveSettings(s); this.hint('Graphics change applies when you next open the game.'); };
    this.el('bResume').onclick = () => { menu.classList.remove('on'); this.resume(); };
    this.el('bRecover').onclick = () => { menu.classList.remove('on'); this.player.recover(); this.resume(); };
    this.el('tMenu').addEventListener('touchstart', (e) => { e.preventDefault(); this.openMenu(); });
    this.el('tUse').addEventListener('touchstart', (e) => { e.preventDefault(); this.input.trigger('use'); });
    this.el('tLantern').addEventListener('touchstart', (e) => { e.preventDefault(); this.input.trigger('lantern'); });
    this.el('tDraw').addEventListener('touchstart', (e) => { e.preventDefault(); this.input.trigger('drawing'); });
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && this.running && !this.paused && !this.input.isTouch) this.openMenu();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.input.clearAll(); });
    window.addEventListener('touchstart', () => { this.input.isTouch = true; }, { once: true, passive: true });
  }

  resume() {
    this.audio.start();
    this.paused = false; this.running = true;
    this.input.enabled = true; this.input.clearAll();
    this.el('fade').style.opacity = '0';
    if (this.input.isTouch) this.el('touch').classList.add('on');
    else this.canvas.requestPointerLock?.();
  }

  openMenu() {
    if (this.paused) return;
    this.paused = true; this.input.enabled = false;
    this.el('menu').classList.add('on');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // ------------------------------------------------------------------ loop
  frame(tms: number) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.05, Math.max(0.0001, (tms - this.last) / 1000 || 0.016));
    this.last = tms;
    this.fps.frames++; this.fps.acc += dt; this.fps.worst = Math.max(this.fps.worst, dt);
    if (this.fps.acc >= 1) { this.fps.value = this.fps.frames / this.fps.acc; this.fps.frames = 0; this.fps.acc = 0; }
    this.tick(dt);
  }

  tick(dt: number) {
    const p = this.player;
    if (!this.paused) {
      this.time += dt; SIM.time = this.time;
      if (this.input.pressed('menu')) this.openMenu();
      if (this.input.pressed('lantern')) this.lantern = !this.lantern;
      if (this.input.pressed('recover')) p.recover();
      p.update(dt, this.input, this.inter.zones, this.time, (x, z) => (this.streamer.hasCollisionAt(x, z) && this.sites.readyAround(x, z)) || p.noclip);
      // interaction focus
      const eye = p.eyePos(), dir = p.lookDir();
      this.focus = this.inter.focus(eye, dir, (d) => {
        const h = this.col.raycast(new THREE.Ray(eye, dir), d);
        return h ? h.dist : Infinity;
      });
      if (this.focus && this.input.pressed('use')) this.focus.use();
    }
    this.input.endFrame();
    this.streamer.update(p.pos.x, p.pos.z);

    // camera
    const cam = this.camera;
    p.eyePos(cam.position);
    cam.rotation.set(p.pitch, p.yaw, p.roll);
    cam.updateMatrixWorld();

    this.sites.update(dt, this.time, cam.position);
    // atmosphere and shared uniforms
    const ug = this.world.underground(cam.position.x, cam.position.y, cam.position.z);
    const above = this.world.height(cam.position.x, cam.position.z);
    const covered = ug && !Number.isNaN(above) && above > cam.position.y + 0.3;
    let encl = covered ? 1 : ug ? 0.55 : 0;
    for (const z of this.inter.zones) if (z.kind === 'enclosed' && zoneHas(z, cam.position)) encl = Math.max(encl, z.amount);
    this.atmo.enclosure = lerp(this.atmo.enclosure, encl, Math.min(1, dt * 1.2));
    this.atmo.update(this.time, dt, cam.position, this.world);
    (window as any).__windK = this.atmo.windStrength;
    this.lanternK = clamp(this.lanternK + (this.lantern ? dt * 3 : -dt * 3), 0, 1);
    const flick = 1 + Math.sin(this.time * 13.1) * 0.03 + Math.sin(this.time * 7.3) * 0.04;
    lanternUniform.value.set(cam.position.x, cam.position.y - 0.35, cam.position.z, this.lanternK * flick * (0.6 + this.atmo.darkness * 0.6 + this.atmo.enclosure * 0.8));
    spriteUniforms.uLantern.value.copy(lanternUniform.value);
    spriteUniforms.uPlayer.value.copy(p.pos);
    caveDarkUniform.value = this.atmo.enclosure;
    this.pipe.post.uniforms.uUnder.value = p.waterDepth > 0 && cam.position.y < (this.world.waterAt(cam.position.x, cam.position.z, this.time)?.level ?? -1e9) ? 1 : 0;

    this.pipe.renderer.info.reset();
    this.pipe.render(this.scene, cam);
    this.hud(dt);
  }

  hud(dt: number) {
    const v = this.el('verb'), r = this.el('reticle');
    const verb = this.focus?.verb() ?? null;
    if (verb && this.settings.prompts) { v.textContent = verb; v.classList.add('on'); } else v.classList.remove('on');
    r.classList.toggle('on', !!verb);
    this.el('tUse').classList.toggle('live', !!verb);
    if (this.lineTimer > 0) { this.lineTimer -= dt; if (this.lineTimer <= 0) this.el('line').classList.remove('on'); }
    if (this.hintTimer > 0) { this.hintTimer -= dt; if (this.hintTimer <= 0) this.el('hint').classList.remove('on'); }
    const c = this.el('clock');
    c.textContent = this.settings.showClock ? this.atmo.clock(this.time) : '';
    if (this.dev) {
      const d = this.el('dev'); d.style.display = 'block';
      const p = this.player.pos, st = this.streamer.stats(), info = this.renderInfo();
      d.textContent = `${this.fps.value.toFixed(0)} fps  ${p.x.toFixed(1)} ${p.y.toFixed(2)} ${p.z.toFixed(1)}  yaw ${this.player.yaw.toFixed(2)}\n` +
        `chunks ${st.chunks} lod0 ${st.lod0} q ${st.queue} fly ${st.inflight}  calls ${info.calls} tris ${info.tris}\n` +
        `${this.world.provinceAt(p.x, p.z).dominant.type.id}  water ${this.player.waterDepth.toFixed(2)}  ${this.player.frozen ? 'WAITING' : ''}`;
    }
  }

  renderInfo() { const i = this.pipe.renderer.info.render; return { calls: i.calls, tris: i.triangles }; }
}
