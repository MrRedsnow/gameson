import type { CatanPhase, CatanView } from "./catan";
import type { CatanMapTheme } from "./catan-map-theme";
import type { CatanPlayerMode, CatanPlayerTier } from "./catan-player-count";

export type CatanLobbyPlayer = { id: string; name: string; preferredColor?: number };

export type CatanLobbyState = {
  lobby: {
    id: string; name: string; hostPlayerId: string; targetPoints: number; discoverable: boolean; revision: number;
    playerMode: CatanPlayerMode; playerTier: CatanPlayerTier; capacity: number;
    islandSize: CatanPlayerMode; islandTier: CatanPlayerTier;
    mapTheme: CatanMapTheme;
  };
  members: CatanLobbyPlayer[];
  me: { id: string; name: string };
  game: CatanView | null;
};

type CatanPublicLobby = Pick<CatanLobbyState["lobby"], "id" | "name" | "revision" | "capacity" | "mapTheme">;

export type CatanLobbyOverview = {
  lobby: CatanPublicLobby;
  members: Pick<CatanLobbyPlayer, "id" | "name">[];
  rounds: { id: string; phase: Exclude<CatanPhase, "finished">; turn: number; playerCount: number }[];
  joinable: boolean;
};

export type CatanSpectatorState = { lobby: CatanPublicLobby; game: CatanView };

export type CatanLiveClientMessage = { type: "authenticate"; token: string } | { type: "ping" };
export type CatanLiveServerMessage =
  | { type: "hello" | "state"; state: CatanLobbyState }
  | { type: "pong" }
  | { type: "revoked"; status: 401 | 404; message: string };
