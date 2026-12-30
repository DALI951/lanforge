import type { BuiltInGameModule } from '../sdk';
import { ChaosDeckStage } from './ChaosDeckStage';

export const gameModule: BuiltInGameModule = {
  id: '19-chaos-deck',
  version: '1.0.0',
  Stage: ChaosDeckStage
};
