import type { BuiltInGameModule } from '../sdk';
import { SwarmRtsStage } from './SwarmRtsStage';

export const gameModule: BuiltInGameModule = {
  id: '14-swarm-conquest-rts',
  version: '1.0.0',
  Stage: SwarmRtsStage
};
