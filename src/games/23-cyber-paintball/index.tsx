import type { BuiltInGameModule } from '../sdk';
import { CyberPaintballStage } from './CyberPaintballStage';

export const gameModule: BuiltInGameModule = {
  id: '23-cyber-paintball',
  version: '1.0.0',
  Stage: CyberPaintballStage
};
