import type { Builder } from './core';
import { buildBell } from './bell';
import { buildCave } from './cave';
import { buildDyehouse } from './dyehouse';
import { buildCrossing } from './crossing';

export const BUILDERS: Record<string, Builder> = {
  buriedBell: buildBell,
  riftCave: buildCave,
  indigoTerraces: buildDyehouse,
  lanternHerd: buildCrossing,
  sinkhole: buildCave,
};
