// Top-level wiring: world generation, streaming, sites, player, interface, audio, saves.
import * as THREE from 'three';
import { Pipeline } from './render/pipeline';
import { Atmosphere, START_TIME } from './render/atmosphere';
import { Streamer } from './world/streamer';
import { CollisionWorld } from './player/collision';
import { Player } from './player/controller';
import { Input } from './player/input';
import { InteractionSet, Interactable, zoneHas } from './player/interact';
import { WorldGen, DEFAULT_SEED, GENERATOR_VERSION } from './world/worldgen';
import { SPAWN } from './world/reach';
import { loadSettings, saveSettings, qualityParams, pixelMul, Settings } from './ui/settings';
import { lanternUniform, caveDarkUniform } from './render/materials';
import { spriteUniforms } from './render/sprites';
import { SIM } from './world/simstate';
import { clamp, lerp } from './core/math';
import { SiteManager } from './sites/manager';
import { SiteCtx } from './sites/core';
import { BUILDERS } from './sites/registry';
import { AudioEngine } from './audio/engine';
import { SaveStore, SaveData, JournalEntry, trailKey } from './save/store';
import { drawMap } from './ui/map';
import { Hands } from './render/hands';
import { sketchFrom } from './ui/sketch';
import { Companions } from './people/companions';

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
  companions!: Companions;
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
  store = new SaveStore();
  trail = new Set<number>();
  visited: SaveData['visited'] = {};
  journal: JournalEntry[] = [];
  marks: { x: number; z: number }[] = [];
  playSecs = 0;
  private saveTimer = 20;
  private saveSoon = -1;
  private lastTrail = -1;
  hands = new Hands();
  private opening = -1;
  private sketchPending = false;
  private panel: '' | 'journal' | 'map' = '';
  private mapScale = 1.5;
  private ambT = 0;
  private riverNear = 0; private reedNear = 0;
  loadedFrom = '';
  saveCount = 0;

  constructor(public canvas: HTMLCanvasElement) {
    this.pipe = new Pipeline(canvas);
    this.pipe.renderer.info.autoReset = false;
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 16 / 9, 0.08, 6000);
    this.camera.rotation.order = 'YXZ';
    this.input = new Input(canvas, this.settings);
    this.input.stickEl = this.el('stick'); this.input.stickKnob = this.el('stick').firstElementChild as HTMLElement;
    window.addEventListener('resize', () => this.onResize());
  }

  async boot() {
    const { data, from } = await this.store.load();
    this.startWorld(data?.seed ?? this.seed);
    if (data) this.applySave(data, from);
    this.bindUI(!!data);
    this.onResize();
    this.scene.add(this.camera);
    this.camera.add(this.hands.root);
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------------ saves
  snapshot(): SaveData {
    const p = this.player;
    const safe = p.lastSafe && (p.riding || p.mode !== 'walk' || p.waterDepth > 0.5 || !p.grounded) ? p.lastSafe : null;
    const pos = safe ? { x: safe.x, y: safe.y, z: safe.z, yaw: safe.yaw, pitch: 0 } : { x: p.pos.x, y: p.pos.y + 0.05, z: p.pos.z, yaw: p.yaw, pitch: p.pitch };
    return {
      v: 1, seed: this.seed, gen: GENERATOR_VERSION, pos, time: this.time,
      siteState: this.siteState, thoughts: [...this.thoughts], visited: this.visited, journal: this.journal,
      trail: [...this.trail], marks: this.marks, savedAt: Date.now(), playSecs: this.playSecs,
      companions: this.companions.save(),
    };
  }

  async saveNow(reason: string) {
    if (!this.running) return;
    const ok = await this.store.save(this.snapshot());
    this.saveCount++;
    this.dirty = false; this.saveTimer = 30; this.saveSoon = -1;
    this.el('saveNote').textContent = ok ? `Saved (${reason}) at ${new Date().toLocaleTimeString()}.` : `Could not save: ${this.store.lastError || 'storage unavailable'}. Your walk continues; nothing has been lost.`;
  }

  applySave(d: SaveData, from: string) {
    this.loadedFrom = from;
    this.time = d.time; SIM.time = d.time;
    this.siteState = d.siteState ?? {};
    for (const t of d.thoughts ?? []) this.thoughts.add(t);
    this.visited = d.visited ?? {};
    this.journal = d.journal ?? [];
    for (const k of d.trail ?? []) this.trail.add(k);
    this.marks = d.marks ?? [];
    this.playSecs = d.playSecs ?? 0;
    if (d.gen === GENERATOR_VERSION) {
      this.player.teleport(d.pos.x, d.pos.y, d.pos.z, d.pos.yaw);
      this.player.pitch = d.pos.pitch;
      this.player.lastSafe = { x: d.pos.x, y: d.pos.y, z: d.pos.z, yaw: d.pos.yaw };
    } else {
      // the land was generated by an older version: keep everything written, start again from the river bank
      this.el('loadNote').textContent = 'The land has been redrawn since this walk was saved. Your journal and map are kept; you wake on the river bank.';
    }
    // the people walking with you wake where you do
    this.companions.load(d.companions ?? [], this.player);
    const when = new Date(d.savedAt);
    const note = this.el('loadNote');
    if (!note.textContent) note.textContent = `Your walk was saved ${when.toLocaleDateString()} ${when.toLocaleTimeString()}${from !== 'current' ? ' (restored from a backup copy)' : ''}.`;
  }

  startWorld(seed: number) {
    this.seed = seed;
    this.world = new WorldGen(seed);
    const q = qualityParams(this.settings.quality);
    this.pipe.targetH = q.targetH; this.pipe.pixelMul = pixelMul(this.settings.pixel); this.onResize();
    this.streamer = new Streamer(seed, this.col, q, q.workers);
    this.scene.add(this.streamer.root);
    this.atmo = new Atmosphere(this.scene, q.shadows, q.far);
    this.pipe.renderer.shadowMap.enabled = q.shadows;
    this.player = new Player(this.col, this.world, {
      hint: (m) => this.hint(m),
      step: (surf, speed) => { const p = this.player.pos; this.audio.step(surf, speed, { x: p.x, y: p.y, z: p.z }); },
      splash: (k) => { const p = this.player.pos; this.audio.splash({ x: p.x, y: p.y, z: p.z }, k); },
      land: (v) => { const p = this.player.pos; this.audio.thud({ x: p.x, y: p.y, z: p.z }, clamp(v / 12, 0.2, 1)); },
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
    this.companions = new Companions(this.world, this.inter, this.audio, (l, k) => this.say(l, k), (l, k) => this.think(l, k), () => { this.dirty = true; this.saveSoon = 2; });
    this.scene.add(this.companions.root);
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
    this.thoughts.add(key); this.dirty = true; this.saveSoon = 2;
    const l = this.el('line'); l.textContent = line; l.classList.add('on'); this.lineTimer = secs;
  }

  /** Someone else speaking (another searcher). Not remembered as a thought; shown in quotes. */
  say(line: string, _key: string) {
    const l = this.el('line'); l.textContent = '\u201c' + line + '\u201d'; l.classList.add('on');
    this.lineTimer = clamp(3 + line.length / 16, 4, 12);
  }

  hint(msg: string, secs = 4) {
    const h = this.el('hint'); h.textContent = msg; h.classList.add('on'); this.hintTimer = secs;
  }

  // ------------------------------------------------------------------ UI
  bindUI(hasSave: boolean) {
    const start = this.el('start');
    const begin = this.el('bBegin');
    if (hasSave) {
      begin.textContent = 'Walk on';
      const fresh = document.createElement('button'); fresh.textContent = 'Begin a new walk';
      fresh.onclick = () => this.newWalk();
      this.el('startBtns').appendChild(fresh);
    }
    begin.onclick = () => {
      start.classList.remove('on'); this.audio.start(); this.resume();
      if (!hasSave) this.beginOpening();
    };
    this.el('bNew').onclick = () => this.newWalk();
    this.el('bJournal').onclick = () => { this.el('menu').classList.remove('on'); this.openPanel('journal'); };
    this.el('bMap').onclick = () => { this.el('menu').classList.remove('on'); this.openPanel('map'); };
    this.el('bJClose').onclick = () => this.closePanel();
    this.el('bMapClose').onclick = () => this.closePanel();
    this.el('bSketch').onclick = () => { this.closePanel(); setTimeout(() => { this.sketchPending = true; }, 120); };
    this.el('bMapZoom').onclick = () => { this.mapScale = this.mapScale >= 12 ? 1.5 : this.mapScale * 2.5; this.el('bMapZoom').textContent = this.mapScale >= 12 ? 'Closer' : 'Wider'; this.renderMap(); };
    const mc = this.el('mapc') as HTMLCanvasElement;
    mc.onclick = (e) => {
      const r = mc.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width * mc.width, py = (e.clientY - r.top) / r.height * mc.height;
      this.marks.push({ x: this.player.pos.x + (px - mc.width / 2) * this.mapScale, z: this.player.pos.z + (py - mc.height / 2) * this.mapScale });
      this.dirty = true; this.renderMap();
    };
    this.el('tBook').addEventListener('touchstart', (e) => { e.preventDefault(); this.openPanel('journal'); });
    window.addEventListener('pagehide', () => { if (this.running) void this.saveNow('closing'); });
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
    const sp = this.el('sPx') as HTMLSelectElement; sp.value = s.pixel;
    sp.onchange = () => { s.pixel = sp.value as Settings['pixel']; saveSettings(s); this.pipe.pixelMul = pixelMul(s.pixel); this.onResize(); };
    this.el('bResume').onclick = () => { menu.classList.remove('on'); this.resume(); };
    this.el('bRecover').onclick = () => { menu.classList.remove('on'); this.player.recover(); this.resume(); };
    this.el('tMenu').addEventListener('touchstart', (e) => { e.preventDefault(); this.openMenu(); });
    this.el('tUse').addEventListener('touchstart', (e) => { e.preventDefault(); this.input.trigger('use'); });
    this.el('tLantern').addEventListener('touchstart', (e) => { e.preventDefault(); this.input.trigger('lantern'); });
    this.el('tDraw').addEventListener('touchstart', (e) => { e.preventDefault(); this.input.trigger('drawing'); });
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && this.running && !this.paused && !this.input.isTouch) this.openMenu();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.input.clearAll(); if (this.running) void this.saveNow('set aside'); if (!this.paused) this.openMenu(); }
      else this.audio.resumeCtx?.();
    });
    window.addEventListener('touchstart', () => { this.input.isTouch = true; }, { once: true, passive: true });
  }

  async newWalk() {
    if (!confirm('Begin a new walk? This walk is put aside, not deleted.')) return;
    await this.saveNow('put aside');
    await this.store.archive();
    location.reload();
  }

  beginOpening() { this.opening = 0; }

  openPanel(which: 'journal' | 'map') {
    this.paused = true; this.input.enabled = false; this.panel = which;
    if (document.pointerLockElement) document.exitPointerLock();
    this.el(which).classList.add('on');
    if (which === 'journal') this.renderJournal(); else this.renderMap();
  }
  closePanel() {
    if (!this.panel) return;
    this.el(this.panel).classList.remove('on'); this.panel = '';
    this.resume();
  }

  renderMap() {
    drawMap(this.el('mapc') as HTMLCanvasElement, { trail: this.trail, visited: this.visited, marks: this.marks, pos: { x: this.player.pos.x, z: this.player.pos.z, yaw: this.player.yaw }, world: this.world }, this.mapScale);
  }

  renderJournal() {
    const box = this.el('entries'); box.innerHTML = '';
    const items: { t: number; el: HTMLElement }[] = [];
    for (const e of this.journal) {
      const d = document.createElement('div'); d.className = 'entry';
      const img = document.createElement('img'); img.src = e.img; img.alt = 'A sketch'; d.appendChild(img);
      const inp = document.createElement('input'); inp.placeholder = 'name this place'; inp.value = e.name; inp.maxLength = 48;
      inp.oninput = () => { e.name = inp.value; if (e.site && this.visited[e.site]) this.visited[e.site].name = inp.value; this.dirty = true; };
      inp.onkeydown = (ev) => ev.stopPropagation();
      d.appendChild(inp); items.push({ t: e.t, el: d });
    }
    const sketched = new Set(this.journal.map(e => e.site));
    for (const id in this.visited) {
      if (sketched.has(id)) continue;
      const v = this.visited[id];
      const d = document.createElement('div'); d.className = 'entry';
      const p = document.createElement('div'); p.className = 'small'; p.textContent = 'A place I stood in. No sketch yet.'; d.appendChild(p);
      const inp = document.createElement('input'); inp.placeholder = 'name this place'; inp.value = v.name; inp.maxLength = 48;
      inp.oninput = () => { v.name = inp.value; this.dirty = true; };
      inp.onkeydown = (ev) => ev.stopPropagation();
      d.appendChild(inp); items.push({ t: v.t, el: d });
    }
    items.sort((a, b) => b.t - a.t).forEach(i => box.appendChild(i.el));
    // the people walking with you; you name them yourself
    const fol = this.companions.followers;
    if (fol.length) {
      const h = document.createElement('p'); h.className = 'small'; h.textContent = fol.length === 1 ? 'Walking with me:' : `Walking with me, ${fol.length} of us besides me:`;
      box.prepend(h);
      let after: Element = h;
      for (const f of fol) {
        const d = document.createElement('div'); d.className = 'entry';
        const p = document.createElement('div'); p.className = 'small'; p.textContent = f.look.words.charAt(0).toUpperCase() + f.look.words.slice(1) + '.'; d.appendChild(p);
        const inp = document.createElement('input'); inp.placeholder = 'their name'; inp.value = f.name; inp.maxLength = 48;
        inp.oninput = () => { f.name = inp.value; this.dirty = true; };
        inp.onkeydown = (ev) => ev.stopPropagation();
        d.appendChild(inp);
        after.after(d); after = d;
      }
    }
    if (!items.length && !fol.length) box.innerHTML = '<p class="small">Nothing yet.</p>';
  }

  private takeSketch() {
    const img = sketchFrom(this.canvas);
    const p = this.player.pos;
    let site: string | undefined;
    let best = Infinity;
    for (const pl of this.world.sitesNear(p.x, p.z, 80)) { const d = Math.hypot(pl.x - p.x, pl.z - p.z) - pl.radius; if (d < best && d < 30) { best = d; site = pl.id; } }
    this.journal.push({ id: 'j' + Date.now(), t: this.time, x: p.x, z: p.z, img, name: site && this.visited[site] ? this.visited[site].name : '', site });
    this.hint('You sketch what is in front of you.');
    this.saveSoon = 1.5;
  }

  resume() {
    this.audio.start();
    this.paused = false; this.running = true;
    this.input.enabled = true; this.input.clearAll();
    this.el('fade').style.opacity = '0';
    if (this.input.isTouch) this.el('touch').classList.add('on');
    else { try { (this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => { /* refused in a sandboxed frame: dragging still looks */ }); } catch { /* same */ } }
  }

  openMenu() {
    if (this.panel) { this.closePanel(); return; }
    if (this.paused) return;
    this.paused = true; this.input.enabled = false;
    this.el('menu').classList.add('on');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // ------------------------------------------------------------------ loop
  frame(tms: number) {
    requestAnimationFrame((t) => this.frame(t));
    const real = Math.max(0.0001, (tms - this.last) / 1000 || 0.016);
    const dt = Math.min(0.05, real); // the simulation never steps more than 50 ms at once
    this.last = tms;
    // frame rate from wall-clock time, not the capped step (a slow machine must read as slow)
    this.fps.frames++; this.fps.acc += Math.min(real, 1); this.fps.worst = Math.max(this.fps.worst, real);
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
      if (this.input.pressed('drawing')) { this.hands.drawingWant = !this.hands.drawingWant; if (this.hands.drawingWant) this.hands.startCrease(); this.opening = -1; }
      if (this.input.pressed('journal')) this.openPanel('journal');
      if (this.input.pressed('map')) this.openPanel('map');
      if (this.input.pressed('sketch')) this.sketchPending = true;
      this.playSecs += dt;
      this.runOpening(dt);
      this.track(dt);
      p.update(dt, this.input, this.inter.zones, this.time, (x, z) => (this.streamer.hasCollisionAt(x, z) && this.sites.readyAround(x, z)) || p.noclip);
      this.companions.update(dt, this.time, p, p.frozen);
      // interaction focus
      const eye = p.eyePos(), dir = p.lookDir();
      this.focus = this.inter.focus(eye, dir, (d) => {
        const h = this.col.raycast(new THREE.Ray(eye, dir), d);
        return h ? h.dist : Infinity;
      });
      if (this.focus && this.input.pressed('use')) { this.focus.use(); this.hands.reach(); }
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

    // hands, ears
    this.hands.lantern = this.lanternK;
    this.hands.climbing = clamp(this.hands.climbing + (p.mode === 'climb' ? dt * 4 : -dt * 4), 0, 1);
    this.hands.update(dt, p.speedNow, this.atmo.windStrength / 2, this.settings.reducedMotion);
    this.audio.setVolume(this.settings.volume);
    this.audio.listener(cam.position, p.lookDir());
    this.ambience(dt);

    this.pipe.renderer.info.reset();
    this.pipe.render(this.scene, cam);
    if (this.sketchPending) { this.sketchPending = false; this.takeSketch(); }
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

  private runOpening(dt: number) {
    if (this.opening < 0) return;
    this.opening += dt;
    const o = this.opening;
    if (o > 1.2 && o - dt <= 1.2) { this.hands.drawingWant = true; }
    if (o > 2.4 && o - dt <= 2.4) this.hands.startCrease();
    if (o > 4.2 && o - dt <= 4.2) this.think("I've carried her drawing so long the fold runs through my face.", 'opening-fold', 7);
    const moving = this.player.speedNow > 0.6 && o > 5;
    if (o > 10.5 || moving) { this.hands.drawingWant = false; this.opening = -1; }
  }

  /** Trail cells, visited places, autosave timing. */
  private track(dt: number) {
    const p = this.player.pos;
    if (!this.player.frozen) {
      const k = trailKey(p.x, p.z);
      if (k !== this.lastTrail) { this.lastTrail = k; if (!this.trail.has(k)) { this.trail.add(k); this.dirty = true; } }
    }
    this.ambT -= dt;
    if (this.ambT <= 0) {
      this.ambT = 0.7;
      for (const pl of this.world.sitesNear(p.x, p.z, 120)) {
        if (this.visited[pl.id]) continue;
        if (Math.hypot(pl.x - p.x, pl.z - p.z) < Math.max(8, pl.radius * 0.6)) {
          this.visited[pl.id] = { t: this.time, name: '', family: pl.family, x: pl.x, z: pl.z };
          this.saveSoon = 2;
        }
      }
      // what the ears hear: river and reeds nearby
      let river = 0, reed = 0;
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        for (const r of [4, 14, 30]) {
          const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
          const w = this.world.staticWater(x, z);
          if (w && w.level > this.world.height(x, z)) { river += (w.kind === 'river' ? 1 : 0.35) * (r === 4 ? 1 : r === 14 ? 0.6 : 0.3); reed += r === 14 ? 0.5 : 0.2; }
        }
      }
      this.riverNear = clamp(river / 8, 0, 1); this.reedNear = clamp(reed / 6, 0, 1);
    }
    this.saveTimer -= dt;
    if (this.saveSoon > 0) { this.saveSoon -= dt; if (this.saveSoon <= 0) void this.saveNow('a moment worth keeping'); }
    else if (this.saveTimer <= 0) void this.saveNow('as you walk');
  }

  private ambience(dt: number) {
    const p = this.player.pos;
    this.audio.ambience(dt, this.atmo.windStrength, this.riverNear, this.reedNear, this.atmo.enclosure, () => {
      if (this.atmo.darkness > 0.6) return null;
      const a = Math.random() * Math.PI * 2, r = 18 + Math.random() * 40;
      return { x: p.x + Math.cos(a) * r, y: p.y + 4 + Math.random() * 6, z: p.z + Math.sin(a) * r };
    });
  }

  /** Is there something solid overhead within d metres? (used by the playtest) */
  roofOver(d = 8) { const p = this.player.pos; return !!(this.player as any).col.raycast(new THREE.Ray(new THREE.Vector3(p.x, p.y + 1.8, p.z), new THREE.Vector3(0, 1, 0)), d); }
  renderInfo() { const i = this.pipe.renderer.info.render; return { calls: i.calls, tris: i.triangles }; }
}
