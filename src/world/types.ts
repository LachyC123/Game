// Pure data contracts shared by the planner (no rendering) and the builders.

export interface Surface { sedge: number; olive: number; mud: number; gravel: number; rock: number; path: number }

export interface Rect { minX: number; minZ: number; maxX: number; maxZ: number }

export interface TerrainMod extends Rect {
  /** Return modified height. Called with the height so far. */
  apply(x: number, z: number, h: number): number;
  surface?(x: number, z: number, s: Surface): void;
}

/** A site-owned high-resolution ground region; chunk terrain is cut out here. */
export interface GroundPatch extends Rect {
  res: number;
  /** null = no ground here (an opening the site covers with its own geometry) */
  height(x: number, z: number): number | null;
  /** where height is null: the smooth level a cave's rock floor takes there (a rim ledge, a
   *  passage floor). Without it the floor follows the lowest ground around the opening. */
  under?(x: number, z: number): number;
  surface?(x: number, z: number, s: Surface): void;
}

export interface WaterDef extends Rect {
  kind: 'river' | 'pool' | 'channel' | 'tide' | 'vat';
  /** static water is meshed by chunks; dynamic water is rendered by its site */
  dynamic: boolean;
  level(x: number, z: number, time: number): number | null;
  flow?(x: number, z: number, time: number): { x: number; z: number; speed: number } | null;
  /** coloured water (dye) */
  tint?: [number, number, number];
}

export interface ClearZone { x: number; z: number; r: number }

export interface SiteSignature {
  family: string;
  topology: string; // spiral | through | loop | dead-end | moving-circuit | span | layered | cyclical | ring
  access: string[]; // verbs: walk, squeeze, climb, ride, wade, cross-when-drained, descend, call, open, sit ...
  silhouette: string;
  relation: string; // what it relates to nearby: river, ridge, quarry-stone, tide, route ...
  scale: 'small' | 'medium' | 'large';
}

export interface SitePlan {
  id: string; // stable address
  family: string;
  x: number; z: number; y: number; rot: number;
  radius: number;
  seed: number;
  mods: TerrainMod[];
  patches: GroundPatch[];
  waters: WaterDef[];
  clear: ClearZone[];
  sig: SiteSignature;
  name: string; // descriptive default for the journal, never shown as a label
  loadRadius: number;
  params: Record<string, any>;
  /** underground volumes where the ground safety net must not lift the player */
  underground?: (Rect & { minY: number; maxY: number })[];
  notes?: string[]; // planner decisions / fallbacks
  authored?: boolean;
}

export const emptySurface = (): Surface => ({ sedge: 0, olive: 0, mud: 0, gravel: 0, rock: 0, path: 0 });
export function inRect(r: Rect, x: number, z: number, m = 0) { return x >= r.minX - m && x <= r.maxX + m && z >= r.minZ - m && z <= r.maxZ + m; }
