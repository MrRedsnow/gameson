import {
  BAINTPALL_ARENA, BAINTPALL_DEFAULT_TARGET, BAINTPALL_EYE_HEIGHT,
  BAINTPALL_MAX_NAME_LENGTH, BAINTPALL_MAX_PITCH, BAINTPALL_MAX_TARGET,
  BAINTPALL_MIN_TARGET, BAINTPALL_MOVE_SPEED, BAINTPALL_PLAYER_HEIGHT,
  BAINTPALL_PLAYER_RADIUS,
  type BaintpallAim, type BaintpallInput, type BaintpallLobbySummary, type BaintpallPlayer,
  type BaintpallServerMessage, type BaintpallSession, type BaintpallShot,
  type BaintpallState,
} from "../lib/baintpall";

export type BaintpallRoomNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
};

type RoomStorage = {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  setAlarm(at: number): Promise<void>;
  sql: { exec<T>(query: string, ...bindings: (string | number)[]): { toArray(): T[] } };
};
type RoomSocket = WebSocket & { accept(): void };
type Connection = { playerId: string | null; authTimer: ReturnType<typeof setTimeout> };
type Seat = {
  player: BaintpallPlayer;
  token: string;
  reservedUntil: number;
  input: BaintpallInput;
  inputAt: number;
  fireAt: number;
};
type Room = Omit<BaintpallState, "players"> & { seats: Seat[]; discoverable?: boolean };
type LobbyPublication = { code: string; lobby: BaintpallLobbySummary | null };
type Point = BaintpallShot["from"];
type Box = { min: Point; max: Point };

const ROOM_PATH = "/api/baintpall/rooms";
const DIRECTORY_PATH = "/baintpall-lobby-directory";
const DIRECTORY_ID = "baintpall-lobby-directory";
const PUBLIC_ROOM_PATH = /^\/api\/baintpall\/rooms\/([A-Z0-9]{6})\/(join|live)$/;
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_LIFETIME_MS = 2 * 60 * 60 * 1000;
const LISTING_REFRESH_MS = 20_000;
const LISTING_LIFETIME_MS = 60_000;
const SEAT_RESERVATION_MS = 20_000;
const AUTH_TIMEOUT_MS = 10_000;
const INPUT_TIMEOUT_MS = 350;
const TICK_MS = 50;
const FIRE_COOLDOWN_MS = 650;
const RESPAWN_MS = 2000;
const HALF_WIDTH = BAINTPALL_ARENA.width / 2;
const HALF_DEPTH = BAINTPALL_ARENA.depth / 2;
const ARENA_BOX: Box = {
  min: { x: -HALF_WIDTH, y: 0, z: -HALF_DEPTH },
  max: { x: HALF_WIDTH, y: BAINTPALL_ARENA.wallHeight, z: HALF_DEPTH },
};
const COVER_BOXES: Box[] = BAINTPALL_ARENA.cover.map(({ x, z, width, depth, height }) => ({
  min: { x: x - width / 2, y: 0, z: z - depth / 2 },
  max: { x: x + width / 2, y: height, z: z + depth / 2 },
}));

const failure = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const clearMovement = (seat: Seat) => { seat.input = { forward: 0, strafe: 0, yaw: seat.player.yaw, pitch: seat.player.pitch }; seat.inputAt = 0; };

export async function routeBaintpallRoom(request: Request, binding?: BaintpallRoomNamespace): Promise<Response> {
  const url = new URL(request.url);
  const match = PUBLIC_ROOM_PATH.exec(url.pathname);
  const rooms = url.pathname === ROOM_PATH;
  if (!rooms && !match) return failure("Diese Adresse gibt es nicht.", 404);
  const live = match?.[2] === "live";
  const listing = rooms && request.method === "GET";
  if (request.method !== (live || listing ? "GET" : "POST")) return failure("Diese Methode ist hier nicht erlaubt.", 405);
  if (live && request.headers.get("upgrade")?.toLowerCase() !== "websocket") return failure("Eine WebSocket-Verbindung ist erforderlich.", 426);

  // The Gameson reverse proxy terminates HTTPS ahead of workerd.
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  if (forwarded === "https" || forwarded === "http") url.protocol = `${forwarded}:`;
  const origin = request.headers.get("origin");
  if ((live || origin) && origin !== url.origin) return failure("Diese Verbindung ist nicht erlaubt.", 403);
  if (live && url.search) return failure("Zugangsdaten gehören nicht in die Adresse.", 400);
  if (!binding) return failure("Baintpall ist momentan nicht erreichbar.", 503);
  if (listing) return directoryRequest(binding);
  if (match) return binding.get(binding.idFromName(match[1])).fetch(request);

  const body = await request.text();
  if (body.length > 1024) return failure("Die Anfrage ist zu groß.", 413);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), byte => ROOM_ALPHABET[byte % ROOM_ALPHABET.length]).join("");
    const create = new Request(new URL(`${ROOM_PATH}/${code}/create`, request.url), { method: "POST", body });
    const result = await binding.get(binding.idFromName(code)).fetch(create);
    if (result.status !== 409) return result;
  }
  return failure("Der Raum konnte nicht erstellt werden. Versuch es gleich noch einmal.", 503);
}

function directoryRequest(binding: BaintpallRoomNamespace, publication?: LobbyPublication) {
  return binding.get(binding.idFromName(DIRECTORY_ID)).fetch(new Request(`https://baintpall.internal${DIRECTORY_PATH}`, publication ? {
    method: "PUT", body: JSON.stringify(publication),
  } : undefined));
}

function resetSpawn(seat: Seat, index: number) {
  Object.assign(seat.player, BAINTPALL_ARENA.spawns[index], { pitch: 0, alive: true, respawnAt: null });
  seat.fireAt = 0;
  clearMovement(seat);
}

function makeSeat(name: string, index: number): Seat {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const spawn = BAINTPALL_ARENA.spawns[index];
  return {
    player: { id: crypto.randomUUID(), name, ...spawn, pitch: 0, score: 0, alive: true, connected: false, respawnAt: null },
    token,
    reservedUntil: Date.now() + SEAT_RESERVATION_MS,
    input: { ...spawn, pitch: 0, forward: 0, strafe: 0 },
    inputAt: 0,
    fireAt: 0,
  };
}

function clearPath(x: number, z: number): boolean {
  return COVER_BOXES.every(({ min, max }) => {
    const nearestX = clamp(x, min.x, max.x);
    const nearestZ = clamp(z, min.z, max.z);
    return (x - nearestX) ** 2 + (z - nearestZ) ** 2 >= BAINTPALL_PLAYER_RADIUS ** 2;
  });
}

function advancePlayer(seat: Seat, delta: number) {
  const { forward, strafe, yaw } = seat.input;
  const distance = BAINTPALL_MOVE_SPEED * delta / Math.max(1, Math.hypot(forward, strafe));
  const player = seat.player;
  const x = clamp(player.x + (strafe * Math.cos(yaw) - forward * Math.sin(yaw)) * distance,
    -HALF_WIDTH + BAINTPALL_PLAYER_RADIUS, HALF_WIDTH - BAINTPALL_PLAYER_RADIUS);
  if (clearPath(x, player.z)) player.x = x;
  const z = clamp(player.z - (forward * Math.cos(yaw) + strafe * Math.sin(yaw)) * distance,
    -HALF_DEPTH + BAINTPALL_PLAYER_RADIUS, HALF_DEPTH - BAINTPALL_PLAYER_RADIUS);
  if (clearPath(player.x, z)) player.z = z;
}

function boxDistance(origin: Point, ray: Point, box: Box): number {
  let near = -Infinity;
  let far = Infinity;
  for (const axis of ["x", "y", "z"] as const) {
    if (Math.abs(ray[axis]) < 1e-8) {
      if (origin[axis] < box.min[axis] || origin[axis] > box.max[axis]) return Infinity;
      continue;
    }
    const low = (box.min[axis] - origin[axis]) / ray[axis];
    const high = (box.max[axis] - origin[axis]) / ray[axis];
    near = Math.max(near, Math.min(low, high));
    far = Math.min(far, Math.max(low, high));
    if (near > far || far < 0) return Infinity;
  }
  return near >= 0 ? near : far;
}

function traceShot(room: Room, seat: Seat): BaintpallShot {
  const { x, z, yaw, pitch } = seat.player;
  const from = { x, y: BAINTPALL_EYE_HEIGHT, z };
  const ray = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
  let distance = Math.min(40, boxDistance(from, ray, ARENA_BOX));
  for (const box of COVER_BOXES) distance = Math.min(distance, boxDistance(from, ray, box));
  let hit: string | null = null;
  for (const target of room.seats) {
    const other = target.player;
    if (target === seat || !other.connected || !other.alive) continue;
    const radius = BAINTPALL_PLAYER_RADIUS;
    const tagDistance = boxDistance(from, ray, {
      min: { x: other.x - radius, y: 0, z: other.z - radius },
      max: { x: other.x + radius, y: BAINTPALL_PLAYER_HEIGHT, z: other.z + radius },
    });
    if (tagDistance < distance) { distance = tagDistance; hit = other.id; }
  }
  return { from, to: { x: from.x + ray.x * distance, y: from.y + ray.y * distance, z: from.z + ray.z * distance }, hit };
}

export class BaintpallRoom {
  private room: Room | null = null;
  private readonly ready: Promise<void>;
  private readonly connections = new Map<RoomSocket, Connection>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private previousTick = 0;
  private directoryReady = false;
  private listingCode: string | null = null;
  private listingRefreshAt = Infinity;
  private listingQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly ctx: { storage: RoomStorage },
    private readonly env: { BAINTPALL_ROOM?: BaintpallRoomNamespace } = {},
  ) {
    this.ready = ctx.storage.get<Room>("room").then(saved => {
      this.room = saved ?? null;
      for (const seat of this.room?.seats ?? []) {
        if (seat.player.connected) seat.reservedUntil = Date.now() + SEAT_RESERVATION_MS;
        seat.player.connected = false;
        clearMovement(seat);
      }
      if (saved?.discoverable) this.publishListing({ code: saved.code, lobby: null });
    });
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    const pathname = new URL(request.url).pathname;
    if (pathname === DIRECTORY_PATH) return this.directory(request);
    const [, code, action] = /^\/api\/baintpall\/rooms\/([A-Z0-9]{6})\/(create|join|live)$/.exec(pathname) ?? [];
    if (!code) return failure("Dieser Raum ist unbekannt.", 404);
    this.pruneSeats(Date.now());
    if (action === "live") {
      if (!this.room || this.room.code !== code) return failure("Dieser Raum ist abgelaufen.", 404);
      return this.upgrade();
    }

    let data: { name?: unknown; target?: unknown; discoverable?: unknown } | null;
    try {
      const body = await request.text();
      if (body.length > 1024) return failure("Die Anfrage ist zu groß.", 413);
      data = JSON.parse(body);
    } catch { return failure("Die Anfrage ist ungültig.", 400); }
    const name = typeof data?.name === "string" ? data.name.trim() : "";
    if (!name || name.length > BAINTPALL_MAX_NAME_LENGTH) return failure("Gib einen gültigen Spielernamen ein.", 400);
    this.pruneSeats(Date.now());
    if (action === "create") {
      if (this.room) return failure("Dieser Raumcode ist bereits belegt.", 409);
      if (data?.discoverable !== undefined && typeof data.discoverable !== "boolean") {
        return failure("Wähle, ob dein Raum in der Lobby-Liste angezeigt werden soll.", 400);
      }
      const target = data?.target ?? BAINTPALL_DEFAULT_TARGET;
      if (!isNumber(target) || !Number.isInteger(target) || target < BAINTPALL_MIN_TARGET || target > BAINTPALL_MAX_TARGET) {
        return failure(`Wähle ein Punkteziel von ${BAINTPALL_MIN_TARGET} bis ${BAINTPALL_MAX_TARGET}.`, 400);
      }
      const seat = makeSeat(name, 0);
      this.room = { code, hostId: seat.player.id, phase: "lobby", target, winnerId: null, seats: [seat], discoverable: data?.discoverable === true };
      await this.save();
      await this.ctx.storage.setAlarm(Date.now() + ROOM_LIFETIME_MS);
      return this.session(code, seat);
    }

    const room = this.room;
    if (!room || room.code !== code) return failure("Dieser Raum ist abgelaufen oder unbekannt.", 404);
    if (room.seats.length >= 2) return failure("Dieser Raum ist voll.", 409);
    if (room.phase !== "lobby") return failure("In diesem Raum läuft bereits ein Duell.", 409);
    const seat = makeSeat(name, room.seats.length);
    room.seats.push(seat);
    await this.save();
    this.snapshot();
    this.schedule();
    return this.session(code, seat);
  }

  async alarm() {
    await this.ready;
    if ([...this.connections.values()].some(connection => connection.playerId)) {
      await this.ctx.storage.setAlarm(Date.now() + ROOM_LIFETIME_MS);
      return;
    }
    this.room = null;
    this.refreshListing(Date.now());
    await this.ctx.storage.delete("room");
  }

  private async directory(request: Request): Promise<Response> {
    const sql = this.ctx.storage.sql;
    if (!this.directoryReady) {
      sql.exec(`CREATE TABLE IF NOT EXISTS lobby_directory (
        code TEXT PRIMARY KEY, host_name TEXT NOT NULL, target INTEGER NOT NULL,
        player_count INTEGER NOT NULL, expires_at INTEGER NOT NULL
      )`);
      this.directoryReady = true;
    }
    if (request.method === "GET") {
      const lobbies = sql.exec<BaintpallLobbySummary>(`SELECT code, host_name AS hostName, target, player_count AS playerCount
        FROM lobby_directory WHERE expires_at > ? ORDER BY code`, Date.now()).toArray();
      return Response.json({ lobbies }, { headers: { "Cache-Control": "no-store" } });
    }
    if (request.method !== "PUT") return failure("Diese Methode ist hier nicht erlaubt.", 405);
    const { code, lobby } = await request.json() as LobbyPublication;
    const now = Date.now();
    sql.exec("DELETE FROM lobby_directory WHERE expires_at <= ?", now);
    if (lobby) {
      sql.exec(`INSERT INTO lobby_directory (code, host_name, target, player_count, expires_at)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET host_name = excluded.host_name,
        target = excluded.target, player_count = excluded.player_count, expires_at = excluded.expires_at`,
      code, lobby.hostName, lobby.target, lobby.playerCount, now + LISTING_LIFETIME_MS);
    } else sql.exec("DELETE FROM lobby_directory WHERE code = ?", code);
    return new Response(null, { status: 204 });
  }

  private publishListing(publication: LobbyPublication) {
    const binding = this.env.BAINTPALL_ROOM;
    if (!binding) return;
    // Keep a late renewal from overwriting the removal when the last spot fills.
    this.listingQueue = this.listingQueue.then(async () => {
      const response = await directoryRequest(binding, publication);
      if (!response.ok) throw new Error(`Directory responded with ${response.status}`);
    }).catch(error => console.error("Baintpall lobby directory could not be updated", error));
  }

  private refreshListing(now: number) {
    const room = this.room;
    const host = room?.seats[0]?.player;
    if (room?.discoverable && room.phase === "lobby" && room.seats.length === 1 && host?.connected && host.id === room.hostId) {
      if (this.listingCode === room.code && now < this.listingRefreshAt) return;
      this.listingCode = room.code;
      this.listingRefreshAt = now + LISTING_REFRESH_MS;
      this.publishListing({ code: room.code, lobby: { code: room.code, hostName: host.name, target: room.target, playerCount: 1 } });
    } else if (this.listingCode) {
      this.publishListing({ code: this.listingCode, lobby: null });
      this.listingCode = null;
      this.listingRefreshAt = Infinity;
    }
  }

  private session(code: string, seat: Seat) {
    return Response.json({ code, playerId: seat.player.id, token: seat.token } satisfies BaintpallSession,
      { headers: { "Cache-Control": "no-store" } });
  }

  private async save() {
    if (this.room) await this.ctx.storage.put("room", this.room);
    else await this.ctx.storage.delete("room");
  }

  private checkpoint() {
    void this.save().catch(error => console.error("Baintpall state could not be saved", error));
  }

  private upgrade(): Response {
    if (this.connections.size >= 8) return failure("Dieser Raum hat zu viele Verbindungen.", 429);
    const { WebSocketPair } = globalThis as unknown as { WebSocketPair: new () => { 0: WebSocket; 1: RoomSocket } };
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    const authTimer = setTimeout(() => this.close(server, 4001, "Zugang nicht bestätigt"), AUTH_TIMEOUT_MS);
    this.connections.set(server, { playerId: null, authTimer });
    server.addEventListener("message", event => this.receive(server, event.data));
    server.addEventListener("close", () => this.close(server));
    server.addEventListener("error", () => this.close(server, 1011, "Verbindung unterbrochen"));
    return new Response(null, { status: 101, webSocket: client } as ResponseInit & { webSocket: WebSocket });
  }

  private close(socket: RoomSocket, code?: number, reason?: string) {
    const connection = this.connections.get(socket);
    if (!connection) return;
    this.connections.delete(socket);
    clearTimeout(connection.authTimer);
    try { socket.close(code ?? 1000, reason); } catch { /* Already closed. */ }
    const seat = this.room?.seats.find(entry => entry.player.id === connection.playerId);
    if (!seat || [...this.connections.values()].some(other => other.playerId === connection.playerId)) return;
    seat.player.connected = false;
    seat.reservedUntil = Date.now() + SEAT_RESERVATION_MS;
    clearMovement(seat);
    this.checkpoint();
    this.snapshot();
    this.schedule();
  }

  private send(socket: RoomSocket, value: BaintpallServerMessage) {
    try { socket.send(JSON.stringify(value)); }
    catch { this.close(socket, 1011, "Verbindung unterbrochen"); }
  }

  private broadcast(value: BaintpallServerMessage) {
    for (const [socket, connection] of this.connections) if (connection.playerId) this.send(socket, value);
  }

  private snapshot() {
    const room = this.room;
    if (!room) return;
    this.broadcast({ type: "snapshot", state: {
      code: room.code, hostId: room.hostId, phase: room.phase, target: room.target,
      winnerId: room.winnerId, players: room.seats.map(({ player }) => player),
    } });
  }

  private receive(socket: RoomSocket, data: unknown) {
    const connection = this.connections.get(socket);
    if (!connection) return;
    let message: Record<string, unknown>;
    try {
      if (typeof data !== "string" || data.length > 512) throw new Error("Invalid message");
      message = JSON.parse(data);
      if (!message || typeof message !== "object") throw new Error("Invalid message");
    } catch { this.close(socket, 1008, "Ungültige Spielnachricht"); return; }

    if (!connection.playerId) {
      this.authenticate(socket, connection, message);
      return;
    }
    const room = this.room;
    const seat = room?.seats.find(entry => entry.player.id === connection.playerId);
    if (!room || !seat) { this.close(socket, 4001, "Zugang nicht mehr gültig"); return; }

    if (message.type === "leave") {
      connection.playerId = null;
      this.close(socket);
      seat.player.connected = false;
      seat.reservedUntil = 0;
      this.pruneSeats(Date.now());
      this.schedule();
      return;
    }
    if (message.type === "start") {
      this.start(socket, room, seat);
      return;
    }
    if (room.phase !== "playing" || !seat.player.alive) return;
    const aim = this.aim(message);
    if (!aim) return;
    if (message.type === "input" && isNumber(message.forward) && isNumber(message.strafe)) {
      seat.input = { ...aim, forward: clamp(message.forward, -1, 1), strafe: clamp(message.strafe, -1, 1) };
      seat.inputAt = Date.now();
      Object.assign(seat.player, aim);
    } else if (message.type === "fire") this.fire(room, seat, aim);
  }

  private aim(message: Record<string, unknown>): BaintpallAim | null {
    if (!isNumber(message.yaw) || !isNumber(message.pitch)) return null;
    return { yaw: message.yaw % (2 * Math.PI), pitch: clamp(message.pitch, -BAINTPALL_MAX_PITCH, BAINTPALL_MAX_PITCH) };
  }

  private authenticate(socket: RoomSocket, connection: Connection, message: Record<string, unknown>) {
    this.pruneSeats(Date.now());
    const seat = message.type === "authenticate" && typeof message.token === "string"
      ? this.room?.seats.find(entry => entry.token === message.token) : undefined;
    if (!seat) {
      this.send(socket, { type: "error", message: "Dein Platz in diesem Raum ist nicht mehr verfügbar." });
      this.close(socket, 4001, "Zugang nicht mehr gültig");
      return;
    }
    clearTimeout(connection.authTimer);
    connection.playerId = seat.player.id;
    for (const [otherSocket, other] of this.connections) {
      if (otherSocket !== socket && other.playerId === connection.playerId) this.close(otherSocket, 4002, "Platz ist bereits verbunden");
    }
    seat.player.connected = true;
    seat.reservedUntil = 0;
    clearMovement(seat);
    this.checkpoint();
    this.snapshot();
    this.schedule();
  }

  private start(socket: RoomSocket, room: Room, seat: Seat) {
    if (room.phase === "playing" || room.hostId !== seat.player.id) return;
    if (room.seats.length !== 2 || room.seats.some(entry => !entry.player.connected)) {
      this.send(socket, { type: "error", message: "Zum Start müssen beide Spieler verbunden sein." });
      return;
    }
    room.seats.forEach((entry, index) => { resetSpawn(entry, index); entry.player.score = 0; });
    room.phase = "playing";
    room.winnerId = null;
    this.previousTick = Date.now();
    this.checkpoint();
    this.snapshot();
    this.schedule();
  }

  private fire(room: Room, seat: Seat, aim: BaintpallAim) {
    const now = Date.now();
    if (now < seat.fireAt) return;
    seat.fireAt = now + FIRE_COOLDOWN_MS;
    Object.assign(seat.player, aim);
    const shot = traceShot(room, seat);
    this.broadcast({ type: "shot", ...shot });
    const target = room.seats.find(entry => entry.player.id === shot.hit);
    if (!target) return;

    target.player.alive = false;
    target.player.respawnAt = now + RESPAWN_MS;
    clearMovement(target);
    seat.player.score++;
    if (seat.player.score >= room.target) {
      room.winnerId = seat.player.id;
      room.phase = "finished";
      target.player.respawnAt = null;
      this.schedule();
    }
    this.checkpoint();
    this.snapshot();
  }

  private pruneSeats(now: number) {
    const room = this.room;
    if (!room) return;
    const active = room.seats.filter(seat => seat.player.connected || seat.reservedUntil > now);
    if (active.length === room.seats.length) return;
    if (active.length === 0) this.room = null;
    else {
      room.seats = active;
      if (!active.some(seat => seat.player.id === room.hostId)) room.hostId = active[0].player.id;
      room.phase = "lobby";
      room.winnerId = null;
      active.forEach((seat, index) => { resetSpawn(seat, index); seat.player.score = 0; });
    }
    this.checkpoint();
    this.snapshot();
  }

  private schedule() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const now = Date.now();
    this.refreshListing(now);
    const room = this.room;
    if (!room || !room.seats.some(seat => seat.player.connected)) return;
    const deadline = Math.min(...room.seats.filter(seat => !seat.player.connected).map(seat => seat.reservedUntil));
    const delay = room.phase === "playing" ? TICK_MS : Math.min(deadline, this.listingRefreshAt) - now;
    if (Number.isFinite(delay)) this.timer = setTimeout(() => this.tick(), Math.max(0, delay));
  }

  private tick() {
    const now = Date.now();
    this.pruneSeats(now);
    const room = this.room;
    if (room?.phase === "playing") {
      const delta = clamp((now - this.previousTick) / 1000, 0, 0.08);
      this.previousTick = now;
      room.seats.forEach((seat, index) => {
        const player = seat.player;
        if (!player.connected) return;
        if (player.respawnAt !== null && now >= player.respawnAt) resetSpawn(seat, index);
        if (player.alive && now - seat.inputAt < INPUT_TIMEOUT_MS) advancePlayer(seat, delta);
      });
      this.snapshot();
    }
    this.schedule();
  }
}
