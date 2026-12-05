import type { Builder } from './core';
import { buildBell } from './bell';
import { buildCave } from './cave';
import { buildDyehouse } from './dyehouse';
import { buildCrossing } from './crossing';
import { buildCairn, buildShepherdHut, buildHamlet, buildCranePool, buildFootbridge, buildQuarry, buildWindOrgan, buildMillHouse } from './families';
import { buildFerryPost, buildRibs, buildBalconies, buildDrownedLane, buildWalker } from './families2';

export const BUILDERS: Record<string, Builder> = {
  buriedBell: buildBell,
  riftCave: buildCave,
  indigoTerraces: buildDyehouse,
  lanternHerd: buildCrossing,
  cairn: buildCairn, shepherdHut: buildShepherdHut, hamlet: buildHamlet, cranePool: buildCranePool,
  footbridge: buildFootbridge, quarry: buildQuarry, windOrgan: buildWindOrgan, millHouse: buildMillHouse,
  ferryPost: buildFerryPost, ribs: buildRibs, balconies: buildBalconies, drownedLane: buildDrownedLane, walker: buildWalker,
  sinkhole: buildCave,
};
