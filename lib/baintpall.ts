const spawnFacingCenter = (x: number, z: number) => ({ x, z, yaw: Math.atan2(x, z) });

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
    spawnFacingCenter(0, 9),
    spawnFacingCenter(0, -9),
    spawnFacingCenter(-8.8, -10),
    spawnFacingCenter(8.8, 10),
    spawnFacingCenter(8.8, -10),
    spawnFacingCenter(-8.8, 10),
    spawnFacingCenter(-10.1, 0),
    spawnFacingCenter(10.1, 0),
  ],
  teamSpawns: {
    orange: [spawnFacingCenter(0, 9), ...[-2.5, 2.5, -4.8, 4.8, -7.2, 7.2].map(x => spawnFacingCenter(x, 11))],
    blue: [spawnFacingCenter(0, -9), ...[2.5, -2.5, 4.8, -4.8, 7.2, -7.2].map(x => spawnFacingCenter(x, -11))],
  },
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
export const BAINTPALL_MAX_PLAYERS = 8;
export const BAINTPALL_TEAM_LABELS = { orange: "Orange", blue: "Blau" } as const;
export const BAINTPALL_TEAM_COLORS = { orange: "#ff865c", blue: "#64c6ec" } as const;
const BAINTPALL_PLAYER_COLORS = ["#ff865c", "#64c6ec", "#b568eb", "#27a56a", "#ecb020", "#eb6090", "#3872df", "#748050"] as const;

export type BaintpallMode = "ffa" | "teams";
export type BaintpallTeam = "orange" | "blue";

export function automaticBaintpallTarget(mode: BaintpallMode, playerCount: number) {
  if (playerCount <= 3) return BAINTPALL_DEFAULT_TARGET;
  if (playerCount <= 5) return mode === "teams" ? 10 : 7;
  return mode === "teams" ? 15 : 10;
}

export function getBaintpallPlayerColor(mode: BaintpallMode, team: BaintpallTeam | null, index: number) {
  return mode === "teams" && team ? BAINTPALL_TEAM_COLORS[team] : BAINTPALL_PLAYER_COLORS[index % BAINTPALL_PLAYER_COLORS.length];
}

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
  team: BaintpallTeam | null;
  waiting: boolean;
};

export type BaintpallState = {
  code: string;
  hostId: string;
  target: number;
  phase: "lobby" | "playing" | "finished";
  winnerId: string | null;
  winnerName: string | null;
  mode: BaintpallMode;
  manualTarget: number | null;
  teamScores: Record<BaintpallTeam, number>;
  winnerTeam: BaintpallTeam | null;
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
  | { type: "lobby" }
  | { type: "settings"; mode: BaintpallMode; manualTarget: number | null }
  | { type: "team"; team: BaintpallTeam }
  | ({ type: "input" } & BaintpallInput)
  | ({ type: "fire" } & BaintpallAim);

export type BaintpallServerMessage =
  | { type: "snapshot"; state: BaintpallState }
  | { type: "error"; message: string }
  | ({ type: "shot" } & BaintpallShot);
