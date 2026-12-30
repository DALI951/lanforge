import type { BuiltInGameModule } from '../sdk';
import { ZombieSiegeStage } from './ZombieSiegeStage';

export const gameModule: BuiltInGameModule = {
  id: '18-zombie-siege',
  version: '1.0.0',
  Stage: ZombieSiegeStage
};
