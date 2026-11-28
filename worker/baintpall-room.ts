import {
  BAINTPALL_DEFAULT_MAP_ID, BAINTPALL_DEFAULT_MARKER_ID, BAINTPALL_EYE_HEIGHT, BAINTPALL_MAPS, BAINTPALL_MARKERS,
  BAINTPALL_MAX_NAME_LENGTH, BAINTPALL_MAX_PITCH, BAINTPALL_MAX_PLAYERS, BAINTPALL_MAX_TARGET,
  BAINTPALL_MIN_TARGET, BAINTPALL_MOVE_SPEED, BAINTPALL_PLAYER_HEIGHT,
  BAINTPALL_PLAYER_RADIUS, BAINTPALL_WALL_PAINT_LIMIT, automaticBaintpallTarget, getBaintpallPlayerColor,
  type BaintpallAim, type BaintpallInput, type BaintpallLobbySummary, type BaintpallMapId, type BaintpallMarkerId,
  type BaintpallMode, type BaintpallPlayer, type BaintpallSpawn,
  type BaintpallServerMessage, type BaintpallSession, type BaintpallShot,
  type BaintpallState, type BaintpallTeam, type BaintpallWallNormal, type BaintpallWallSplash,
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
type Room = Omit<BaintpallState, "players"> & { seats: Seat[]; discoverable?: boolean; wallPaint: BaintpallWallSplash[] };
type LobbyPublication = { code: string; lobby: BaintpallLobbySummary | null };
type Point = BaintpallShot["from"];
type Box = { min: Point; max: Point };
type ArenaCollision = { boundary: Box; cover: Box[] };
type WallSurface = { box: Box; coverIndex: number | null };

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
const RESPAWN_MS = 2000;
const RESPAWN_NEARBY_RADIUS = 8;

const ARENA_COLLISION = Object.fromEntries(Object.entries(BAINTPALL_MAPS).map(([id, map]) => {
  const halfWidth = map.width / 2;
  const halfDepth = map.depth / 2;
  const geometry: ArenaCollision = {
    boundary: {
      min: { x: -halfWidth, y: 0, z: -halfDepth },
      max: { x: halfWidth, y: map.wallHeight, z: halfDepth },
    },
    cover: map.cover.map(({ x, z, width, depth, height }) => ({
      min: { x: x - width / 2, y: 0, z: z - depth / 2 },
      max: { x: x + width / 2, y: height, z: z + depth / 2 },
    })),
  };
  return [id, geometry];
})) as Record<BaintpallMapId, ArenaCollision>;

const failure = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isMode = (value: unknown): value is BaintpallMode => value === "ffa" || value === "teams";
const isTeam = (value: unknown): value is BaintpallTeam => value === "orange" || value === "blue";
const isMapId = (value: unknown): value is BaintpallMapId => typeof value === "string" && Object.hasOwn(BAINTPALL_MAPS, value);
const isMarkerId = (value: unknown): value is BaintpallMarkerId => typeof value === "string" && Object.hasOwn(BAINTPALL_MARKERS, value);
const isTarget = (value: unknown): value is number => isNumber(value) && Number.isInteger(value) &&
  value >= BAINTPALL_MIN_TARGET && value <= BAINTPALL_MAX_TARGET;
const emptyTeamScores = () => ({ orange: 0, blue: 0 });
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

function placePlayerAtSpawn(seat: Seat, spawn: BaintpallSpawn) {
  Object.assign(seat.player, spawn, { pitch: 0, alive: true, respawnAt: null });
  seat.fireAt = 0;
  clearMovement(seat);
}

function makeSeat(name: string, mapId: BaintpallMapId, waiting = false): Seat {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const spawn = BAINTPALL_MAPS[mapId].spawns[0];
  return {
    player: {
      id: crypto.randomUUID(), name, ...spawn, pitch: 0, score: 0, alive: !waiting, connected: false,
      respawnAt: null, team: null, waiting, markerId: BAINTPALL_DEFAULT_MARKER_ID,
    },
    token,
    reservedUntil: Date.now() + SEAT_RESERVATION_MS,
    input: { yaw: spawn.yaw, pitch: 0, forward: 0, strafe: 0 },
    inputAt: 0,
    fireAt: 0,
  };
}

function assignMissingTeams(room: Room) {
  if (room.mode !== "teams") return;
  const counts = emptyTeamScores();
  for (const { player } of room.seats) if (player.team) counts[player.team]++;
  for (const { player } of room.seats) {
    if (player.team) continue;
    const team = counts.orange <= counts.blue ? "orange" : "blue";
    player.team = team;
    counts[team]++;
  }
}

function updateTarget(room: Room, playerCount = room.seats.length) {
  room.target = room.manualTarget ?? automaticBaintpallTarget(room.mode, playerCount);
}

function canPlayRound(mode: BaintpallMode, players: Seat[]) {
  if (mode === "ffa") return players.length >= 2;
  return players.some(({ player }) => player.team === "orange") && players.some(({ player }) => player.team === "blue");
}

function hasConnectedOpponents(room: Room) {
  return canPlayRound(room.mode, room.seats.filter(({ player }) => player.connected && !player.waiting));
}

function clearPath(cover: Box[], x: number, z: number): boolean {
  return cover.every(({ min, max }) => {
    const nearestX = clamp(x, min.x, max.x);
    const nearestZ = clamp(z, min.z, max.z);
    return (x - nearestX) ** 2 + (z - nearestZ) ** 2 >= BAINTPALL_PLAYER_RADIUS ** 2;
  });
}

function advancePlayer(seat: Seat, delta: number, geometry: ArenaCollision) {
  const { forward, strafe, yaw } = seat.input;
  const distance = BAINTPALL_MOVE_SPEED * delta / Math.max(1, Math.hypot(forward, strafe));
  const player = seat.player;
  const { min, max } = geometry.boundary;
  const x = clamp(player.x + (strafe * Math.cos(yaw) - forward * Math.sin(yaw)) * distance,
    min.x + BAINTPALL_PLAYER_RADIUS, max.x - BAINTPALL_PLAYER_RADIUS);
  if (clearPath(geometry.cover, x, player.z)) player.x = x;
  const z = clamp(player.z - (forward * Math.cos(yaw) + strafe * Math.sin(yaw)) * distance,
    min.z + BAINTPALL_PLAYER_RADIUS, max.z - BAINTPALL_PLAYER_RADIUS);
  if (clearPath(geometry.cover, player.x, z)) player.z = z;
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

function chooseRespawn(room: Room, seat: Seat): BaintpallSpawn | undefined {
  const active = room.seats.map(({ player }) => player).filter(player => player.connected && player.alive && !player.waiting);
  const opponents = active.filter(player => room.mode === "ffa" || player.team !== seat.player.team);
  const { cover } = ARENA_COLLISION[room.mapId];
  let bestSpawn: BaintpallSpawn | undefined;
  let fewestNearbyOpponents = Infinity;
  let bestNearestDistance = -Infinity;

  for (const spawn of BAINTPALL_MAPS[room.mapId].respawnSpawns) {
    const { x, z } = spawn;
    if (active.some(player => Math.hypot(player.x - x, player.z - z) < 2 * BAINTPALL_PLAYER_RADIUS)) continue;

    const origin = { x, y: BAINTPALL_EYE_HEIGHT, z };
    let nearbyOpponents = 0;
    let nearestDistance = Infinity;
    let visible = false;
    for (const opponent of opponents) {
      const ray = { x: opponent.x - x, y: 0, z: opponent.z - z };
      // The ray reaches the opponent at 1, so cover farther away cannot hide the spawn.
      if (cover.every(box => boxDistance(origin, ray, box) >= 1)) {
        visible = true;
        break;
      }
      const distance = Math.hypot(ray.x, ray.z);
      if (distance < RESPAWN_NEARBY_RADIUS) nearbyOpponents++;
      nearestDistance = Math.min(nearestDistance, distance);
    }
    if (visible) continue;

    if (nearbyOpponents < fewestNearbyOpponents ||
      (nearbyOpponents === fewestNearbyOpponents && nearestDistance > bestNearestDistance)) {
      bestSpawn = spawn;
      fewestNearbyOpponents = nearbyOpponents;
      bestNearestDistance = nearestDistance;
    }
  }
  return bestSpawn;
}

function traceShot(room: Room, seat: Seat): BaintpallShot {
  const { x, z, yaw, pitch, markerId, team } = seat.player;
  const from = { x, y: BAINTPALL_EYE_HEIGHT, z };
  const marker = BAINTPALL_MARKERS[markerId];
  const color = getBaintpallPlayerColor(room.mode, team, room.seats.indexOf(seat));
  const [center, ...trails] = marker.rays.map(({ yawOffset, pitchOffset }) => traceRay(
    room, seat, from, yaw + yawOffset, clamp(pitch + pitchOffset, -BAINTPALL_MAX_PITCH, BAINTPALL_MAX_PITCH), marker.range, color,
  ));
  return { from, ...center, color, markerId, ...(trails.length > 0 ? { trails } : {}) };
}

function visibleWallNormal(point: Point, ray: Point, { box, coverIndex }: WallSurface): BaintpallWallNormal | undefined {
  // The arena boundary is hit from inside its box and cover is hit from outside.
  // A corner may touch both vertical planes. Choose X first to keep that tie stable.
  const perimeter = coverIndex === null;
  const faceX = (ray.x > 0) === perimeter ? box.max.x : box.min.x;
  if (Math.abs(ray.x) >= 1e-8 && Math.abs(point.x - faceX) < 1e-7) return ray.x > 0 ? "-x" : "+x";
  const faceZ = (ray.z > 0) === perimeter ? box.max.z : box.min.z;
  if (Math.abs(ray.z) >= 1e-8 && Math.abs(point.z - faceZ) < 1e-7) return ray.z > 0 ? "-z" : "+z";
}

function traceRay(room: Room, seat: Seat, from: Point, yaw: number, pitch: number, range: number, color: string) {
  const ray = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
  const geometry = ARENA_COLLISION[room.mapId];
  const boundaryDistance = boxDistance(from, ray, geometry.boundary);
  let distance = Math.min(range, boundaryDistance);
  let surface: WallSurface | null = boundaryDistance <= range ? { box: geometry.boundary, coverIndex: null } : null;
  for (const [coverIndex, box] of geometry.cover.entries()) {
    const coverDistance = boxDistance(from, ray, box);
    if (coverDistance < distance || (coverDistance === distance && surface === null)) {
      distance = coverDistance;
      surface = { box, coverIndex };
    }
  }
  let hit: string | null = null;
  for (const target of room.seats) {
    const other = target.player;
    if (target === seat || !other.connected || !other.alive || other.waiting) continue;
    const radius = BAINTPALL_PLAYER_RADIUS;
    const tagDistance = boxDistance(from, ray, {
      min: { x: other.x - radius, y: 0, z: other.z - radius },
      max: { x: other.x + radius, y: BAINTPALL_PLAYER_HEIGHT, z: other.z + radius },
    });
    if (tagDistance < distance) {
      distance = tagDistance;
      surface = null;
      hit = room.mode === "teams" && other.team === seat.player.team ? null : other.id;
    }
  }
  const to = { x: from.x + ray.x * distance, y: from.y + ray.y * distance, z: from.z + ray.z * distance };
  if (!surface) return { to, hit };
  const normal = visibleWallNormal(to, ray, surface);
  if (!normal) return { to, hit };

  const wallSplash = { id: (room.wallPaint.at(-1)?.id ?? 0) + 1, point: to, normal, coverIndex: surface.coverIndex, color };
  room.wallPaint.push(wallSplash);
  if (room.wallPaint.length > BAINTPALL_WALL_PAINT_LIMIT) room.wallPaint.shift();
  return { to, hit, wallSplash };
}

export class BaintpallRoom {
  private room: Room | null = null;
  private readonly ready: Promise<void>;
  private readonly connections = new Map<RoomSocket, Connection>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private previousTick = 0;
  private directoryReady = false;
  private listedLobby: BaintpallLobbySummary | null = null;
  private listingRefreshAt = Infinity;
  private listingQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly ctx: { storage: RoomStorage },
    private readonly env: { BAINTPALL_ROOM?: BaintpallRoomNamespace } = {},
  ) {
    this.ready = ctx.storage.get<Room>("room").then(saved => {
      this.room = saved ?? null;
      if (!saved) return;
      saved.mode ??= "ffa";
      if (!isMapId(saved.mapId)) saved.mapId = BAINTPALL_DEFAULT_MAP_ID;
      if (saved.manualTarget === undefined) saved.manualTarget = saved.target;
      saved.teamScores ??= emptyTeamScores();
      saved.winnerTeam ??= null;
      saved.winnerName ??= saved.seats.find(({ player }) => player.id === saved.winnerId)?.player.name ?? null;
      saved.wallPaint ??= [];
      for (const seat of saved.seats) {
        seat.player.team ??= null;
        seat.player.waiting ??= false;
        if (!isMarkerId(seat.player.markerId)) seat.player.markerId = BAINTPALL_DEFAULT_MARKER_ID;
        if (seat.player.connected) seat.reservedUntil = Date.now() + SEAT_RESERVATION_MS;
        seat.player.connected = false;
        clearMovement(seat);
      }
      if (saved.discoverable) this.publishListing({ code: saved.code, lobby: null });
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

    let data: { name?: unknown; target?: unknown; mode?: unknown; discoverable?: unknown; mapId?: unknown } | null;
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
      const mode = data?.mode ?? "ffa";
      if (!isMode(mode)) return failure("Wähle einen gültigen Spielmodus.", 400);
      const mapId = data?.mapId === undefined ? BAINTPALL_DEFAULT_MAP_ID : data.mapId;
      if (!isMapId(mapId)) return failure("Wähle eine gültige Karte.", 400);
      const manualTarget = data?.target ?? null;
      if (manualTarget !== null && !isTarget(manualTarget)) {
        return failure(`Wähle ein Punkteziel von ${BAINTPALL_MIN_TARGET} bis ${BAINTPALL_MAX_TARGET}.`, 400);
      }
      const seat = makeSeat(name, mapId);
      this.room = {
        code, hostId: seat.player.id, phase: "lobby", mode, manualTarget, mapId,
        target: manualTarget ?? automaticBaintpallTarget(mode, 1), winnerId: null, winnerName: null, winnerTeam: null,
        teamScores: emptyTeamScores(), seats: [seat], discoverable: data?.discoverable === true, wallPaint: [],
      };
      assignMissingTeams(this.room);
      await this.save();
      await this.ctx.storage.setAlarm(Date.now() + ROOM_LIFETIME_MS);
      return this.session(code, seat);
    }

    const room = this.room;
    if (!room || room.code !== code) return failure("Dieser Raum ist abgelaufen oder unbekannt.", 404);
    if (room.seats.length >= BAINTPALL_MAX_PLAYERS) return failure("Dieser Raum ist voll.", 409);
    const seat = makeSeat(name, room.mapId, room.phase !== "lobby");
    room.seats.push(seat);
    if (room.phase === "lobby") {
      assignMissingTeams(room);
      updateTarget(room);
    }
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
    const host = room?.seats.find(({ player }) => player.id === room.hostId)?.player;
    const previous = this.listedLobby;
    if (room?.discoverable && room.phase === "lobby" && room.seats.length < BAINTPALL_MAX_PLAYERS && host?.connected) {
      const lobby = { code: room.code, hostName: host.name, target: room.target, playerCount: room.seats.length };
      if (previous?.code === lobby.code && previous.hostName === lobby.hostName && previous.target === lobby.target &&
        previous.playerCount === lobby.playerCount && now < this.listingRefreshAt) return;
      this.listedLobby = lobby;
      this.listingRefreshAt = now + LISTING_REFRESH_MS;
      this.publishListing({ code: room.code, lobby });
    } else if (previous) {
      this.publishListing({ code: previous.code, lobby: null });
      this.listedLobby = null;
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
    if (this.connections.size >= BAINTPALL_MAX_PLAYERS * 2) return failure("Dieser Raum hat zu viele Verbindungen.", 429);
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
    if (this.room?.phase === "playing" && !hasConnectedOpponents(this.room)) this.room.seats.forEach(clearMovement);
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
      mode: room.mode, manualTarget: room.manualTarget, mapId: room.mapId, teamScores: room.teamScores,
      winnerId: room.winnerId, winnerName: room.winnerName, winnerTeam: room.winnerTeam, players: room.seats.map(({ player }) => player),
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
    if (message.type === "settings") {
      if (room.phase !== "lobby" || room.hostId !== seat.player.id) return;
      if (!isMode(message.mode) || (message.manualTarget !== null && !isTarget(message.manualTarget))) {
        this.send(socket, { type: "error", message: "Wähle einen gültigen Spielmodus und ein gültiges Punkteziel." });
        return;
      }
      const mapId = message.mapId === undefined ? room.mapId : message.mapId;
      if (!isMapId(mapId)) {
        this.send(socket, { type: "error", message: "Wähle eine gültige Karte." });
        return;
      }
      room.mode = message.mode;
      room.manualTarget = message.manualTarget;
      room.mapId = mapId;
      assignMissingTeams(room);
      updateTarget(room);
      this.checkpoint();
      this.snapshot();
      this.schedule();
      return;
    }
    if (message.type === "team") {
      if (room.phase !== "lobby" || room.mode !== "teams" || !isTeam(message.team) || seat.player.team === message.team) return;
      seat.player.team = message.team;
      this.checkpoint();
      this.snapshot();
      return;
    }
    if (message.type === "marker") {
      if (room.phase !== "lobby" || seat.player.markerId === message.markerId) return;
      if (!isMarkerId(message.markerId)) {
        this.send(socket, { type: "error", message: "Wähle einen gültigen Farbmarkierer." });
        return;
      }
      seat.player.markerId = message.markerId;
      this.checkpoint();
      this.snapshot();
      return;
    }
    if (message.type === "lobby") {
      if (room.phase !== "finished" || room.hostId !== seat.player.id) return;
      this.openLobby(room);
      this.checkpoint();
      this.snapshot();
      this.schedule();
      return;
    }
    if (room.phase !== "playing" || !seat.player.alive || seat.player.waiting || !hasConnectedOpponents(room)) return;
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
    const room = this.room;
    const seat = message.type === "authenticate" && typeof message.token === "string"
      ? room?.seats.find(entry => entry.token === message.token) : undefined;
    if (!room || !seat) {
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
    this.send(socket, { type: "wall-paint", splashes: room.wallPaint });
    this.schedule();
  }

  private start(socket: RoomSocket, room: Room, seat: Seat) {
    if (room.phase === "playing" || room.hostId !== seat.player.id) return;
    // Older tabs can request a rematch without opening the lobby first.
    const seats = room.phase === "finished" && room.mode === "teams"
      ? room.seats.map(entry => ({ ...entry, player: { ...entry.player } })) : room.seats;
    if (seats !== room.seats) assignMissingTeams({ ...room, seats });
    const starters = seats.filter(({ player }) => player.connected);
    if (!canPlayRound(room.mode, starters)) {
      this.send(socket, { type: "error", message: room.mode === "teams"
        ? "Zum Start muss in jedem Team mindestens eine Person verbunden sein."
        : "Zum Start müssen mindestens zwei Personen verbunden sein." });
      return;
    }
    room.seats = seats;
    const map = BAINTPALL_MAPS[room.mapId];
    const teamSlots = emptyTeamScores();
    starters.forEach((entry, index) => {
      const team = room.mode === "teams" ? entry.player.team : null;
      const spawn = team ? map.teamSpawns[team][teamSlots[team]++] : map.spawns[index];
      entry.player.waiting = false;
      placePlayerAtSpawn(entry, spawn);
    });
    for (const entry of room.seats) {
      if (!entry.player.connected) Object.assign(entry.player, { waiting: true, alive: false, respawnAt: null });
      entry.player.score = 0;
    }
    updateTarget(room, starters.length);
    room.phase = "playing";
    room.winnerId = null;
    room.winnerName = null;
    room.winnerTeam = null;
    room.teamScores = emptyTeamScores();
    this.clearWallPaint(room);
    this.previousTick = Date.now();
    this.checkpoint();
    this.snapshot();
    this.schedule();
  }

  private openLobby(room: Room) {
    room.phase = "lobby";
    room.winnerId = null;
    room.winnerName = null;
    room.winnerTeam = null;
    room.teamScores = emptyTeamScores();
    this.clearWallPaint(room);
    for (const entry of room.seats) {
      Object.assign(entry.player, { waiting: false, alive: true, respawnAt: null, score: 0 });
      clearMovement(entry);
    }
    assignMissingTeams(room);
    updateTarget(room);
  }

  private clearWallPaint(room: Room) {
    room.wallPaint = [];
    this.broadcast({ type: "wall-paint", splashes: [] });
  }

  private fire(room: Room, seat: Seat, aim: BaintpallAim) {
    const now = Date.now();
    if (now < seat.fireAt) return;
    seat.fireAt = now + BAINTPALL_MARKERS[seat.player.markerId].cooldownMs;
    Object.assign(seat.player, aim);
    const shot = traceShot(room, seat);
    const team = room.mode === "teams" ? seat.player.team : null;
    let scored = false;
    for (const trace of [shot, ...(shot.trails ?? [])]) {
      if (!trace.hit) continue;
      const target = room.seats.find(entry => entry.player.id === trace.hit);
      if (!target?.player.alive || room.phase === "finished") {
        trace.hit = null;
        continue;
      }
      target.player.alive = false;
      target.player.respawnAt = now + RESPAWN_MS;
      clearMovement(target);
      seat.player.score++;
      const score = team ? ++room.teamScores[team] : seat.player.score;
      scored = true;
      if (score >= room.target) {
        room.winnerId = team ? null : seat.player.id;
        room.winnerName = team ? null : seat.player.name;
        room.winnerTeam = team;
        room.phase = "finished";
        target.player.respawnAt = null;
      }
    }
    this.broadcast({ type: "shot", ...shot });
    if (!scored) return;
    if (room.phase === "finished") this.schedule();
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
      if (!active.some(seat => seat.player.id === room.hostId)) room.hostId = (active.find(({ player }) => player.connected) ?? active[0]).player.id;
      if (room.phase === "lobby") updateTarget(room);
      if (room.phase === "playing") {
        if (!canPlayRound(room.mode, active.filter(({ player }) => !player.waiting))) this.openLobby(room);
        else if (!hasConnectedOpponents(room)) room.seats.forEach(clearMovement);
      }
    }
    this.checkpoint();
    this.snapshot();
    this.refreshListing(now);
  }

  private schedule() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const now = Date.now();
    this.refreshListing(now);
    const room = this.room;
    if (!room || !room.seats.some(seat => seat.player.connected)) return;
    const deadline = Math.min(...room.seats.filter(seat => !seat.player.connected).map(seat => seat.reservedUntil));
    const delay = room.phase === "playing" && hasConnectedOpponents(room) ? TICK_MS : Math.min(deadline, this.listingRefreshAt) - now;
    if (Number.isFinite(delay)) this.timer = setTimeout(() => this.tick(), Math.max(0, delay));
  }

  private tick() {
    const now = Date.now();
    this.pruneSeats(now);
    const room = this.room;
    if (room?.phase === "playing" && hasConnectedOpponents(room)) {
      const delta = clamp((now - this.previousTick) / 1000, 0, 0.08);
      this.previousTick = now;
      const geometry = ARENA_COLLISION[room.mapId];
      room.seats.forEach((seat) => {
        const player = seat.player;
        if (player.connected && !player.waiting && player.alive && now - seat.inputAt < INPUT_TIMEOUT_MS) {
          advancePlayer(seat, delta, geometry);
        }
      });
      for (const seat of room.seats) {
        const { connected, waiting, respawnAt } = seat.player;
        if (!connected || waiting || respawnAt === null || now < respawnAt) continue;
        // If every free spawn is visible, retry after players have had another tick to move.
        const spawn = chooseRespawn(room, seat);
        if (spawn) placePlayerAtSpawn(seat, spawn);
      }
      this.snapshot();
    }
    this.schedule();
  }
}
