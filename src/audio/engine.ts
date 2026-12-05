// Procedural sound: everything is synthesised with WebAudio so the game ships no
// audio files. Positional one-shots and loops use panner nodes; the ambient bed
// (wind, river, reeds) follows the player's surroundings; caves add a reverb send.
import * as THREE from 'three';

type Vec = { x: number; y: number; z: number };

export interface Loop { setPos(p: Vec): void; setGain(g: number): void; setRate?(r: number): void; stop(): void }

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  private dry!: GainNode;
  private verbSend!: GainNode;
  private verb!: ConvolverNode;
  private noiseBuf!: AudioBuffer;
  private wind?: { g: GainNode; f: BiquadFilterNode; f2: BiquadFilterNode };
  private river?: { g: GainNode; f: BiquadFilterNode };
  private reeds?: { g: GainNode; f: BiquadFilterNode };
  private hum?: { g: GainNode; o: OscillatorNode[]; beat: OscillatorNode; beatG: GainNode };
  volume = 0.8;
  enclosure = 0;
  private birdT = 4;
  started = false;

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    this.master.connect(comp).connect(c.destination);
    this.dry = c.createGain(); this.dry.connect(this.master);
    this.verb = c.createConvolver(); this.verb.buffer = this.impulse(3.2, 2.4);
    this.verbSend = c.createGain(); this.verbSend.gain.value = 0.05;
    this.verbSend.connect(this.verb).connect(this.master);
    // shared noise
    const n = c.sampleRate * 3; this.noiseBuf = c.createBuffer(1, n, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0); let b = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b = b * 0.6 + w * 0.4; d[i] = b; }
    this.bed();
    this.started = true;
  }

  private impulse(secs: number, decay: number) {
    const c = this.ctx!, n = Math.floor(c.sampleRate * secs);
    const buf = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay) * (i < 40 ? i / 40 : 1);
    }
    return buf;
  }

  private noiseSrc(loop = true) { const s = this.ctx!.createBufferSource(); s.buffer = this.noiseBuf; s.loop = loop; s.loopStart = Math.random(); return s; }

  private bed() {
    const c = this.ctx!;
    { // wind: two bands of filtered noise
      const s = this.noiseSrc(), f = c.createBiquadFilter(), f2 = c.createBiquadFilter(), g = c.createGain();
      f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.6; f2.type = 'lowpass'; f2.frequency.value = 900;
      g.gain.value = 0; s.connect(f).connect(f2).connect(g).connect(this.dry); s.start(); this.wind = { g, f, f2 };
    }
    { // river
      const s = this.noiseSrc(), f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'lowpass'; f.frequency.value = 1400; g.gain.value = 0;
      s.connect(f).connect(g).connect(this.dry); s.connect(this.verbSend); s.start(); this.river = { g, f };
    }
    { // reeds: hiss that rises with gusts
      const s = this.noiseSrc(), f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'highpass'; f.frequency.value = 3200; g.gain.value = 0;
      s.connect(f).connect(g).connect(this.dry); s.start(); this.reeds = { g, f };
    }
  }

  resumeCtx() { if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume(); }

  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1); }

  listener(pos: THREE.Vector3, dir: THREE.Vector3) {
    const c = this.ctx; if (!c) return;
    const L = c.listener, t = c.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(pos.x, t, 0.02); L.positionY.setTargetAtTime(pos.y, t, 0.02); L.positionZ.setTargetAtTime(pos.z, t, 0.02);
      L.forwardX.setTargetAtTime(dir.x, t, 0.02); L.forwardY.setTargetAtTime(dir.y, t, 0.02); L.forwardZ.setTargetAtTime(dir.z, t, 0.02);
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else { (L as any).setPosition(pos.x, pos.y, pos.z); (L as any).setOrientation(dir.x, dir.y, dir.z, 0, 1, 0); }
  }

  /** Ambient bed driven each frame. */
  ambience(dt: number, wind: number, riverNear: number, reedNear: number, enclosure: number, onBird: () => Vec | null) {
    const c = this.ctx; if (!c || !this.wind) return;
    const t = c.currentTime;
    this.enclosure = enclosure;
    const open = 1 - enclosure;
    this.wind.g.gain.setTargetAtTime((0.05 + wind * 0.13) * (0.15 + open * 0.85), t, 0.4);
    this.wind.f.frequency.setTargetAtTime(280 + wind * 380, t, 0.6);
    this.river!.g.gain.setTargetAtTime(riverNear * 0.3 * (0.35 + open * 0.65), t, 0.3);
    this.river!.f.frequency.setTargetAtTime(700 + riverNear * 1400, t, 0.4);
    this.reeds!.g.gain.setTargetAtTime(reedNear * wind * 0.05 * open, t, 0.3);
    this.verbSend.gain.setTargetAtTime(0.04 + enclosure * 0.55, t, 0.5);
    this.birdT -= dt;
    if (this.birdT <= 0) {
      this.birdT = 3 + Math.random() * 9;
      if (open > 0.6) { const p = onBird(); if (p) this.chirp(p); }
    }
  }

  private panner(p: Vec, ref = 4, roll = 1.1, max = 600) {
    const c = this.ctx!;
    const pn = c.createPanner();
    pn.panningModel = 'equalpower'; pn.distanceModel = 'inverse';
    pn.refDistance = ref; pn.rolloffFactor = roll; pn.maxDistance = max;
    if (pn.positionX) { pn.positionX.value = p.x; pn.positionY.value = p.y; pn.positionZ.value = p.z; } else (pn as any).setPosition(p.x, p.y, p.z);
    pn.connect(this.dry); pn.connect(this.verbSend);
    return pn;
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  // ---------------------------------------------------------------- one-shots
  step(surf: string, speed: number, p: Vec) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime;
    const s = this.noiseSrc(false), f = c.createBiquadFilter(), g = c.createGain();
    const P: Record<string, [string, number, number, number]> = {
      grass: ['bandpass', 900, 0.07, 0.09], earth: ['lowpass', 500, 0.1, 0.08], stone: ['bandpass', 2100, 0.07, 0.05], wood: ['bandpass', 380, 0.14, 0.09],
      bronze: ['bandpass', 1300, 0.09, 0.12], water: ['lowpass', 900, 0.15, 0.25], shallow: ['bandpass', 1400, 0.11, 0.14], cloth: ['lowpass', 700, 0.05, 0.08],
      hay: ['highpass', 2500, 0.06, 0.12], bone: ['bandpass', 1800, 0.08, 0.06], metal: ['bandpass', 2600, 0.07, 0.08],
    };
    const q = P[surf] ?? P.grass;
    f.type = q[0] as BiquadFilterType; f.frequency.value = q[1] * (0.85 + Math.random() * 0.3);
    s.connect(f).connect(g).connect(this.panner({ x: p.x, y: p.y, z: p.z }, 1.5, 1.5, 50));
    this.env(g, t, 0.005, q[2] * (0.6 + speed * 0.2), q[3]);
    s.start(t, Math.random() * 2, q[3] + 0.1);
    if (surf === 'wood' && Math.random() < 0.3) this.tone(p, 140 + Math.random() * 60, 0.03, 0.25, 'triangle');
    if (surf === 'bronze') this.tone(p, 220 * (1 + Math.random() * 0.02), 0.02, 0.7, 'sine');
  }

  tone(p: Vec, freq: number, peak: number, dur: number, type: OscillatorType = 'sine', attack = 0.005, ref = 3) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    o.connect(g).connect(this.panner(p, ref));
    this.env(g, t, attack, peak, dur);
    o.start(t); o.stop(t + attack + dur + 0.1);
  }

  noiseHit(p: Vec, type: BiquadFilterType, freq: number, peak: number, dur: number, ref = 3, attack = 0.004, sweepTo = 0) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime;
    const s = this.noiseSrc(false), f = c.createBiquadFilter(), g = c.createGain();
    f.type = type; f.frequency.value = freq;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    s.connect(f).connect(g).connect(this.panner(p, ref));
    this.env(g, t, attack, peak, dur);
    s.start(t, Math.random() * 2, dur + attack + 0.2);
  }

  splash(p: Vec, k = 1) { this.noiseHit(p, 'lowpass', 1600, 0.12 * k, 0.35, 2, 0.01, 400); }
  clothSlap(p: Vec, k = 1) { this.noiseHit(p, 'lowpass', 520, 0.32 * k, 0.16, 6, 0.002, 160); this.noiseHit(p, 'bandpass', 1900, 0.05 * k, 0.09, 6); }
  creak(p: Vec) { const c = this.ctx; if (!c) return; const t = c.currentTime; const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.setValueAtTime(70, t); o.frequency.linearRampToValueAtTime(95 + Math.random() * 40, t + 0.5); f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 4; o.connect(f).connect(g).connect(this.panner(p, 3)); this.env(g, t, 0.05, 0.08, 0.5); o.start(t); o.stop(t + 0.7); }
  thud(p: Vec, k = 1) { this.tone(p, 62, 0.3 * k, 0.5, 'sine', 0.003); this.noiseHit(p, 'lowpass', 300, 0.2 * k, 0.25); }
  latch(p: Vec) { this.noiseHit(p, 'bandpass', 2400, 0.1, 0.05); this.tone(p, 900, 0.03, 0.08, 'square'); }

  /** Bronze strike with inharmonic partials; `split` is 0 (whole) .. 1 (heard through the fracture). */
  bell(p: Vec, strength: number, split: number) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime;
    const f0 = 48;
    const partials: [number, number, number][] = [[0.5, 0.6, 14], [1, 1, 11], [1.183, 0.55, 9], [1.506, 0.45, 7], [2, 0.38, 6], [2.514, 0.25, 4], [3.011, 0.18, 3], [4.166, 0.1, 2]];
    const out = this.panner(p, 14, 0.6, 3000);
    for (const [r, a, d] of partials) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = f0 * r * (1 + (split > 0.5 ? (Math.random() - 0.5) * 0.012 : 0));
      o.connect(g).connect(out);
      this.env(g, t, 0.004, a * 0.09 * strength, d * (1 - split * 0.55));
      o.start(t); o.stop(t + d + 0.2);
      if (split > 0) { // beating twin partial: the fracture
        const o2 = c.createOscillator(), g2 = c.createGain();
        o2.frequency.value = f0 * r * (1.009 + 0.004 * r); o2.connect(g2).connect(out);
        this.env(g2, t, 0.004, a * 0.07 * strength * split, d * 0.5);
        o2.start(t); o2.stop(t + d * 0.5 + 0.2);
      }
    }
    this.noiseHit(p, 'bandpass', 1200, 0.15 * strength, 0.12, 6);
  }

  /** Sustained hum inside the bell after a strike; tone changes across the fracture. */
  bellHum(level: number, split: number) {
    const c = this.ctx; if (!c) return;
    if (!this.hum) {
      const g = c.createGain(); g.gain.value = 0; g.connect(this.dry); g.connect(this.verbSend);
      const o = [48, 96, 113.6].map((f) => { const x = c.createOscillator(); x.frequency.value = f; x.type = 'sine'; x.connect(g); x.start(); return x; });
      const beat = c.createOscillator(); beat.frequency.value = 3.1; const beatG = c.createGain(); beatG.gain.value = 0;
      beat.connect(beatG).connect(g.gain); beat.start();
      this.hum = { g, o, beat, beatG };
    }
    const t = c.currentTime;
    this.hum.g.gain.setTargetAtTime(level * 0.05, t, 0.15);
    this.hum.beatG.gain.setTargetAtTime(level * 0.045 * split, t, 0.2);
    this.hum.o[2].frequency.setTargetAtTime(113.6 + split * 7.5, t, 0.3);
  }

  chirp(p: Vec) {
    const c = this.ctx; if (!c) return;
    const t0 = c.currentTime, n = 2 + Math.floor(Math.random() * 4), base = 2600 + Math.random() * 1600;
    const out = this.panner(p, 6);
    for (let i = 0; i < n; i++) {
      const t = t0 + i * (0.09 + Math.random() * 0.06);
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * (0.7 + Math.random() * 0.6), t + 0.07);
      o.connect(g).connect(out); this.env(g, t, 0.005, 0.025, 0.07); o.start(t); o.stop(t + 0.1);
    }
  }

  craneCall(p: Vec) {
    const c = this.ctx; if (!c) return;
    const t0 = c.currentTime, out = this.panner(p, 20, 0.8, 1500);
    for (let i = 0; i < 2; i++) {
      const t = t0 + i * 0.32, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(i ? 620 : 520, t); o.frequency.linearRampToValueAtTime(i ? 700 : 600, t + 0.2);
      f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 2;
      o.connect(f).connect(g).connect(out); this.env(g, t, 0.02, 0.06, 0.26); o.start(t); o.stop(t + 0.35);
    }
  }

  /** A breathy whistle: the salt reeds singing in the wind. */
  reedNote(p: Vec, freq: number, k = 1) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, out = this.panner(p, 10, 0.8, 900), dur = 2.5 + Math.random() * 2;
    const o = c.createOscillator(), g = c.createGain(); o.frequency.value = freq;
    const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 4.5; vg.gain.value = freq * 0.006; vib.connect(vg).connect(o.frequency);
    o.connect(g).connect(out); this.env(g, t, 0.9, 0.05 * k, dur);
    o.start(t); vib.start(t); o.stop(t + dur + 1); vib.stop(t + dur + 1);
    this.noiseHit(p, 'bandpass', freq * 2, 0.02 * k, dur, 10, 0.8);
  }

  /** Very low, long: something enormous moving far away. */
  rumble(p: Vec, k = 1) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, out = this.panner(p, 60, 0.5, 5000);
    const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(34, t); o.frequency.linearRampToValueAtTime(27, t + 2.2);
    o.connect(g).connect(out); this.env(g, t, 0.25, 0.35 * k, 2.4); o.start(t); o.stop(t + 3);
    this.noiseHit(p, 'lowpass', 120, 0.4 * k, 2.6, 60, 0.3);
  }

  herdCall(p: Vec) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, out = this.panner(p, 18, 0.7, 2000);
    const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(92, t); o.frequency.linearRampToValueAtTime(84, t + 1.3);
    f.type = 'lowpass'; f.frequency.value = 520;
    o.connect(f).connect(g).connect(out); this.env(g, t, 0.2, 0.12, 1.4); o.start(t); o.stop(t + 1.8);
  }

  // ---------------------------------------------------------------- loops
  loop(kind: 'water' | 'rush' | 'wheel' | 'drip' | 'hum', p: Vec, gain = 1): Loop {
    const c = this.ctx;
    if (!c) return { setPos() {}, setGain() {}, stop() {} };
    const pn = this.panner(p, kind === 'rush' ? 4 : 5, 1.2, 300);
    const g = c.createGain(); g.gain.value = 0; g.connect(pn);
    const nodes: AudioScheduledSourceNode[] = [];
    let base = 0.1;
    if (kind === 'hum') {
      const o = c.createOscillator(); o.frequency.value = 110; o.type = 'triangle'; o.connect(g); o.start(); nodes.push(o); base = 0.02;
    } else {
      const s = this.noiseSrc(), f = c.createBiquadFilter();
      if (kind === 'water') { f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7; base = 0.12; }
      else if (kind === 'rush') { f.type = 'lowpass'; f.frequency.value = 2400; base = 0.22; }
      else if (kind === 'wheel') { f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 1; base = 0.18;
        const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.8; lg.gain.value = 0.06; lfo.connect(lg).connect(g.gain); lfo.start(); nodes.push(lfo); }
      else { f.type = 'highpass'; f.frequency.value = 2000; base = 0.02; }
      s.connect(f).connect(g); s.start(); nodes.push(s);
    }
    g.gain.value = base * gain;
    return {
      setPos(q) { if (pn.positionX) { pn.positionX.value = q.x; pn.positionY.value = q.y; pn.positionZ.value = q.z; } },
      setGain(v) { g.gain.setTargetAtTime(base * v, c.currentTime, 0.2); },
      stop() { g.gain.setTargetAtTime(0, c.currentTime, 0.2); setTimeout(() => { for (const n of nodes) { try { n.stop(); } catch { /* */ } } pn.disconnect(); }, 800); },
    };
  }
}
