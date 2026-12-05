// Saves live in IndexedDB. Each write rotates the previous save into a backup
// slot, so a bad write can never take the only copy with it. Starting a new walk
// archives the old one instead of deleting it.
export interface JournalEntry { id: string; t: number; x: number; z: number; img: string; name: string; site?: string }
export interface SaveData {
  v: 1;
  seed: number;
  gen: number;
  pos: { x: number; y: number; z: number; yaw: number; pitch: number };
  time: number;
  siteState: Record<string, Record<string, any>>;
  thoughts: string[];
  visited: Record<string, { t: number; name: string; family: string; x: number; z: number }>;
  journal: JournalEntry[];
  trail: number[];
  marks: { x: number; z: number }[];
  settingsNote?: string;
  savedAt: number;
  playSecs: number;
  /** people walking with you, in order (older saves have none) */
  companions?: import('../people/companions').CompanionSave[];
}

const DB = 'beyond-the-next-ridge';
const STORE = 'saves';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    const r = fn(s);
    t.oncomplete = () => { res(r ? (r as IDBRequest<T>).result : undefined); db.close(); };
    t.onerror = () => { rej(t.error); db.close(); };
  });
}

function valid(d: any): d is SaveData {
  return d && d.v === 1 && typeof d.seed === 'number' && d.pos && Number.isFinite(d.pos.x) && Number.isFinite(d.pos.y) && Number.isFinite(d.pos.z) && Number.isFinite(d.time);
}

export class SaveStore {
  available = typeof indexedDB !== 'undefined';
  lastError = '';

  async load(): Promise<{ data: SaveData | null; from: string }> {
    if (!this.available) return { data: null, from: '' };
    try {
      for (const key of ['current', 'backup-1', 'backup-2']) {
        const d = await tx<any>('readonly', s => s.get(key));
        if (valid(d)) return { data: d, from: key };
      }
    } catch (e) { this.lastError = String(e); }
    return { data: null, from: '' };
  }

  async save(d: SaveData) {
    if (!this.available) return false;
    try {
      await tx('readwrite', s => {
        const g = s.get('current');
        g.onsuccess = () => {
          const prev = g.result;
          if (valid(prev)) {
            const g1 = s.get('backup-1');
            g1.onsuccess = () => { if (valid(g1.result)) s.put(g1.result, 'backup-2'); s.put(prev, 'backup-1'); s.put(d, 'current'); };
          } else s.put(d, 'current');
        };
      });
      this.lastError = '';
      return true;
    } catch (e) { this.lastError = String(e); return false; }
  }

  /** Put the current walk aside (never deleted) so a new one can begin. */
  async archive() {
    if (!this.available) return;
    const cur = await tx<any>('readonly', s => s.get('current'));
    if (!valid(cur)) return;
    await tx('readwrite', s => { s.put(cur, 'archive-' + Date.now()); s.delete('current'); s.delete('backup-1'); s.delete('backup-2'); });
  }

  async archives(): Promise<string[]> {
    if (!this.available) return [];
    const keys = await tx<IDBValidKey[]>('readonly', s => s.getAllKeys());
    return (keys ?? []).map(String).filter(k => k.startsWith('archive-'));
  }
}

// ------------------------------------------------------------------ trail cells
/** The travelled-ground map stores 8 m cells as packed integers. */
export const TRAIL_CELL = 8;
export function trailKey(x: number, z: number) {
  const cx = Math.floor(x / TRAIL_CELL) + 32768, cz = Math.floor(z / TRAIL_CELL) + 32768;
  return (cx & 0xffff) * 65536 + (cz & 0xffff);
}
export function trailCell(k: number) { return { cx: Math.floor(k / 65536) - 32768, cz: (k % 65536) - 32768 }; }
