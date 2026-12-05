export interface Settings {
  sensitivity: number; invertY: boolean; fov: number; volume: number; reducedMotion: boolean; headBob: boolean;
  quality: 'low' | 'medium' | 'high'; pixel: 'chunky' | 'normal' | 'fine'; prompts: boolean; briskToggle: boolean; showClock: boolean;
}

const KEY = 'btnr.settings.v1';

export function defaultSettings(): Settings {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.innerWidth < 1100);
  return { sensitivity: 1, invertY: false, fov: 72, volume: 0.8, reducedMotion: false, headBob: false, quality: mobile ? 'low' : 'high', pixel: 'normal', prompts: true, briskToggle: false, showClock: false };
}

export function loadSettings(): Settings {
  const d = defaultSettings();
  try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ...d, ...s }; } catch { return d; }
}
export function saveSettings(s: Settings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }

export function pixelMul(p: Settings['pixel']) { return p === 'chunky' ? 0.72 : p === 'fine' ? 1.5 : 1; }

export function qualityParams(q: Settings['quality']) {
  if (q === 'low') return { targetH: 250, nearRadius: 1, lod1: 3, lod2: 5, radius: 6, veg: 0.45, shadows: false, far: 700, workers: 2 };
  if (q === 'medium') return { targetH: 270, nearRadius: 2, lod1: 4, lod2: 7, radius: 8, veg: 0.75, shadows: true, far: 900, workers: 3 };
  return { targetH: 300, nearRadius: 2, lod1: 5, lod2: 8, radius: 10, veg: 1, shadows: true, far: 1100, workers: 3 };
}
