export const BAINTPALL_ARENA = {
  width: 22,
  depth: 26,
  wallHeight: 3.2,
  cover: [
    { x: -5, z: -7, width: 3, depth: 2.5, height: 1.4 },
    { x: 5, z: 7, width: 3, depth: 2.5, height: 1.4 },
    { x: -3.5, z: 1, width: 3, depth: 3, height: 2.05 },
    { x: 3.5, z: -1, width: 3, depth: 3, height: 2.05 },
    { x: -8, z: 6, width: 2, depth: 4, height: 2.1 },
    { x: 8, z: -6, width: 2, depth: 4, height: 2.1 },
  ],
  spawns: [
    { x: 0, z: 9, yaw: 0 },
    { x: 0, z: -9, yaw: Math.PI },
  ],
} as const;

export const BAINTPALL_PLAYER_RADIUS = 0.37;
export const BAINTPALL_EYE_HEIGHT = 1.53;
export const BAINTPALL_PLAYER_HEIGHT = 1.73;
export const BAINTPALL_MOVE_SPEED = 5;
export const BAINTPALL_MAX_PITCH = Math.PI / 2 - 0.1;
export const BAINTPALL_DEFAULT_TARGET = 5;
export const BAINTPALL_MIN_TARGET = 1;
export const BAINTPALL_MAX_TARGET = 50;
export const BAINTPALL_MAX_NAME_LENGTH = 24;

export type BaintpallSession = { code: string; playerId: string; token: string };

export type BaintpallLobbySummary = { code: string; hostName: string; target: number; playerCount: number };

export type BaintpallPlayer = {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  score: number;
  alive: boolean;
  connected: boolean;
  respawnAt: number | null;
};

export type BaintpallState = {
  code: string;
  hostId: string;
  target: number;
  phase: "lobby" | "playing" | "finished";
  winnerId: string | null;
  players: BaintpallPlayer[];
};

export type BaintpallAim = { yaw: number; pitch: number };
export type BaintpallInput = BaintpallAim & { forward: number; strafe: number };

type ArenaPoint = { x: number; y: number; z: number };
export type BaintpallShot = { from: ArenaPoint; to: ArenaPoint; hit: string | null };

export type BaintpallClientMessage =
  | { type: "authenticate"; token: string }
  | { type: "start" }
  | { type: "leave" }
  | ({ type: "input" } & BaintpallInput)
  | ({ type: "fire" } & BaintpallAim);

export type BaintpallServerMessage =
  | { type: "snapshot"; state: BaintpallState }
  | { type: "error"; message: string }
  | ({ type: "shot" } & BaintpallShot);
