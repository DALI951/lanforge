import type React from 'react';
import type { ActiveRoomState, GameDefinition } from '@shared/types';

export interface BuiltInGameProps {
  room: ActiveRoomState;
  game: GameDefinition;
  onExitToLobby: () => void;
  onLeaveRoom: () => void;
}

export interface BuiltInGameModule {
  id: string;
  version: string;
  Stage: React.ComponentType<BuiltInGameProps>;
}
