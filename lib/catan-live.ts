import type { CatanPhase, CatanView } from "./catan";
import type { CatanMapTheme } from "./catan-map-theme";
import type { CatanPlayerMode, CatanPlayerTier } from "./catan-player-count";
import type { CatanTimeOfDay } from "./catan-time-of-day";

export type CatanLobbyPlayer = { id: string; name: string; preferredColor?: number };

export type CatanLobbyState = {
  serverNow: number;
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

export type CatanLiveClientMessage = { type: "authenticate"; token: string } | { type: "ping" };
export type CatanLiveServerMessage =
  | { type: "hello" | "state"; state: CatanLobbyState }
  | { type: "pong" }
  | { type: "revoked"; status: 401 | 404; message: string };
