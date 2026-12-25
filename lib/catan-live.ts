import type { CatanPhase, CatanView } from "./catan";
import type { CatanMapTheme } from "./catan-map-theme";
import type { CatanPlayerMode, CatanPlayerTier } from "./catan-player-count";
import type { CatanMapPingEvent, CatanReactionEvent } from "./catan-reactions";
import type { CatanTimeOfDay } from "./catan-time-of-day";

export type CatanLobbyPlayer = { id: string; name: string; preferredColor?: number };
export const CATAN_PATCH_READ_SECONDS = 20;
export const CATAN_ABSENT_MS = 90_000;
export const CATAN_TURN_SECONDS = [0, 60, 90, 120, 180] as const;
export type CatanOnlineState = {
  turnSeconds: number; substitute: boolean; deadline: number | null;
  actors: string[]; onlineIds: string[]; readyIds: string[]; botIds: string[];
  abortVotes: string[]; abortNeeded: number;
};
export type CatanSavedSeat = { lobbyId: string; name: string; playerName: string; playing: boolean };

export type CatanLobbyState = {
  serverNow: number;
  online?: CatanOnlineState;
  lobby: {
    id: string; name: string; hostPlayerId: string; targetPoints: number; discoverable: boolean; spectatorsAllowed: boolean; revision: number;
    playerMode: CatanPlayerMode; playerTier: CatanPlayerTier; capacity: number;
    islandSize: CatanPlayerMode; islandTier: CatanPlayerTier;
    mapTheme: CatanMapTheme;
    timeOfDay: CatanTimeOfDay;
  };
  members: CatanLobbyPlayer[];
  me: { id: string; name: string };
  game: CatanView | null;
};

type CatanPublicLobby = Pick<CatanLobbyState["lobby"], "id" | "name" | "revision" | "capacity" | "mapTheme" | "timeOfDay">;

export type CatanLobbyOverview = {
  lobby: Pick<CatanPublicLobby, "id" | "name" | "capacity">;
  members: Pick<CatanLobbyPlayer, "id" | "name">[];
  rounds: { id: string; phase: Exclude<CatanPhase, "finished">; turn: number; playerCount: number }[];
  joinable: boolean;
};

export type CatanListedRound = CatanLobbyOverview["rounds"][number] & { lobbyId: string; name: string };

export type CatanSpectatorState = { serverNow: number; lobby: CatanPublicLobby; game: CatanView };

export type CatanTransientMessage =
  | ({ type: "reaction" } & Omit<CatanReactionEvent, "playerId">)
  | ({ type: "map_ping"; mapId?: string } & Omit<CatanMapPingEvent, "playerId">);
export type CatanLiveClientMessage =
  | { type: "authenticate"; token: string }
  | { type: "ping" }
  | CatanTransientMessage;
export type CatanLiveServerMessage =
  | { type: "hello" | "state"; state: CatanLobbyState }
  | { type: "pong" }
  | (CatanTransientMessage & { playerId: string })
  | { type: "revoked"; status: 401 | 404; message: string };
