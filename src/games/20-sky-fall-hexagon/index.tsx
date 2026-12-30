import type { BuiltInGameModule } from '../sdk';
import { SkyFallStage } from './SkyFallStage';

export const gameModule: BuiltInGameModule = {
  id: '20-sky-fall-hexagon',
  version: '1.0.0',
  Stage: SkyFallStage
};
