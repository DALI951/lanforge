import type { BuiltInGameModule } from '../sdk';
import { BumperSoccerStage } from './BumperSoccerStage';

export const gameModule: BuiltInGameModule = {
  id: '05-neon-bumper-soccer',
  version: '1.0.0',
  Stage: BumperSoccerStage
};
