const spawnFacingCenter = (x: number, z: number) => ({ x, z, yaw: Math.atan2(x, z) });

export type BaintpallMapId = "kistenhof" | "gaenge" | "lagerhalle" | "doppelhof";
export type BaintpallMarkerId = "single" | "rapid" | "spread";

type BaintpallCover = Readonly<{ x: number; z: number; width: number; depth: number; height: number }>;
export type BaintpallSpawn = Readonly<{ x: number; z: number; yaw: number }>;

export type BaintpallMap = Readonly<{
  name: string;
  description: string;
  recommendedPlayers: readonly [number, number];
  width: number;
  depth: number;
  wallHeight: number;
  cover: readonly BaintpallCover[];
  spawns: readonly BaintpallSpawn[];
  teamSpawns: Readonly<Record<BaintpallTeam, readonly BaintpallSpawn[]>>;
  respawnSpawns: readonly BaintpallSpawn[];
}>;

export const BAINTPALL_DEFAULT_MAP_ID: BaintpallMapId = "kistenhof";
export const BAINTPALL_DEFAULT_MARKER_ID: BaintpallMarkerId = "single";

const teamSpawnsAtEnds = (first: number, row: number, spacing: number) => ({
  orange: [spawnFacingCenter(0, first), ...[-1, 1, -2, 2, -3, 3].map(slot => spawnFacingCenter(slot * spacing, row))],
  blue: [spawnFacingCenter(0, -first), ...[1, -1, 2, -2, 3, -3].map(slot => spawnFacingCenter(slot * spacing, -row))],
});

const perimeterSpawns = (end: number, cornerX: number, cornerZ: number, sideX: number) => [
  spawnFacingCenter(0, end),
  spawnFacingCenter(0, -end),
  spawnFacingCenter(-cornerX, -cornerZ),
  spawnFacingCenter(cornerX, cornerZ),
  spawnFacingCenter(cornerX, -cornerZ),
  spawnFacingCenter(-cornerX, cornerZ),
  spawnFacingCenter(-sideX, 0),
  spawnFacingCenter(sideX, 0),
];

const symmetricRespawns = (positions: readonly (readonly [number, number])[]) => positions.flatMap(([x, z]) => [
  spawnFacingCenter(x, z), spawnFacingCenter(-x, -z),
]);

const kistenhof: BaintpallMap = {
  name: "Kistenhof",
  description: "Offene Flächen und Kisten als Deckung.",
  recommendedPlayers: [2, 4],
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
  spawns: perimeterSpawns(9, 8.8, 10, 10.1),
  teamSpawns: {
    orange: [spawnFacingCenter(0, 9), ...[-2.5, 2.5, -4.8, 4.8, -7.2, 7.2].map(x => spawnFacingCenter(x, 11))],
    blue: [spawnFacingCenter(0, -9), ...[2.5, -2.5, 4.8, -4.8, 7.2, -7.2].map(x => spawnFacingCenter(x, -11))],
  },
  respawnSpawns: symmetricRespawns([
    [3.5, -3.5], [3.5, 1.5], [1.5, -1], [5.5, -1],
    [9.5, -6], [6.5, -6], [8, -8.5], [8, -3.5],
    [9.5, -7.5], [6.5, -4.5], [10, -10.5], [4, -6],
  ]),
};

export const BAINTPALL_MAPS: Readonly<Record<BaintpallMapId, BaintpallMap>> = {
  kistenhof,
  gaenge: {
    name: "Gänge",
    description: "Schmale Wege mit Deckung an den Ecken.",
    recommendedPlayers: [2, 4],
    width: 24,
    depth: 24,
    wallHeight: 3.4,
    cover: [
      { x: -4.8, z: -4.6, width: 1.1, depth: 9, height: 3 },
      { x: 4.8, z: 4.6, width: 1.1, depth: 9, height: 3 },
      { x: -3, z: 4.5, width: 8, depth: 1.1, height: 3 },
      { x: 3, z: -4.5, width: 8, depth: 1.1, height: 3 },
      { x: -8.5, z: 1.2, width: 1.1, depth: 6, height: 3 },
      { x: 8.5, z: -1.2, width: 1.1, depth: 6, height: 3 },
      { x: 0, z: 0, width: 1.2, depth: 2.4, height: 1.9 },
    ],
    spawns: perimeterSpawns(9.25, 9.75, 8.8, 10.9),
    teamSpawns: teamSpawnsAtEnds(9.25, 10.4, 2.2),
    respawnSpawns: symmetricRespawns([
      [2, -2.5], [2, 0], [3.5, 3], [6, 4],
      [4.5, 10], [2, -3.5], [2, -5.5], [6, -5.5],
      [7.5, -1.5], [9.5, -1.5], [7, 2.5], [10, 4],
    ]),
  },
  lagerhalle: {
    name: "Lagerhalle",
    description: "Mehrere breite Wege führen um die zentrale Lagerfläche.",
    recommendedPlayers: [4, 8],
    width: 38,
    depth: 34,
    wallHeight: 4.8,
    cover: [
      { x: 0, z: 0, width: 6, depth: 4.5, height: 2.4 },
      { x: -9, z: 0, width: 3, depth: 10, height: 3 },
      { x: 9, z: 0, width: 3, depth: 10, height: 3 },
      { x: -13, z: -9.5, width: 4, depth: 4, height: 2.5 },
      { x: 13, z: 9.5, width: 4, depth: 4, height: 2.5 },
      { x: 3, z: -9, width: 4, depth: 2, height: 1.7 },
      { x: -3, z: 9, width: 4, depth: 2, height: 1.7 },
    ],
    spawns: perimeterSpawns(14, 16.3, 13.4, 17.2),
    teamSpawns: teamSpawnsAtEnds(14, 14.5, 4),
    respawnSpawns: symmetricRespawns([
      [3.5, 0], [3.5, -1], [0, -3], [1.5, -7], [3, -7.5],
      [7, -1], [11, 0], [9, 5.5], [9, -5.5],
      [15.5, 9.5], [13, 12], [13, 7],
    ]),
  },
  doppelhof: {
    name: "Doppelhof",
    description: "Zwei Höfe mit Verbindungen in der Mitte und an den Seiten.",
    recommendedPlayers: [4, 8],
    width: 42,
    depth: 34,
    wallHeight: 3.8,
    cover: [
      { x: -11, z: 0, width: 11, depth: 1.4, height: 3.6 },
      { x: 11, z: 0, width: 11, depth: 1.4, height: 3.6 },
      { x: 0, z: 0, width: 3.5, depth: 2.8, height: 2.6 },
      { x: -10.5, z: -8, width: 4.5, depth: 5, height: 2 },
      { x: 10.5, z: 8, width: 4.5, depth: 5, height: 2 },
      { x: 10, z: -10, width: 4, depth: 3.8, height: 1.7 },
      { x: -10, z: 10, width: 4, depth: 3.8, height: 1.7 },
      { x: 2.5, z: -8, width: 3.8, depth: 2.4, height: 2.4 },
      { x: -2.5, z: 8, width: 3.8, depth: 2.4, height: 2.4 },
    ],
    spawns: perimeterSpawns(14, 18, 12.8, 19),
    teamSpawns: teamSpawnsAtEnds(14, 14.5, 4.1),
    respawnSpawns: symmetricRespawns([
      [2, -3.5], [1.5, -2], [2.5, -4.5], [13, 1.5],
      [11, -1.5], [7, 1.5], [16, 1.5], [13.5, 8],
      [7.5, 8], [10.5, 11], [2.5, -10], [5, -8],
    ]),
  },
};

type BaintpallRayOffset = Readonly<{ yawOffset: number; pitchOffset: number }>;
type BaintpallMarker = Readonly<{
  name: string;
  description: string;
  cooldownMs: number;
  range: number;
  automatic: boolean;
  rays: readonly BaintpallRayOffset[];
}>;

const centerRay = { yawOffset: 0, pitchOffset: 0 };

export const BAINTPALL_MARKERS: Readonly<Record<BaintpallMarkerId, BaintpallMarker>> = {
  single: {
    name: "Einzelschuss", description: "Präzise auf lange Distanz.",
    cooldownMs: 650, range: 48, automatic: false, rays: [centerRay],
  },
  rapid: {
    name: "Schnellfeuer", description: "Kurze Schussabstände, mittlere Reichweite. Zum Feuern gedrückt halten.",
    cooldownMs: 270, range: 24, automatic: true, rays: [centerRay],
  },
  spread: {
    name: "Streu", description: "Ein breiter Farbfächer für kurze Distanzen.",
    cooldownMs: 920, range: 12.5, automatic: false,
    rays: [centerRay, { yawOffset: -0.145, pitchOffset: 0 }, { yawOffset: 0.145, pitchOffset: 0 },
      { yawOffset: -0.08, pitchOffset: 0.075 }, { yawOffset: 0.08, pitchOffset: 0.075 },
      { yawOffset: -0.08, pitchOffset: -0.075 }, { yawOffset: 0.08, pitchOffset: -0.075 }],
  },
};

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
export const BAINTPALL_WALL_PAINT_LIMIT = 128;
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
  markerId: BaintpallMarkerId;
};

export type BaintpallState = {
  code: string;
  hostId: string;
  target: number;
  phase: "lobby" | "playing" | "finished";
  winnerId: string | null;
  winnerName: string | null;
  mode: BaintpallMode;
  mapId: BaintpallMapId;
  manualTarget: number | null;
  teamScores: Record<BaintpallTeam, number>;
  winnerTeam: BaintpallTeam | null;
  players: BaintpallPlayer[];
};

export type BaintpallAim = { yaw: number; pitch: number };
export type BaintpallInput = BaintpallAim & { forward: number; strafe: number };

type ArenaPoint = { x: number; y: number; z: number };
export type BaintpallWallNormal = "+x" | "-x" | "+z" | "-z";
export type BaintpallWallSplash = {
  id: number;
  point: ArenaPoint;
  normal: BaintpallWallNormal;
  coverIndex: number | null;
  color: string;
};

type BaintpallShotTrace = { to: ArenaPoint; hit: string | null; wallSplash?: BaintpallWallSplash };
export type BaintpallShot = BaintpallShotTrace & {
  from: ArenaPoint;
  markerId?: BaintpallMarkerId;
  color?: string;
  trails?: BaintpallShotTrace[];
};

export type BaintpallClientMessage =
  | { type: "authenticate"; token: string }
  | { type: "start" }
  | { type: "leave" }
  | { type: "lobby" }
  | { type: "settings"; mode: BaintpallMode; manualTarget: number | null; mapId?: BaintpallMapId }
  | { type: "team"; team: BaintpallTeam }
  | { type: "marker"; markerId: BaintpallMarkerId }
  | ({ type: "input" } & BaintpallInput)
  | ({ type: "fire" } & BaintpallAim);

export type BaintpallServerMessage =
  | { type: "snapshot"; state: BaintpallState }
  | { type: "wall-paint"; splashes: BaintpallWallSplash[] }
  | { type: "error"; message: string }
  | ({ type: "shot" } & BaintpallShot);
