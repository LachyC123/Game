// Unified input: keyboard + mouse (pointer lock or drag fallback) + touch
// (left-thumb stick, right-hand drag look, contextual buttons).
export type Action = 'use' | 'lantern' | 'drawing' | 'journal' | 'map' | 'menu' | 'sketch' | 'recover';

export interface InputSettings { sensitivity: number; invertY: boolean; briskToggle: boolean }

export class Input {
  keys = new Set<string>();
  private edges = new Set<Action>();
  lookX = 0; lookY = 0;
  touchMove = { x: 0, y: 0, active: false };
  briskToggled = false;
  locked = false;
  isTouch = false;
  enabled = false;
  private dragId: number | null = null;
  private dragLast = { x: 0, y: 0 };
  private stickId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private mouseDrag = false;
  stickEl: HTMLElement | null = null;
  stickKnob: HTMLElement | null = null;

  constructor(private el: HTMLElement, public s: InputSettings) {
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; });
    el.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked) { this.lookX += e.movementX; this.lookY += e.movementY; }
      else if (this.mouseDrag) { this.lookX += e.movementX; this.lookY += e.movementY; }
    });
    el.addEventListener('mousedown', (e) => { if (e.button === 0 && !this.locked) this.mouseDrag = true; });
    window.addEventListener('mouseup', () => { this.mouseDrag = false; });
    el.addEventListener('touchstart', (e) => this.onTouch(e, 'start'), { passive: false });
    el.addEventListener('touchmove', (e) => this.onTouch(e, 'move'), { passive: false });
    el.addEventListener('touchend', (e) => this.onTouch(e, 'end'), { passive: false });
    el.addEventListener('touchcancel', (e) => this.onTouch(e, 'end'), { passive: false });
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    const k = e.code;
    if (down) {
      if (!this.keys.has(k)) {
        const map: Record<string, Action> = { KeyE: 'use', KeyF: 'use', KeyL: 'lantern', KeyQ: 'drawing', KeyJ: 'journal', KeyM: 'map', Escape: 'menu', KeyK: 'sketch', Tab: 'journal' };
        if (map[k]) { this.edges.add(map[k]); if (k === 'Tab') e.preventDefault(); }
        if ((k === 'ShiftLeft' || k === 'ShiftRight') && this.s.briskToggle) this.briskToggled = !this.briskToggled;
      }
      this.keys.add(k);
      if (k.startsWith('Arrow') || k === 'Space') e.preventDefault();
    } else this.keys.delete(k);
  }

  private onTouch(e: TouchEvent, phase: 'start' | 'move' | 'end') {
    this.isTouch = true;
    if (!this.enabled) return;
    e.preventDefault();
    const W = window.innerWidth;
    for (const t of Array.from(e.changedTouches)) {
      if (phase === 'start') {
        if (t.clientX < W * 0.42 && this.stickId === null) {
          this.stickId = t.identifier; this.stickOrigin = { x: t.clientX, y: t.clientY };
          this.touchMove = { x: 0, y: 0, active: true };
          if (this.stickEl) { this.stickEl.style.display = 'block'; this.stickEl.style.left = t.clientX + 'px'; this.stickEl.style.top = t.clientY + 'px'; }
        } else if (this.dragId === null) { this.dragId = t.identifier; this.dragLast = { x: t.clientX, y: t.clientY }; }
      } else if (phase === 'move') {
        if (t.identifier === this.stickId) {
          const dx = t.clientX - this.stickOrigin.x, dy = t.clientY - this.stickOrigin.y;
          const R = 55, l = Math.hypot(dx, dy), k = l > R ? R / l : 1;
          this.touchMove = { x: dx * k / R, y: dy * k / R, active: true };
          if (this.stickKnob) this.stickKnob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
        } else if (t.identifier === this.dragId) {
          this.lookX += (t.clientX - this.dragLast.x) * 1.6; this.lookY += (t.clientY - this.dragLast.y) * 1.6;
          this.dragLast = { x: t.clientX, y: t.clientY };
        }
      } else {
        if (t.identifier === this.stickId) { this.stickId = null; this.touchMove = { x: 0, y: 0, active: false }; if (this.stickEl) this.stickEl.style.display = 'none'; if (this.stickKnob) this.stickKnob.style.transform = ''; }
        if (t.identifier === this.dragId) this.dragId = null;
      }
    }
  }

  trigger(a: Action) { this.edges.add(a); }
  pressed(a: Action) { return this.edges.has(a); }
  endFrame() { this.edges.clear(); this.lookX = 0; this.lookY = 0; }

  /** Movement intent in local space: x = strafe right, y = forward. */
  move(): { x: number; y: number } {
    let x = 0, y = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.touchMove.active) { x += this.touchMove.x; y -= this.touchMove.y; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }
  brisk(): boolean {
    if (this.s.briskToggle) return this.briskToggled;
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || (this.touchMove.active && Math.hypot(this.touchMove.x, this.touchMove.y) > 0.97);
  }
  clearAll() { this.keys.clear(); this.edges.clear(); this.touchMove = { x: 0, y: 0, active: false }; this.stickId = null; this.dragId = null; }
}
