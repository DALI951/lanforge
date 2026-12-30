import type { BuiltInGameModule } from '../sdk';
import { HeistCrewStage } from './HeistCrewStage';

export const gameModule: BuiltInGameModule = {
  id: '22-heist-crew',
  version: '1.0.0',
  Stage: HeistCrewStage
};
