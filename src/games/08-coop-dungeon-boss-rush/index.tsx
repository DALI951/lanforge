import type { BuiltInGameModule } from '../sdk';
import { DungeonBossStage } from './DungeonBossStage';

export const gameModule: BuiltInGameModule = {
  id: '08-coop-dungeon-boss-rush',
  version: '1.0.0',
  Stage: DungeonBossStage
};
