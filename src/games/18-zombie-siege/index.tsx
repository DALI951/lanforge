import type { BuiltInGameModule } from '../sdk';
import { ZombieSiegeStage } from './ZombieSiegeStage';

export const gameModule: BuiltInGameModule = {
  id: '18-zombie-siege',
  version: '2.1.0',
  Stage: ZombieSiegeStage
};
