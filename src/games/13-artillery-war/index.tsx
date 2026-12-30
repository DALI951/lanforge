import type { BuiltInGameModule } from '../sdk';
import { ArtilleryStage } from './ArtilleryStage';

export const gameModule: BuiltInGameModule = {
  id: '13-artillery-war',
  version: '1.0.0',
  Stage: ArtilleryStage
};
