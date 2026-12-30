import type { BuiltInGameModule } from '../sdk';
import { NeonAirHockeyStage } from './NeonAirHockeyStage';

export const gameModule: BuiltInGameModule = {
  id: '21-neon-air-hockey',
  version: '1.0.0',
  Stage: NeonAirHockeyStage
};
