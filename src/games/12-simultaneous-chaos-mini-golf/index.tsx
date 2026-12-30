import type { BuiltInGameModule } from '../sdk';
import { StageComponent } from './StageComponent';

export const gameModule: BuiltInGameModule = {
  id: '12-simultaneous-chaos-mini-golf',
  version: '1.0.0',
  Stage: StageComponent
};
