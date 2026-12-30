import type { BuiltInGameModule } from '../sdk';
import { StageComponent } from './StageComponent';
import { GAME_ID, GAME_VERSION } from './types';

export const gameModule: BuiltInGameModule = {
  id: GAME_ID,
  version: GAME_VERSION,
  Stage: StageComponent
};
