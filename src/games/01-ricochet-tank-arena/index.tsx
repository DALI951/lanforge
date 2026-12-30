import type { BuiltInGameModule } from '../sdk';
import { StageComponent } from './TankArenaStage';

export const gameModule: BuiltInGameModule = {
  id: '01-ricochet-tank-arena',
  version: '1.0.0',
  Stage: StageComponent
};
