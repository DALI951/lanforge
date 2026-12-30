export type ShadowMode = 'Classic Deduction' | '2-Impostor Chaos' | 'Speed Tasks';

export type PlayerRole = 'crewmate' | 'impostor';

export type GamePhase = 'role-reveal' | 'playing' | 'meeting' | 'ejection' | 'gameover';

export type TaskKind = 'wire-match' | 'reactor-keypad' | 'fuel-hold' | 'shield-align';

export type SabotageType = 'none' | 'lights' | 'reactor';

export type RoomId =
  | 'bridge'
  | 'medbay'
  | 'reactor'
  | 'engines'
  | 'electrical'
  | 'storage'
  | 'security'
  | 'navigation';

export interface GameConfig {
  mode: ShadowMode;
  impostors: number;
  killCooldown: number;
  discussionTime: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export interface StationRoom {
  id: RoomId;
  name: string;
  rect: Rect;
  floorColor: string;
  accentColor: string;
  labelX: number;
  labelY: number;
}

export interface VentNode {
  id: string;
  roomId: RoomId;
  x: number;
  y: number;
  links: string[];
}

export interface TaskStation {
  id: string;
  roomId: RoomId;
  label: string;
  kind: TaskKind;
  x: number;
  y: number;
}

export interface SabotagePanel {
  id: string;
  type: 'lights' | 'reactor';
  roomId: RoomId;
  label: string;
  x: number;
  y: number;
}

export interface Waypoint {
  id: string;
  x: number;
  y: number;
  roomId?: RoomId;
  neighbors: string[];
}

export interface StationMapData {
  width: number;
  height: number;
  rooms: StationRoom[];
  corridors: Rect[];
  walls: Rect[];
  occlusionSegments: Segment[];
  vents: VentNode[];
  tasks: TaskStation[];
  sabotagePanels: SabotagePanel[];
  emergencyButton: { x: number; y: number; radius: number };
  waypoints: Waypoint[];
}

export interface PlayerState {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  disconnected?: boolean;
  role: PlayerRole;
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number; // -1 left, 1 right
  walkPhase: number;
  inVentId: string | null;
  killCooldown: number;
  emergencyUsesLeft: number;
  assignedTaskIds: string[];
  completedTaskIds: string[];
  holdingReactorPanelId: string | null;
}

export interface DeadBody {
  id: string;
  victimId: string;
  victimName: string;
  color: string;
  x: number;
  y: number;
  roomName: string;
  killedAt: number;
}

export interface MeetingChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  system?: boolean;
  timestamp: number;
}

export interface MeetingState {
  callerId: string;
  callerName: string;
  reason: 'emergency' | 'body';
  victimName?: string;
  victimColor?: string;
  roomName?: string;
  timeLeft: number;
  votes: Record<string, string>; // voterId -> targetId | 'skip'
  chat: MeetingChatMessage[];
  votingLocked: boolean;
}

export interface EjectionState {
  ejectedId: string | null;
  ejectedName: string | null;
  ejectedColor: string | null;
  wasImpostor: boolean;
  reasonText: string;
  impostorsRemaining: number;
  timeLeft: number;
}

export interface SabotageState {
  type: SabotageType;
  timer: number; // Used for reactor meltdown countdown
  cooldown: number;
  reactorHoldProgress: number; // 0..1 when 1 player holds a panel
}

export interface SnapshotPlayer {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  disconnected?: boolean;
  role: PlayerRole;
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  walkPhase: number;
  inVentId: string | null;
  killCooldown: number;
  emergencyUsesLeft: number;
  assignedTaskIds: string[];
  completedTaskIds: string[];
  holdingReactorPanelId: string | null;
}

export interface SnapshotPacket {
  type: 'ss-snapshot';
  tick: number;
  phase: GamePhase;
  phaseTimer: number;
  winner: 'crewmates' | 'impostors' | null;
  winReason: string;
  taskCompleted: number;
  taskTotal: number;
  sabotage: SabotageState;
  emergencyCooldown: number;
  players: SnapshotPlayer[];
  bodies: DeadBody[];
  meeting: MeetingState | null;
  ejection: EjectionState | null;
}

export interface ClientInputPacket {
  type: 'ss-input';
  dx: number;
  dy: number;
  holdingReactorPanelId: string | null;
}

export type ClientActionPacket =
  | { type: 'ss-action'; action: 'kill'; targetId?: string }
  | { type: 'ss-action'; action: 'report' }
  | { type: 'ss-action'; action: 'emergency' }
  | { type: 'ss-action'; action: 'complete-task'; taskId: string }
  | { type: 'ss-action'; action: 'fix-lights' }
  | { type: 'ss-action'; action: 'sabotage'; sabotageType: 'lights' | 'reactor' }
  | { type: 'ss-action'; action: 'vent-toggle' }
  | { type: 'ss-action'; action: 'vent-move'; ventId: string }
  | { type: 'ss-action'; action: 'vote'; targetId: string } // playerId or 'skip'
  | { type: 'ss-action'; action: 'chat'; text: string }
  | { type: 'ss-action'; action: 'restart' };

export interface EventPacket {
  type: 'ss-event';
  kind:
    | 'kill'
    | 'meeting'
    | 'body-report'
    | 'task-done'
    | 'sabotage-start'
    | 'sabotage-fixed'
    | 'vent'
    | 'vote'
    | 'eject'
    | 'gameover';
  actorId?: string;
  message?: string;
}

export type ShadowSignalPacket =
  | SnapshotPacket
  | ClientInputPacket
  | ClientActionPacket
  | EventPacket;
