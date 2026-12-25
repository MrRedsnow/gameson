import { catanWakeAt } from "../lib/catan-online-server";
import { authenticateCatanToken, catanLobbyGame, catanLobbyMembers, catanLobbyView, readActiveCatanLobby, readCatanLobby, type CatanLobby, type CatanLobbyDatabase } from "../lib/catan-lobby-server";
import type { CatanLiveServerMessage, CatanTransientMessage } from "../lib/catan-live";
import type { CatanLobbyPublication } from "../lib/catan-live-server";
import { isCatanReaction, isMapPingCoordinate } from "../lib/catan-reactions";

type LiveSocket = WebSocket & { serializeAttachment(value: unknown): void; deserializeAttachment(): Attachment | null };
type Attachment = { lobbyId: string; deadline: number; revision: number; memberId?: string; tokenHash?: string; authenticatedAt?: number };
type LiveContext = {
  acceptWebSocket(socket: WebSocket): void;
  getWebSockets(): LiveSocket[];
  setWebSocketAutoResponse(pair: unknown): void;
  getWebSocketAutoResponseTimestamp(socket: WebSocket): Date | null;
  storage: {
    getAlarm(): Promise<number | null>; setAlarm(time: number): Promise<void>;
    get<T>(key: string): Promise<T | undefined>; put(key: string, value: string): Promise<void>; delete(key: string): Promise<boolean>;
  };
};
type LiveEnv = { DB: CatanLobbyDatabase };
type ReactionSeat = { tokenHash: string; nextAt: Record<CatanTransientMessage["type"], number> };
const AUTH_TIMEOUT_MS = 10000;
// Clients ping every 30 seconds. Allow for background timer throttling, but never
// advertise a half-open connection indefinitely after a network interruption.
const PRESENCE_TIMEOUT_MS = 90000;
const SCHEDULED_LOBBY = "pendingCheatLobby";
const REACTION_LIMITS = {
  reaction: { intervalMs: 80, burst: 16 },
  map_ping: { intervalMs: 500, burst: 3 },
};

/** Public changes are broadcast through one hibernating object per lobby. D1 owns all mutations. */
export class CatanLobbyLive {
  private queue: Promise<void> = Promise.resolve();
  private latest: CatanLobby | null = null;
  private revision = 0;
  private lobbyId: string | null = null;
  private reactionRound?: { revision: number; gameId: string; mapId?: string; players: Map<string, ReactionSeat> };

  constructor(private ctx: LiveContext, private env: LiveEnv) {
    for (const socket of ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment();
      if (attachment) { this.lobbyId ??= attachment.lobbyId; this.revision = Math.max(this.revision, attachment.revision); }
    }
    // These exact messages do not wake a hibernating object or expose any game data.
    const { WebSocketRequestResponsePair } = globalThis as unknown as { WebSocketRequestResponsePair: new (request: string, response: string) => unknown };
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run, run);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async scheduleAlarm(deadline: number) {
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > deadline) await this.ctx.storage.setAlarm(deadline);
  }

  private async watchRound(lobby: CatanLobby | null) {
    if (!lobby) return;
    const game = catanLobbyGame(lobby);
    const wake = game && catanWakeAt(lobby, game);
    if (wake === null) return;
    // Socket attachments alone cannot identify the lobby after everyone disconnects.
    await this.ctx.storage.put(SCHEDULED_LOBBY, lobby.id);
    await this.scheduleAlarm(wake);
  }

  private send(socket: LiveSocket, message: CatanLiveServerMessage) {
    try { socket.send(JSON.stringify(message)); return true; }
    catch { try { socket.close(1011, "Live-Verbindung unterbrochen"); } catch { /* Already closed. */ } return false; }
  }

  private revoke(socket: LiveSocket, status: 401 | 404) {
    this.send(socket, { type: "revoked", status, message: status === 404 ? "Diese Lobby gibt es nicht mehr." : "Bitte tritt der Lobby erneut bei." });
    try { socket.close(1008, status === 404 ? "Lobby beendet" : "Zugang nicht mehr gültig"); } catch { /* Already closed. */ }
  }

  private broadcast(lobby: CatanLobby | null) {
    const members = lobby ? catanLobbyMembers(lobby) : [];
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment();
      if (!attachment?.memberId) continue;
      if (!lobby) { this.revoke(socket, 404); continue; }
      const member = members.find((member) => member.id === attachment.memberId && member.tokenHash === attachment.tokenHash);
      if (!member) { this.revoke(socket, 401); continue; }
      if (lobby.revision <= attachment.revision) continue;
      if (this.send(socket, { type: "state", state: catanLobbyView(lobby, member) })) socket.serializeAttachment({ ...attachment, revision: lobby.revision });
    }
  }

  private async relayReaction(origin: LiveSocket, sender: Attachment, message: CatanTransientMessage) {
    if (!sender.memberId || !sender.tokenHash || sender.lobbyId !== this.lobbyId) return;
    // Rebuild the audience once per revision, including after hibernation.
    // A flurry of taps never parses the board repeatedly or writes game state.
    if (this.reactionRound?.revision !== this.revision) {
      const lobby = this.latest ?? await readCatanLobby(sender.lobbyId, this.env.DB);
      if (!lobby || lobby.revision !== this.revision) return;
      this.latest ??= lobby;
      const game = catanLobbyGame(lobby);
      if (!game || game.phase === "finished" || game.winner) return;
      const previous = this.reactionRound?.gameId === game.id ? this.reactionRound.players : undefined;
      const players = new Map<string, ReactionSeat>();
      for (const { id, tokenHash } of catanLobbyMembers(lobby)) {
        if (!game.players.some(player => player.id === id)) continue;
        players.set(id, { tokenHash, nextAt: previous?.get(id)?.nextAt ?? { reaction: 0, map_ping: 0 } });
      }
      this.reactionRound = { revision: lobby.revision, gameId: game.id, mapId: game.mapVote?.id, players };
    }
    const round = this.reactionRound;
    const player = round.players.get(sender.memberId);
    if (round.gameId !== message.gameId || player?.tokenHash !== sender.tokenHash) return;
    if (message.type === "map_ping" && round.mapId !== message.mapId) return;
    // Allow rapid bursts, sharing the budget across all tabs for one seat.
    const now = Date.now();
    const { intervalMs, burst } = REACTION_LIMITS[message.type];
    const nextAt = player.nextAt[message.type];
    if (nextAt - now >= intervalMs * burst) return;
    player.nextAt[message.type] = Math.max(now, nextAt) + intervalMs;
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === origin || socket.readyState !== WebSocket.OPEN) continue;
      const target = socket.deserializeAttachment();
      if (!target?.memberId || !target.tokenHash || target.lobbyId !== sender.lobbyId ||
          round.players.get(target.memberId)?.tokenHash !== target.tokenHash) continue;
      this.send(socket, { ...message, playerId: sender.memberId });
    }
  }

  private async hasLivePlayer(query: URLSearchParams) {
    const id = query.get("lobby");
    const revision = Number(query.get("revision"));
    if (!id || id !== this.lobbyId || revision < this.revision) return false;
    const sockets = this.ctx.getWebSockets();
    if (!sockets.length) return false;
    // Hibernation preserves socket attachments but drops the in-memory lobby.
    const lobby = this.latest?.revision === revision ? this.latest : await readCatanLobby(id, this.env.DB);
    if (!lobby || lobby.spectators_allowed !== 1 || lobby.revision !== revision || this.revision > revision) return false;
    if (this.revision === revision) this.latest ??= lobby;
    const game = catanLobbyGame(lobby);
    if (!game || game.id !== query.get("game") || game.phase === "finished" || game.winner) return false;
    const members = catanLobbyMembers(lobby);
    const cutoff = Date.now() - PRESENCE_TIMEOUT_MS;
    return sockets.some((socket) => {
      if (socket.readyState !== WebSocket.OPEN) return false;
      const seat = socket.deserializeAttachment();
      if (!seat?.memberId || seat.lobbyId !== id || !seat.tokenHash) return false;
      const ping = this.ctx.getWebSocketAutoResponseTimestamp(socket);
      return Math.max(ping?.getTime() ?? 0, seat.authenticatedAt ?? 0) >= cutoff
        && members.some(member => member.id === seat.memberId && member.tokenHash === seat.tokenHash)
        && game.players.some(player => player.id === seat.memberId);
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/presence" && request.method === "GET") {
      return new Response(null, { status: await this.hasLivePlayer(url.searchParams) ? 204 : 404 });
    }
    if (url.pathname === "/publish" && request.method === "POST") {
      const publication = await request.json() as CatanLobbyPublication;
      return this.serial(async () => {
        if (!Number.isSafeInteger(publication.revision) || publication.revision < 1 || !/^[A-Z0-9]{6}$/.test(publication.lobbyId) ||
          (publication.lobby && (publication.lobby.id !== publication.lobbyId || publication.lobby.revision !== publication.revision)) ||
          (this.lobbyId && this.lobbyId !== publication.lobbyId)) return new Response("Invalid publication", { status: 400 });
        this.lobbyId = publication.lobbyId;
        if (publication.revision <= this.revision) return new Response(null, { status: 204 });
        await this.watchRound(publication.lobby);
        this.latest = publication.lobby; this.revision = publication.revision;
        this.broadcast(publication.lobby);
        return new Response(null, { status: 204 });
      });
    }
    if (url.pathname !== "/api/catan/live" || request.method !== "GET" || request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Not found", { status: 404 });
    return this.serial(async () => {
      const id = url.searchParams.get("lobby") ?? "";
      if (!/^[A-Z0-9]{6}$/.test(id) || (this.lobbyId && this.lobbyId !== id)) return new Response("Invalid lobby", { status: 400 });
      if (this.ctx.getWebSockets().length >= 32) return new Response("Too many connections", { status: 429 });
      this.lobbyId = id;
      const { WebSocketPair } = globalThis as unknown as { WebSocketPair: new () => { 0: LiveSocket; 1: LiveSocket } };
      const pair = new WebSocketPair();
      const deadline = Date.now() + AUTH_TIMEOUT_MS;
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({ lobbyId: id, deadline, revision: 0 } satisfies Attachment);
      await this.scheduleAlarm(deadline);
      return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit & { webSocket: WebSocket });
    });
  }

  async webSocketMessage(socket: LiveSocket, message: string | ArrayBuffer) {
    return this.serial(async () => {
      if (typeof message !== "string" || message.length > 512) { this.revoke(socket, 401); return; }
      let parsed: { type?: unknown; token?: unknown; gameId?: unknown; reaction?: unknown; mapId?: unknown; x?: unknown; y?: unknown };
      try { parsed = JSON.parse(message); if (!parsed || typeof parsed !== "object") throw new Error("Invalid message"); }
      catch { this.revoke(socket, 401); return; }
      const attachment = socket.deserializeAttachment();
      if (!attachment) { this.revoke(socket, 401); return; }
      if (attachment.memberId) {
        if (parsed.type === "ping") this.send(socket, { type: "pong" });
        else if (parsed.type === "reaction") {
          if (typeof parsed.gameId === "string" && isCatanReaction(parsed.reaction)) {
            await this.relayReaction(socket, attachment, { type: "reaction", gameId: parsed.gameId, reaction: parsed.reaction });
          }
        } else if (parsed.type === "map_ping") {
          const { gameId, mapId, x, y } = parsed;
          if (typeof gameId === "string" && (mapId === undefined || typeof mapId === "string") && isMapPingCoordinate(x) && isMapPingCoordinate(y)) {
            await this.relayReaction(socket, attachment, { type: "map_ping", gameId, mapId, x, y });
          }
        } else { try { socket.close(1008, "Ungültige Live-Nachricht"); } catch { /* Already closed. */ } }
        return;
      }
      if (Date.now() >= attachment.deadline || parsed.type !== "authenticate" || typeof parsed.token !== "string") { this.revoke(socket, 401); return; }
      const current = await readActiveCatanLobby(attachment.lobbyId, this.env.DB, undefined, parsed.token);
      if (!current) { this.revoke(socket, 404); return; }
      // A publication may already be newer than a read initiated elsewhere.
      const lobby = this.latest && this.latest.revision > current.revision ? this.latest : current;
      await this.watchRound(lobby);
      if (lobby.revision > this.revision) { this.revision = lobby.revision; this.latest = lobby; this.broadcast(lobby); }
      else this.latest ??= lobby;
      const member = await authenticateCatanToken(parsed.token, lobby);
      if (!member) { this.revoke(socket, 401); return; }
      const authenticated = { ...attachment, memberId: member.id, tokenHash: member.tokenHash, revision: lobby.revision, authenticatedAt: Date.now() };
      socket.serializeAttachment(authenticated);
      this.send(socket, { type: "hello", state: catanLobbyView(lobby, member) });
    });
  }

  async alarm() {
    return this.serial(async () => {
      let next: number | null = null;
      for (const socket of this.ctx.getWebSockets()) {
        const attachment = socket.deserializeAttachment();
        if (!attachment || attachment.memberId) continue;
        if (attachment.deadline <= Date.now()) this.revoke(socket, 401);
        else next = Math.min(next ?? attachment.deadline, attachment.deadline);
      }
      const id = await this.ctx.storage.get<string>(SCHEDULED_LOBBY);
      if (id) {
        const lobby = await readActiveCatanLobby(id, this.env.DB);
        if (lobby && lobby.revision > this.revision) {
          this.revision = lobby.revision; this.latest = lobby; this.broadcast(lobby);
        }
        const game = lobby && catanLobbyGame(lobby);
        const wake = lobby && game && catanWakeAt(lobby, game);
        if (wake !== null) next = Math.min(next ?? wake, wake);
        else await this.ctx.storage.delete(SCHEDULED_LOBBY);
      }
      if (next !== null) await this.ctx.storage.setAlarm(next);
    });
  }

  webSocketClose(socket: LiveSocket, code: number, reason: string) {
    try { socket.close(code === 1005 || code === 1006 ? 1000 : code, reason); } catch { /* Already closed. */ }
  }
  webSocketError(socket: LiveSocket) { try { socket.close(1011, "Live-Verbindung unterbrochen"); } catch { /* Already closed. */ } }
}
