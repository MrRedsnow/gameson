/** Rules engine shared by the authoritative online game and device-local play.
 * Reference: CATAN base rules & almanac (2020), including combined trade/build.
 * Gameson house rules: two-player games, selectable victory target (default 12) and gifts through player trade.
 */
export const RESOURCES = ["wood", "brick", "wool", "grain", "ore"] as const;
export const RESOURCE_CARDS_PER_TYPE = 19;
export const CHEAT_WINDOW_MS = 10_000;
export const MAX_CHEAT_CARDS = 3;
const CHEAT_PENALTY_FACTOR = 2;
export type Resource = typeof RESOURCES[number];
export type Resources = Record<Resource, number>;
export const RESOURCE_INFO: Record<Resource, { label: string; terrain: string; color: string; symbol: string }> = {
  wood: { label: "Holz", terrain: "Wald", color: "#267957", symbol: "♠" },
  brick: { label: "Lehm", terrain: "Hügelland", color: "#b85b41", symbol: "▰" },
  wool: { label: "Wolle", terrain: "Weideland", color: "#81a94c", symbol: "☁" },
  grain: { label: "Getreide", terrain: "Ackerland", color: "#dbb356", symbol: "✳" },
  ore: { label: "Erz", terrain: "Gebirge", color: "#77879b", symbol: "◆" },
};
export const PLAYER_COLORS = ["#eb7959", "#63a9e9", "#eee7d2", "#b58cdd", "#6fb66e", "#e8bc4d", "#4a5277", "#e977ad"];
export const PLAYER_COLOR_NAMES = ["Rot", "Blau", "Weiß", "Violett", "Grün", "Gelb", "Dunkelblau", "Rosa"];
// Keep the persisted "3-4" key for existing lobbies, island sizes and saved games.
export const CATAN_DEFAULT_PLAYER_TIER = "3-4" as const;
export const CATAN_PLAYER_TIERS = {
  "3-4": { min: 2, max: 4 },
  "5-6": { min: 5, max: 6 },
  "7-8": { min: 7, max: 8 },
} as const;
export type CatanPlayerTier = keyof typeof CATAN_PLAYER_TIERS;
export const DEFAULT_TARGET_POINTS = 12;
export const MIN_TARGET_POINTS = 8;
export const MAX_TARGET_POINTS = 15;
export const COSTS: Record<"road" | "settlement" | "city" | "development", Partial<Resources>> = {
  road: { wood: 1, brick: 1 }, settlement: { wood: 1, brick: 1, wool: 1, grain: 1 },
  city: { ore: 3, grain: 2 }, development: { ore: 1, wool: 1, grain: 1 },
};
export type Development = "knight" | "road_building" | "plenty" | "monopoly" | "victory";
export const DEVELOPMENT_INFO: Record<Development, { label: string; description: string }> = {
  knight: { label: "Ritter", description: "Versetze den Räuber und stiehl eine zufällige Rohstoffkarte." },
  road_building: { label: "Straßenbau", description: "Baue zwei Straßen kostenlos, soweit dein Vorrat und das Spielfeld es erlauben." },
  plenty: { label: "Erfindung", description: "Nimm zwei verfügbare Rohstoffe deiner Wahl aus der Bank." },
  monopoly: { label: "Monopol", description: "Alle anderen geben dir sämtliche Karten einer Rohstoffart." },
  victory: { label: "Siegpunkt", description: "Zählt verdeckt zu deinen Punkten. Wird am Spielende aufgedeckt." },
};
export type Hex = { id: number; q: number; r: number; x: number; y: number; resource: Resource | "desert"; number: number | null; vertices: number[] };
export type Vertex = { id: number; x: number; y: number; hexes: number[]; edges: number[]; owner: string | null; building: "settlement" | "city" | null };
export type Edge = { id: number; a: number; b: number; hexes: number[]; owner: string | null };
export type Harbor = { edge: number; resource: Resource | "any" };
export type Board = { hexes: Hex[]; vertices: Vertex[]; edges: Edge[]; harbors: Harbor[] };
export type DevCard = { id: string; type: Development; boughtOnTurn: number };
export type CatanPlayer = {
  id: string; name: string; color: number; resources: Resources; development: DevCard[]; knights: number;
  // Older saves lack complete counts. Only new games start tracking from zero.
  robberMoves?: number; timesRobbed?: number;
};
export const CATAN_PLAY_PHASES = ["map_vote", "setup_settlement", "setup_road", "roll", "main", "discard", "robber", "steal", "free_roads"] as const;
export type CatanPhase = typeof CATAN_PLAY_PHASES[number] | "finished";
export type CatanMapVote = { id: string; hostPlayerId: string; votes: Record<string, boolean> };
// A null recipient offers the same trade to everyone; old direct offers stay valid.
export type TradeOffer = { id: number; fromId: string; toId: string | null; give: Resources; receive: Resources; declinedBy?: string[] };
export type CatanResourceOrigin = { hexId: number; resource: Resource; amount: number };
export type CatanTradeReceipt = { type: "bank" } | { type: "offer"; offerId: number };
export type CatanNotification = {
  id: number; actionId?: number; playerId: string | null; kind: "resources" | "card" | "award" | "robber" | "roll" | "cheat_caught";
  tone: "gain" | "loss" | "info"; title: string; message: string; resources?: Resources;
  // Historical field contributions stay exact even when later actions change the board.
  resourceOrigins?: CatanResourceOrigin[];
  // Optional presentation receipts keep old saves compatible and card identities private.
  trade?: CatanTradeReceipt;
  roll?: { turn: number; dice: [number, number]; robberHex: number };
  card?: { id: string; type: Development };
  robber?: { fromHex: number; toHex: number };
  award?: { type: "longestRoad" | "largestArmy"; fromId: string | null; toId: string | null };
};
type CatanLogEntry = {
  id: number;
  text: string;
  // A public, single-line summary of a confirmed action in the status bar.
  status?: { playerId: string; turn: number; phase: CatanPhase; text: string };
};
export type CatanPlayerStatistics = {
  id: string;
  produced: Resources;
  lost: Resources;
  blocked: Resources;
  playerTrades: number;
  bankTrades: number;
  turns: number;
  turnMs: number;
};
// Only changed counters are recorded. Seat indices follow the fixed turn order.
type TurnChange = {
  seat: number;
  produced?: Partial<Resources>;
  blocked?: Partial<Resources>;
  lost?: Partial<Resources>;
  lostTotal?: number;
  playerTrades?: number;
  bankTrades?: number;
  turnMs?: number;
};
type TurnStatistics = { turn: number; roll?: number; changes: TurnChange[] };
export type CatanStatistics = {
  // Index 0 is a two. Store only turns in which the final score changed.
  dice: number[];
  points: { turn: number; scores: number[] }[];
  players: CatanPlayerStatistics[];
  // Older saves have totals and a score curve, but no per-turn breakdown.
  history?: TurnStatistics[];
};
export type CatanStatisticsView = Omit<CatanStatistics, "players"> & {
  players: (Omit<CatanPlayerStatistics, "lost"> & { lost: Resources | null; lostTotal?: number })[];
};
export type CatanGame = {
  version: 1; id: string; board: Board; players: CatanPlayer[]; targetPoints: number; bank: Resources;
  // Games saved before the larger layouts used the classic tier.
  playerTier?: CatanPlayerTier;
  // Older games used their player tier as their island tier.
  islandTier?: CatanPlayerTier;
  deck: Development[]; currentPlayer: number; phase: CatanPhase; turn: number; setupIndex: number; setupVertex: number | null;
  robberHex: number; dice: [number, number] | null; playedDevelopment: boolean; freeRoads: number; returnPhase: "roll" | "main";
  discards: Record<string, number>; victims: string[]; longestRoad: string | null; largestArmy: string | null;
  trade: TradeOffer | null; winner: string | null; log: CatanLogEntry[]; sequence: number;
  pendingCheat?: { id: number; playerId: string; expiresAt: number; resources: Resources };
  cheatPenalty?: { attemptId: number; playerId: string; count: number };
  // Older saves lack complete history. The start of a turn is private clock state.
  statistics?: CatanStatistics;
  turnStartedAt?: number;
  // Optional for saved games created before notifications were introduced.
  notifications?: CatanNotification[];
  // Absent in older saved games and after a map has been accepted.
  mapVote?: CatanMapVote;
};
export type CatanAction =
  | { type: "map_vote"; mapId: string; accept: boolean }
  | { type: "resolve_map_tie"; mapId: string; accept: boolean }
  | { type: "build"; building: "road" | "settlement" | "city"; position: number }
  | { type: "roll" } | { type: "end_turn" } | { type: "buy_development" }
  | { type: "cheat"; resources: Partial<Resources> }
  | { type: "catch_cheat"; attemptId: number }
  | { type: "pay_cheat_penalty"; attemptId: number; resources: Partial<Resources> }
  | { type: "discard"; resources: Partial<Resources> }
  | { type: "move_robber"; hex: number } | { type: "steal"; victimId: string }
  | { type: "bank_trade"; give: Resource; receive: Resource }
  | { type: "offer_trade"; toId: string | null; give: Partial<Resources>; receive: Partial<Resources> }
  | { type: "accept_trade"; offerId: number } | { type: "cancel_trade"; offerId: number }
  | { type: "play_development"; cardId: string; resource?: Resource; resources?: Partial<Resources> };

export function emptyResources(value = 0): Resources { return { wood: value, brick: value, wool: value, grain: value, ore: value }; }
export function resourceCount(resources: Partial<Resources>) { return RESOURCES.reduce((n, key) => n + (resources[key] ?? 0), 0); }
export function canAfford(resources: Resources, cost: Partial<Resources>) { return RESOURCES.every((r) => resources[r] >= (cost[r] ?? 0)); }
export function cheatCardLimit(resources: Resources): number {
  return Math.max(1, Math.min(MAX_CHEAT_CARDS, Math.floor(resourceCount(resources) / CHEAT_PENALTY_FACTOR)));
}
export function cheatPenaltyCount(resources: Resources, attempted: number): number {
  return Math.min(resourceCount(resources), attempted * CHEAT_PENALTY_FACTOR);
}
export function requiredDiscard(game: CatanView): number {
  if (!game.me) return 0;
  if (game.cheatPenalty) return game.cheatPenalty.playerId === game.me.id ? game.cheatPenalty.count : 0;
  return game.phase === "discard" ? game.discards[game.me.id] ?? 0 : 0;
}
export function cheatResourceLimits(game: CatanGame | CatanView): Resources {
  if (!game.phase.startsWith("setup")) return game.bank;
  // A second settlement must still be able to collect from up to three adjacent fields.
  const placed = game.setupIndex + (game.phase === "setup_road" ? 1 : 0);
  const pending = Math.min(game.players.length, game.players.length * 2 - placed);
  const available = emptyResources();
  for (const r of RESOURCES) available[r] = Math.max(0, game.bank[r] - 3 * pending);
  return available;
}
export function isTradeRecipient(offer: TradeOffer | null, playerId: string): boolean {
  return Boolean(offer && offer.fromId !== playerId && (offer.toId === null || offer.toId === playerId) && !offer.declinedBy?.includes(playerId));
}
export function isCatanPlayerColor(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < PLAYER_COLORS.length;
}
export function validateTargetPoints(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < MIN_TARGET_POINTS || value > MAX_TARGET_POINTS) throw new Error(`Wählt ${MIN_TARGET_POINTS} bis ${MAX_TARGET_POINTS} Siegpunkte.`);
  return value;
}
export function randomIndex(length: number): number {
  if (length <= 1) return 0;
  const limit = Math.floor(0x100000000 / length) * length;
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= limit);
  return value[0] % length;
}
type Random = (length: number) => number;
function shuffled<T>(values: T[], random: Random): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) { const j = random(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function isResource(value: unknown): value is Resource { return RESOURCES.includes(value as Resource); }
function readResources(value: unknown, tier: CatanPlayerTier | undefined): Resources {
  assert(value && typeof value === "object" && !Array.isArray(value), "Wähle gültige Rohstoffe.");
  const object = value as Record<string, unknown>;
  assert(Object.keys(object).every(isResource), "Unbekannter Rohstoff.");
  const result = emptyResources();
  const max = catanResourceCardsPerType(tier);
  for (const r of RESOURCES) {
    const n = object[r] ?? 0;
    assert(typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max, `Die Rohstoffmenge muss zwischen 0 und ${max} liegen.`);
    result[r] = n;
  }
  return result;
}

type CatanLayout = {
  bounds: { q: number; r: number; diagonal: number };
  terrain: Record<Resource, number>;
  numbers: number[];
  genericHarbors: number;
  harborsPerResource: number;
  resourceCards: number;
  development: Record<Development, number>;
};

const CATAN_LAYOUTS: Record<CatanPlayerTier, CatanLayout> = {
  "3-4": {
    bounds: { q: 2, r: 2, diagonal: 2 },
    terrain: { wood: 4, brick: 3, wool: 4, grain: 4, ore: 3 },
    numbers: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12],
    genericHarbors: 4, harborsPerResource: 1, resourceCards: RESOURCE_CARDS_PER_TYPE,
    development: { knight: 14, victory: 5, road_building: 2, plenty: 2, monopoly: 2 },
  },
  "5-6": {
    bounds: { q: 3, r: 2, diagonal: 3 },
    terrain: { wood: 6, brick: 5, wool: 6, grain: 6, ore: 5 },
    numbers: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12],
    genericHarbors: 6, harborsPerResource: 1, resourceCards: 29,
    development: { knight: 21, victory: 8, road_building: 3, plenty: 3, monopoly: 3 },
  },
  "7-8": {
    bounds: { q: 3, r: 3, diagonal: 4 },
    terrain: { wood: 9, brick: 8, wool: 9, grain: 9, ore: 7 },
    numbers: [
      2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6,
      8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 10, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12,
    ],
    genericHarbors: 5, harborsPerResource: 2, resourceCards: 38,
    development: { knight: 28, victory: 10, road_building: 4, plenty: 4, monopoly: 4 },
  },
};

export function catanResourceCardsPerType(tier: CatanPlayerTier = CATAN_DEFAULT_PLAYER_TIER): number {
  return CATAN_LAYOUTS[tier].resourceCards;
}

export function createBoard(random: Random = randomIndex, tier: CatanPlayerTier = CATAN_DEFAULT_PLAYER_TIER): Board {
  const layout = CATAN_LAYOUTS[tier];
  const { q: qRadius, r: rRadius, diagonal } = layout.bounds;
  const board: Board = { hexes: [], vertices: [], edges: [], harbors: [] };
  const vertexMap = new Map<string, number>(); const edgeMap = new Map<string, number>();
  for (let r = -rRadius; r <= rRadius; r++) for (let q = -qRadius; q <= qRadius; q++) {
    if (Math.abs(q + r) > diagonal) continue;
    const id = board.hexes.length; const x = Math.sqrt(3) * 54 * (q + r / 2); const y = 81 * r;
    const hex: Hex = { id, q, r, x, y, resource: "desert", number: null, vertices: [] };
    for (let corner = 0; corner < 6; corner++) {
      const angle = (60 * corner - 30) * Math.PI / 180;
      const vx = x + 54 * Math.cos(angle); const vy = y + 54 * Math.sin(angle);
      const key = `${Math.round(vx * 1000)},${Math.round(vy * 1000)}`;
      let vertexId = vertexMap.get(key);
      if (vertexId === undefined) {
        vertexId = board.vertices.length; vertexMap.set(key, vertexId);
        board.vertices.push({ id: vertexId, x: vx, y: vy, hexes: [], edges: [], owner: null, building: null });
      }
      board.vertices[vertexId].hexes.push(id); hex.vertices.push(vertexId);
    }
    for (let i = 0; i < 6; i++) {
      const a = hex.vertices[i]; const b = hex.vertices[(i + 1) % 6]; const key = [a, b].sort((a, b) => a - b).join(":");
      let edgeId = edgeMap.get(key);
      if (edgeId === undefined) {
        edgeId = board.edges.length; edgeMap.set(key, edgeId);
        board.edges.push({ id: edgeId, a, b, hexes: [], owner: null });
        board.vertices[a].edges.push(edgeId); board.vertices[b].edges.push(edgeId);
      }
      board.edges[edgeId].hexes.push(id);
    }
    board.hexes.push(hex);
  }
  // Independent uniform shuffles keep the selected inventory without filtering
  // clusters or adjacent red numbers. Every reroll uses this same distribution.
  const terrain = shuffled<Hex["resource"]>([...RESOURCES.flatMap((resource) => Array<Resource>(layout.terrain[resource]).fill(resource)), "desert"], random);
  board.hexes.forEach((hex, id) => { hex.resource = terrain[id]; });
  const productive = board.hexes.filter((h) => h.resource !== "desert");
  const numbers = shuffled(layout.numbers, random);
  productive.forEach((hex, i) => { hex.number = numbers[i]; });
  const coast = board.edges.filter((edge) => edge.hexes.length === 1);
  const perimeter: Edge[] = [coast[0]]; let end = coast[0].b;
  while (perimeter.length < coast.length) {
    const edge = coast.find((e) => !perimeter.includes(e) && (e.a === end || e.b === end))!;
    perimeter.push(edge); end = edge.a === end ? edge.b : edge.a;
  }
  const harbors = shuffled<Resource | "any">([
    ...Array<"any">(layout.genericHarbors).fill("any"),
    ...RESOURCES.flatMap((resource) => Array<Resource>(layout.harborsPerResource).fill(resource)),
  ], random);
  // A harbor occupies two vertices, so leave at least one free coastal edge
  // between harbors. Uniform gap compositions plus a uniform starting edge
  // give every nonoverlapping placement the same chance. Each placement has
  // one representation for each choice of starting harbor.
  const gaps = Array<number>(harbors.length).fill(2);
  const separators = shuffled([
    ...Array<boolean>(perimeter.length - 2 * harbors.length).fill(false),
    ...Array<boolean>(harbors.length - 1).fill(true),
  ], random);
  let gapIndex = 0;
  for (const separator of separators) { if (separator) gapIndex++; else gaps[gapIndex]++; }
  let coastIndex = random(perimeter.length);
  board.harbors = harbors.map((resource, i) => {
    const edge = perimeter[coastIndex].id;
    coastIndex = (coastIndex + gaps[i]) % perimeter.length;
    return { edge, resource };
  });
  return board;
}

function drawPlayerColors(seats: { id: string }[], preferences: ReadonlyMap<string, number | null | undefined>, random: Random): number[] {
  const assignments = new Map<string, number>();
  const unclaimedColors: number[] = [];
  for (const [color] of PLAYER_COLORS.entries()) {
    const contenders = seats.filter((seat) => preferences.get(seat.id) === color);
    if (contenders.length > 0) {
      assignments.set(contenders[random(contenders.length)].id, color);
    } else {
      unclaimedColors.push(color);
    }
  }
  const remainingColors = shuffled(unclaimedColors, random);
  return seats.map((seat) => assignments.get(seat.id) ?? remainingColors.pop()!);
}

export function createCatanGame(
  seats: { id: string; name: string }[],
  targetPoints = DEFAULT_TARGET_POINTS,
  random: Random = randomIndex,
  hostPlayerId = seats[0]?.id,
  playerTier: CatanPlayerTier = CATAN_DEFAULT_PLAYER_TIER,
  colorPreferences?: ReadonlyMap<string, number | null | undefined>,
  islandTier: CatanPlayerTier = playerTier,
): CatanGame {
  const { min, max } = CATAN_PLAYER_TIERS[playerTier];
  assert(seats.length >= min && seats.length <= max, `Catan wird mit ${min} bis ${max} Personen gespielt.`);
  assert(new Set(seats.map((p) => p.id)).size === seats.length, "Jede Person braucht einen eigenen Platz.");
  assert(seats.some((p) => p.id === hostPlayerId), "Die Spielleitung muss Teil der Partie sein.");
  const names = seats.map((p) => p.name.trim().normalize("NFKC").toLocaleLowerCase("de"));
  assert(names.every((name) => name.length >= 1 && name.length <= 24) && new Set(names).size === names.length, "Bitte gebt unterschiedliche Namen mit 1 bis 24 Zeichen ein.");
  const colors = colorPreferences ? drawPlayerColors(seats, colorPreferences, random) : undefined;
  const board = createBoard(random, islandTier); const start = random(seats.length);
  const layout = CATAN_LAYOUTS[playerTier];
  const developmentOrder = ["knight", "victory", "road_building", "plenty", "monopoly"] as const;
  const players = seats.map((p, index) => ({
    id: p.id, name: p.name.trim(), color: colors?.[index] ?? index, resources: emptyResources(), development: [], knights: 0,
    robberMoves: 0, timesRobbed: 0,
  }));
  const game: CatanGame = {
    version: 1, id: crypto.randomUUID(), board, playerTier, islandTier, players: [...players.slice(start), ...players.slice(0, start)], targetPoints: validateTargetPoints(targetPoints),
    bank: emptyResources(layout.resourceCards),
    deck: shuffled(developmentOrder.flatMap((type) => Array<Development>(layout.development[type]).fill(type)), random),
    currentPlayer: 0, phase: "map_vote", mapVote: { id: crypto.randomUUID(), hostPlayerId, votes: {} }, turn: 0, setupIndex: 0, setupVertex: null, robberHex: board.hexes.find((h) => h.resource === "desert")!.id,
    dice: null, playedDevelopment: false, freeRoads: 0, returnPhase: "main", discards: {}, victims: [], longestRoad: null, largestArmy: null, trade: null, winner: null, log: [], sequence: 0, notifications: [],
  };
  game.statistics = {
    dice: Array<number>(11).fill(0),
    points: [],
    history: [],
    players: game.players.map(({ id }) => ({
      id, produced: emptyResources(), lost: emptyResources(), blocked: emptyResources(),
      playerTrades: 0, bankTrades: 0, turns: 0, turnMs: 0,
    })),
  };
  addLog(game, "Stimmt zuerst über die Karte ab. Bei Gleichstand entscheidet die Spielleitung.");
  return game;
}

export function mapVoteProgress<P extends { id: string }>(game: { players: P[]; mapVote?: CatanMapVote }) {
  const pending = game.players.filter((p) => !Object.hasOwn(game.mapVote?.votes ?? {}, p.id));
  const accepted = game.players.filter((p) => game.mapVote?.votes[p.id] === true).length;
  const rejected = game.players.length - pending.length - accepted;
  return { pending, accepted, rejected, tied: pending.length === 0 && accepted === rejected };
}

function resolveMap(game: CatanGame, accept: boolean, random: Random) {
  if (accept) {
    delete game.mapVote; game.phase = "setup_settlement";
    addLog(game, `Die Karte ist angenommen. ${game.players[0].name} beginnt. Gründet zuerst reihum, dann in umgekehrter Reihenfolge.`);
  } else {
    game.board = createBoard(random, game.islandTier ?? game.playerTier);
    game.robberHex = game.board.hexes.find((h) => h.resource === "desert")!.id;
    game.mapVote = { id: crypto.randomUUID(), hostPlayerId: game.mapVote!.hostPlayerId, votes: {} };
    addLog(game, "Die Karte wurde abgelehnt. Eine neue Karte steht zur Abstimmung bereit.");
  }
}

export function pieceCounts(game: Pick<CatanGame, "board">, playerId: string) {
  return {
    road: game.board.edges.filter((e) => e.owner === playerId).length,
    settlement: game.board.vertices.filter((v) => v.owner === playerId && v.building === "settlement").length,
    city: game.board.vertices.filter((v) => v.owner === playerId && v.building === "city").length,
  };
}
const PIECE_LIMITS = { road: 15, settlement: 5, city: 4 } as const;
export function remainingPieces(pieces: ReturnType<typeof pieceCounts>, kind: keyof typeof PIECE_LIMITS) {
  return Math.max(0, PIECE_LIMITS[kind] - pieces[kind]);
}

function canFitSetupSettlements(positions: number[], neighbors: number[][], count: number): boolean {
  if (positions.length < count) return false;
  // The hex corners form a bipartite graph, so at least half can be occupied together.
  if (positions.length >= 2 * count - 1) return true;
  const [position, ...others] = positions;
  return canFitSetupSettlements(others.filter((id) => !neighbors[position].includes(id)), neighbors, count - 1)
    || canFitSetupSettlements(others, neighbors, count);
}

export function legalSettlements(
  game: Pick<CatanGame, "board"> & { players?: readonly unknown[]; setupIndex?: number },
  playerId: string,
  setup = false,
): number[] {
  if (!remainingPieces(pieceCounts(game, playerId), "settlement")) return [];
  const positions = game.board.vertices.filter((v) => !v.owner
    && v.edges.every((id) => { const e = game.board.edges[id]; return !game.board.vertices[e.a === v.id ? e.b : e.a].owner; })
    && (setup || v.edges.some((id) => game.board.edges[id].owner === playerId))).map((v) => v.id);
  if (!setup || !game.players || game.setupIndex === undefined) return positions;
  const required = game.players.length * 2;
  const remaining = required - game.setupIndex - 1;
  // Each settlement blocks at most four sites including its own. Only crowded
  // islands need a check that the next placement leaves room for every player.
  if (remaining <= 0 || required <= Math.ceil(game.board.vertices.length / 4)) return positions;
  const neighbors = game.board.vertices.map((vertex) => vertex.edges.map((id) => {
    const edge = game.board.edges[id];
    return vertex.id === edge.a ? edge.b : edge.a;
  }));
  return positions.filter((position) => canFitSetupSettlements(
    positions.filter((id) => id !== position && !neighbors[position].includes(id)),
    neighbors,
    remaining,
  ));
}
export function legalRoads(game: Pick<CatanGame, "board">, playerId: string, setupVertex?: number | null): number[] {
  if (!remainingPieces(pieceCounts(game, playerId), "road")) return [];
  return game.board.edges.filter((e) => {
    if (e.owner) return false;
    if (setupVertex != null) return e.a === setupVertex || e.b === setupVertex;
    return [e.a, e.b].some((id) => {
      const v = game.board.vertices[id];
      return v.owner === playerId || (!v.owner && v.edges.some((edgeId) => game.board.edges[edgeId].owner === playerId));
    });
  }).map((e) => e.id);
}
export function legalCities(game: Pick<CatanGame, "board">, playerId: string): number[] {
  if (!remainingPieces(pieceCounts(game, playerId), "city")) return [];
  return game.board.vertices.filter((v) => v.owner === playerId && v.building === "settlement").map((v) => v.id);
}
export function longestRoadPath(board: Board, playerId: string): number[] {
  let best: number[] = [];
  const path: number[] = []; const used = new Set<number>();
  const compare = (a: number[], b: number[]) => {
    for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return a[index] - b[index];
    return 0;
  };
  function walk(vertexId: number) {
    if (path.length >= best.length) {
      const reverse = [...path].reverse();
      const normalized = compare(path, reverse) <= 0 ? [...path] : reverse;
      if (path.length > best.length || compare(normalized, best) < 0) best = normalized;
    }
    const vertex = board.vertices[vertexId];
    if (used.size && vertex.owner && vertex.owner !== playerId) return;
    for (const edgeId of vertex.edges) {
      const edge = board.edges[edgeId]; if (edge.owner !== playerId || used.has(edgeId)) continue;
      used.add(edgeId); path.push(edgeId); walk(edge.a === vertexId ? edge.b : edge.a); path.pop(); used.delete(edgeId);
    }
  }
  for (const vertex of board.vertices) walk(vertex.id);
  return best;
}
export function longestRoadLength(board: Board, playerId: string): number { return longestRoadPath(board, playerId).length; }
export function victoryPoints(game: Pick<CatanGame, "board" | "longestRoad" | "largestArmy">, player: CatanPlayer, includeHidden = true): number {
  const pieces = pieceCounts(game, player.id);
  return pieces.settlement + 2 * pieces.city + (game.longestRoad === player.id ? 2 : 0) + (game.largestArmy === player.id ? 2 : 0)
    + (includeHidden ? player.development.filter((card) => card.type === "victory").length : 0);
}
export function tradeRatio(game: Pick<CatanGame, "board">, playerId: string, resource: Resource): number {
  let ratio = 4;
  for (const harbor of game.board.harbors) {
    const edge = game.board.edges[harbor.edge];
    if (![edge.a, edge.b].some((id) => game.board.vertices[id].owner === playerId)) continue;
    if (harbor.resource === resource) return 2;
    if (harbor.resource === "any") ratio = 3;
  }
  return ratio;
}
function addLog(game: CatanGame, text: string): CatanLogEntry {
  const entry = { id: ++game.sequence, text };
  game.log.push(entry);
  game.log = game.log.slice(-50);
  return entry;
}
function transfer(from: Resources, to: Resources, amounts: Partial<Resources>) {
  assert(canAfford(from, amounts), "Dafür fehlen Rohstoffe.");
  for (const r of RESOURCES) { const n = amounts[r] ?? 0; from[r] -= n; to[r] += n; }
}
function updateAwards(game: CatanGame) {
  function holder(previous: string | null, minimum: number, scores: number[]) {
    const best = Math.max(...scores); if (best < minimum) return null;
    const leaders = game.players.filter((_, i) => scores[i] === best);
    if (leaders.some((p) => p.id === previous)) return previous;
    return leaders.length === 1 ? leaders[0].id : null;
  }
  const road = holder(game.longestRoad, 5, game.players.map((p) => longestRoadLength(game.board, p.id)));
  const army = holder(game.largestArmy, 3, game.players.map((p) => p.knights));
  if (road !== game.longestRoad) addLog(game, road ? `${game.players.find((p) => p.id === road)!.name} erhält die Längste Handelsstraße (+2).` : "Die Längste Handelsstraße ist wieder unbesetzt.");
  if (army !== game.largestArmy && army) addLog(game, `${game.players.find((p) => p.id === army)!.name} erhält die Größte Rittermacht (+2).`);
  game.longestRoad = road; game.largestArmy = army;
}
function checkWinner(game: CatanGame) {
  if (game.phase.startsWith("setup")) return;
  const active = game.players[game.currentPlayer];
  if (victoryPoints(game, active) < game.targetPoints) return;
  game.winner = active.id; game.phase = "finished"; game.trade = null;
  addLog(game, `${active.name} gewinnt mit ${victoryPoints(game, active)} Siegpunkten!`);
}
function produce(game: CatanGame, roll: number) {
  const demand = game.players.map(() => emptyResources());
  for (const hex of game.board.hexes) {
    if (hex.number !== roll || hex.resource === "desert") continue;
    for (const vertexId of hex.vertices) {
      const vertex = game.board.vertices[vertexId]; if (!vertex.owner) continue;
      const i = game.players.findIndex((p) => p.id === vertex.owner);
      const amount = vertex.building === "city" ? 2 : 1;
      if (hex.id === game.robberHex) {
        // Count the occupied field's potential yield before bank shortages.
        if (game.statistics) game.statistics.players[i].blocked[hex.resource] += amount;
      } else demand[i][hex.resource] += amount;
    }
  }
  for (const r of RESOURCES) {
    const recipients = game.players.map((_, i) => i).filter((i) => demand[i][r] > 0);
    const total = demand.reduce((sum, bag) => sum + bag[r], 0);
    if (total > game.bank[r] && recipients.length > 1) { addLog(game, `Die Bank hat zu wenig ${RESOURCE_INFO[r].label}: Niemand erhält diesen Rohstoff.`); continue; }
    for (const i of recipients) {
      const paid = Math.min(demand[i][r], game.bank[r]);
      transfer(game.bank, game.players[i].resources, { [r]: paid });
      if (game.statistics) game.statistics.players[i].produced[r] += paid;
    }
  }
}

/** Keep history on the authoritative snapshot, independent of the bounded log and notifications. */
function recordTurnChanges(before: CatanGame, game: CatanGame, action: CatanAction) {
  const stats = game.statistics;
  const previous = before.statistics;
  if (!stats?.history || !previous) return;
  const latest = stats.history.at(-1);
  const frame: TurnStatistics = latest?.turn === before.turn ? latest : { turn: before.turn, changes: [] };
  if (action.type === "roll" && game.dice) frame.roll = game.dice[0] + game.dice[1];
  stats.players.forEach((row, seat) => {
    const old = previous.players[seat];
    let change = frame.changes.find(entry => entry.seat === seat);
    const entry = () => {
      if (!change) {
        change = { seat };
        frame.changes.push(change);
      }
      return change;
    };
    for (const field of ["produced", "blocked", "lost"] as const) {
      for (const resource of RESOURCES) {
        const amount = row[field][resource] - old[field][resource];
        if (!amount) continue;
        const bag = entry()[field] ??= {};
        bag[resource] = (bag[resource] ?? 0) + amount;
      }
    }
    for (const field of ["playerTrades", "bankTrades"] as const) {
      const count = row[field] - old[field];
      if (!count) continue;
      const delta = entry();
      delta[field] = (delta[field] ?? 0) + count;
    }
    if (row.turns > old.turns) entry().turnMs = row.turnMs - old.turnMs;
  });
  if (frame !== latest && (frame.roll || frame.changes.length)) stats.history.push(frame);
}

/** Rebuild the cumulative totals through the selected turn from the viewer's own history. */
export function catanStatisticsAtTurn(stats: CatanStatisticsView, turn: number): CatanStatisticsView {
  if (!stats.history) return stats;
  const result: CatanStatisticsView = {
    dice: Array<number>(11).fill(0),
    points: stats.points.filter(point => point.turn <= turn),
    players: stats.players.map(({ id, lost }) => ({
      id, produced: emptyResources(), blocked: emptyResources(),
      ...(lost ? { lost: emptyResources() } : { lost: null, lostTotal: 0 }),
      playerTrades: 0, bankTrades: 0, turns: 0, turnMs: 0,
    })),
  };
  for (const frame of stats.history) {
    if (frame.turn > turn) break;
    if (frame.roll) result.dice[frame.roll - 2]++;
    for (const change of frame.changes) {
      const row = result.players[change.seat];
      for (const field of ["produced", "blocked", "lost"] as const) {
        const bag = row[field], delta = change[field];
        if (bag && delta) for (const r of RESOURCES) bag[r] += delta[r] ?? 0;
      }
      if (row.lost === null) row.lostTotal = (row.lostTotal ?? 0) + (change.lostTotal ?? 0);
      row.playerTrades += change.playerTrades ?? 0;
      row.bankTrades += change.bankTrades ?? 0;
      if (change.turnMs !== undefined) { row.turns++; row.turnMs += change.turnMs; }
    }
  }
  return result;
}

function recordStatistics(before: CatanGame, game: CatanGame, actorId: string, action: CatanAction, now: number) {
  const stats = game.statistics;
  if (!stats) return;
  if (action.type === "roll" && game.dice) stats.dice[game.dice[0] + game.dice[1] - 2]++;
  if (action.type === "bank_trade") stats.players[before.currentPlayer].bankTrades++;
  if (action.type === "accept_trade" && before.trade && resourceCount(before.trade.give) && resourceCount(before.trade.receive)) {
    for (const player of stats.players) {
      if (player.id === before.trade.fromId || player.id === actorId) player.playerTrades++;
    }
  }
  // Voluntary payments, trades and gifts are expenses, not involuntary losses.
  if (action.type === "discard" || action.type === "steal" || action.type === "pay_cheat_penalty" ||
      (action.type === "play_development" && before.players[before.currentPlayer].development.some(card => card.id === action.cardId && card.type === "monopoly"))) {
    stats.players.forEach((player, i) => {
      for (const r of RESOURCES) player.lost[r] += Math.max(0, before.players[i].resources[r] - game.players[i].resources[r]);
    });
  }

  if (!game.turn) return;
  // Turn zero is the board after founding. Keep one point per turn, even if a
  // player builds several times or transfers an award during the same turn.
  if (!before.turn || game.phase === "finished" || action.type === "build" || action.type === "buy_development" || action.type === "play_development") {
    const turn = before.turn;
    const scores = game.players.map(player => victoryPoints(game, player));
    if (stats.points.at(-1)?.turn === turn) stats.points.pop();
    const previous = stats.points.at(-1);
    if (!previous || scores.some((score, i) => score !== previous.scores[i])) stats.points.push({ turn, scores });
  }

  // The clock spans all decisions in a turn, including offers and other
  // players' discards. Count the winning turn exactly once, even on handover.
  if (game.turn !== before.turn || game.phase === "finished") {
    if (before.turnStartedAt !== undefined) {
      const player = stats.players[before.currentPlayer];
      player.turns++;
      player.turnMs += Math.max(0, now - before.turnStartedAt);
    }
    if (game.phase === "finished") delete game.turnStartedAt;
    else game.turnStartedAt = now;
  }
}

/** Attribute only awarded cards; a bank shortage must never create extra flying cards. */
function resourceOriginsForGain(before: CatanGame, game: CatanGame, playerId: string, action: CatanAction, gains: Resources): CatanResourceOrigin[] | undefined {
  const candidates: CatanResourceOrigin[] = [];
  if (action.type === "roll") {
    const roll = game.dice![0] + game.dice![1];
    for (const hex of before.board.hexes) {
      if (hex.number !== roll || hex.id === before.robberHex || hex.resource === "desert") continue;
      const amount = hex.vertices.reduce((sum, id) => {
        const vertex = before.board.vertices[id];
        return sum + (vertex.owner === playerId ? vertex.building === "city" ? 2 : 1 : 0);
      }, 0);
      if (amount) candidates.push({ hexId: hex.id, resource: hex.resource, amount });
    }
  } else if (action.type === "build" && action.building === "settlement" && before.phase === "setup_settlement" && before.setupIndex >= before.players.length) {
    for (const id of before.board.vertices[action.position].hexes) {
      const hex = before.board.hexes[id];
      if (hex.resource !== "desert") candidates.push({ hexId: hex.id, resource: hex.resource, amount: 1 });
    }
  } else return undefined;
  const remaining = { ...gains };
  return candidates.flatMap((origin) => {
    const amount = Math.min(origin.amount, remaining[origin.resource]);
    remaining[origin.resource] -= amount;
    return amount ? [{ ...origin, amount }] : [];
  });
}

function tradeGiftMessage(offer: TradeOffer, from: string, to: string): string | undefined {
  if (!resourceCount(offer.receive)) return `${from} schenkt ${to} Rohstoffe.`;
  if (!resourceCount(offer.give)) return `${to} schenkt ${from} Rohstoffe.`;
}

/** Record each confirmed action, so opposite changes between two polls cannot cancel out. */
function recordNotifications(before: CatanGame, game: CatanGame, actorId: string, action: CatanAction) {
  const actor = before.players.find((p) => p.id === actorId)!;
  const actionId = game.sequence;
  const add = (notice: Omit<CatanNotification, "id">) => {
    (game.notifications ??= []).push({ ...notice, actionId, id: ++game.sequence });
  };
  let source = "Rohstoffe";
  let message = "Dein Rohstoffbestand hat sich geändert.";
  let trade: CatanTradeReceipt | undefined;
  switch (action.type) {
    case "build":
      source = before.phase === "setup_settlement" ? "Startrohstoffe" : "Baukosten";
      message = before.phase === "setup_settlement" ? "Deine zweite Siedlung bringt dir Startrohstoffe." : `${actor.name} baut ${action.building === "road" ? "eine Straße" : action.building === "city" ? "eine Stadt" : "eine Siedlung"}.`;
      break;
    case "roll":
      source = "Würfelertrag"; message = `Gewürfelt: ${game.dice![0] + game.dice![1]}. Deine Siedlungen und Städte liefern Rohstoffe.`;
      add({ playerId: null, kind: "roll", tone: "info", title: "Würfelwurf", message: `${actor.name} würfelt ${game.dice![0] + game.dice![1]}.`, roll: { turn: game.turn, dice: [...game.dice!], robberHex: before.robberHex } });
      break;
    case "discard": source = "Räuber · Abgabe"; message = "Eine 7 wurde gewürfelt. Du gibst die Hälfte deiner Rohstoffkarten ab."; break;
    case "pay_cheat_penalty": source = "Strafe fürs Mogeln"; message = "Du hast die gewählten Rohstoffkarten an die Bank zurückgegeben."; break;
    case "steal": source = "Räuber · Diebstahl"; message = `${actor.name} stiehlt ${game.players.find((p) => p.id === action.victimId)!.name} eine Rohstoffkarte.`; break;
    case "bank_trade":
      trade = { type: "bank" };
      source = tradeRatio(before, actorId, action.give) < 4 ? "Hafenhandel" : "Bankhandel"; message = "Dein Tausch ist abgeschlossen."; break;
    case "accept_trade": {
      const offer = before.trade!;
      trade = { type: "offer", offerId: offer.id };
      const from = before.players.find((p) => p.id === offer.fromId)!;
      const gift = tradeGiftMessage(offer, from.name, actor.name);
      source = gift ? "Geschenk" : "Handel";
      message = gift ?? `${from.name} und ${actor.name} haben getauscht.`;
      break;
    }
    case "buy_development": {
      source = "Entwicklungskarte · Kauf"; message = "Du bezahlst eine Entwicklungskarte.";
      const card = game.players.find((p) => p.id === actorId)!.development.at(-1)!;
      add({ playerId: actorId, kind: "card", tone: "gain", title: `Neue Karte: ${DEVELOPMENT_INFO[card.type].label}`, message: DEVELOPMENT_INFO[card.type].description, card: { id: card.id, type: card.type } });
      break;
    }
    case "play_development": {
      const card = actor.development.find((c) => c.id === action.cardId)!;
      source = DEVELOPMENT_INFO[card.type].label;
      message = `${actor.name} spielt „${source}“${card.type === "monopoly" ? ` und fordert ${RESOURCE_INFO[action.resource!].label}` : ""}.`;
      add({ playerId: null, kind: "card", tone: "info", title: source, message: `${message} ${DEVELOPMENT_INFO[card.type].description}` });
      break;
    }
    case "move_robber":
      add({ playerId: null, kind: "robber", tone: "info", title: "Räuber versetzt", message: `${actor.name} setzt den Räuber auf Feld ${action.hex + 1}. Dieses Feld liefert keine Rohstoffe, solange der Räuber dort steht.`, robber: { fromHex: before.robberHex, toHex: action.hex } });
      break;
  }
  for (const player of game.players) {
    const previous = before.players.find((p) => p.id === player.id)!;
    const gains = emptyResources(); const losses = emptyResources();
    for (const r of RESOURCES) {
      gains[r] = Math.max(0, player.resources[r] - previous.resources[r]);
      losses[r] = Math.max(0, previous.resources[r] - player.resources[r]);
    }
    // Record payments and gains separately when a player has both.
    for (const [tone, resources] of [["loss", losses], ["gain", gains]] as const) {
      if (resourceCount(resources)) {
        const resourceOrigins = tone === "gain" ? resourceOriginsForGain(before, game, player.id, action, gains) : undefined;
        add({ playerId: player.id, kind: "resources", tone, title: source, message, resources, ...(resourceOrigins ? { resourceOrigins } : {}), ...(tone === "gain" && trade ? { trade } : {}) });
      }
    }
  }
  for (const [key, title] of [["longestRoad", "Längste Handelsstraße"], ["largestArmy", "Größte Rittermacht"]] as const) {
    if (before[key] === game[key]) continue;
    if (before[key]) add({ playerId: before[key], kind: "award", tone: "loss", title: "Sonderkarte verloren", message: `Du verlierst „${title}“ und damit 2 Siegpunkte.` });
    add({ playerId: null, kind: "award", tone: "info", title, message: game[key] ? `${game.players.find((p) => p.id === game[key])!.name} erhält diese Sonderkarte und 2 Siegpunkte.` : "Diese Sonderkarte ist jetzt unbesetzt.", award: { type: key, fromId: before[key], toId: game[key] } });
  }
  if (game.phase === "finished") for (const player of game.players) {
    const points = player.development.filter((card) => card.type === "victory").length;
    if (points) add({ playerId: null, kind: "card", tone: "info", title: "Siegpunktkarten aufgedeckt", message: `${player.name} deckt ${points} Siegpunktkarte${points === 1 ? "" : "n"} auf.` });
  }
  game.notifications = (game.notifications ?? []).slice(-256);
}

function closeCheatAttempt(original: CatanGame, attempt: NonNullable<CatanGame["pendingCheat"]>) {
  const game = structuredClone(original);
  delete game.pendingCheat;
  const entry = game.log.find((log) => log.id === attempt.id);
  if (entry) delete entry.status;
  return { game, player: game.players.find((p) => p.id === attempt.playerId)! };
}

/** No cards move until the challenge window closes. Repeated alarms are harmless. */
export function settleCatanCheat(original: CatanGame, now = Date.now()): CatanGame {
  const attempt = original.pendingCheat;
  if (!attempt || now < attempt.expiresAt) return original;
  const { game, player } = closeCheatAttempt(original, attempt);
  transfer(game.bank, player.resources, attempt.resources);
  recordNotifications(original, game, player.id, { type: "cheat", resources: attempt.resources });
  return game;
}

/** Only shared-device play can report an anonymous tap. Online the session identifies the reporter. */
export function catchCatanCheat(original: CatanGame, attemptId: number, reporterId: string | null, now = Date.now()): CatanGame {
  const attempt = original.pendingCheat;
  assert(attempt && attempt.id === attemptId && now < attempt.expiresAt, "Der Mogelversuch ist bereits vorbei.");
  const reporter = original.players.find((player) => player.id === reporterId);
  assert(reporterId === null || (reporter && reporter.id !== attempt.playerId), "Nur Mitspielende können dich beim Mogeln erwischen.");
  const { game, player } = closeCheatAttempt(original, attempt);
  const amounts = RESOURCES.filter((r) => attempt.resources[r]).map((r) => `${attempt.resources[r]} ${RESOURCE_INFO[r].label}`);
  const selection = new Intl.ListFormat("de").format(amounts);
  const title = reporter ? `${reporter.name} hat ${player.name} beim Mogeln erwischt!` : "Beim Mogeln erwischt!";
  const count = cheatPenaltyCount(player.resources, resourceCount(attempt.resources));
  if (count) game.cheatPenalty = { attemptId, playerId: player.id, count };
  const message = count
    ? `${player.name} wollte ${selection} nehmen und muss jetzt ${count === 1 ? "die letzte eigene Karte" : `${count} eigene Karten`} abgeben.`
    : `${player.name} wollte ${selection} nehmen, bekommt aber nichts. Bei leerer Hand entfällt die Strafe.`;
  addLog(game, `${title} ${message}`);
  (game.notifications ??= []).push({ id: ++game.sequence, actionId: attempt.id, playerId: null, kind: "cheat_caught", tone: "info", title, message });
  game.notifications = game.notifications.slice(-256);
  return game;
}

/** Throws before returning an updated snapshot. The caller's state is never mutated. */
export function applyCatanAction(original: CatanGame, actorId: string, action: CatanAction, random: Random = randomIndex, now = Date.now()): CatanGame {
  assert(action && typeof action === "object" && typeof action.type === "string", "Ungültiger Spielzug.");
  assert(original.phase !== "finished", "Diese Partie ist bereits beendet.");
  if (action.type === "catch_cheat") {
    assert(typeof actorId === "string", "Du bist nicht Teil dieser Partie.");
    return catchCatanCheat(original, action.attemptId, actorId, now);
  }
  assert(!original.pendingCheat, "Warte, bis die zehn Sekunden vorbei sind.");
  if (original.cheatPenalty) {
    assert(action.type === "pay_cheat_penalty" && actorId === original.cheatPenalty.playerId, "Zuerst muss die Strafe fürs Mogeln bezahlt werden.");
  }
  const game = structuredClone(original); const player = game.players.find((p) => p.id === actorId);
  assert(player, "Du bist nicht Teil dieser Partie.");
  if (action.type === "map_vote" || action.type === "resolve_map_tie") {
    assert(game.phase === "map_vote" && game.mapVote, "Über die Karte wird gerade nicht abgestimmt.");
    assert(action.mapId === game.mapVote.id, "Diese Karte ist nicht mehr aktuell. Bitte prüfe die neue Karte.");
    assert(typeof action.accept === "boolean", "Wähle, ob du die Karte akzeptierst oder ablehnst.");
    if (action.type === "map_vote") {
      if (Object.hasOwn(game.mapVote.votes, actorId)) {
        assert(game.mapVote.votes[actorId] === action.accept, "Deine abgegebene Stimme bleibt verbindlich.");
        return game;
      }
      game.mapVote.votes = { ...game.mapVote.votes, [actorId]: action.accept };
      addLog(game, `${player.name} ${action.accept ? "akzeptiert" : "lehnt"} die Karte${action.accept ? "." : " ab."}`);
      const progress = mapVoteProgress(game);
      if (!progress.pending.length) {
        if (progress.tied) addLog(game, "Gleichstand: Die Spielleitung entscheidet über die Karte.");
        else resolveMap(game, progress.accepted > progress.rejected, random);
      }
    } else {
      assert(actorId === game.mapVote.hostPlayerId, "Bei Gleichstand entscheidet nur die Spielleitung.");
      assert(mapVoteProgress(game).tied, "Die Spielleitung entscheidet nur bei einem vollständigen Gleichstand.");
      addLog(game, `${player.name} entscheidet: ${action.accept ? "Karte annehmen" : "Neue Karte"}.`);
      resolveMap(game, action.accept, random);
    }
    return game;
  }
  assert(game.phase !== "map_vote", "Stimmt zuerst gemeinsam über die Karte ab.");
  const active = game.players[game.currentPlayer];
  const outOfTurn = ["discard", "offer_trade", "accept_trade", "cancel_trade"].includes(action.type);
  assert(outOfTurn || active.id === actorId, "Du bist noch nicht am Zug.");
  const main = () => assert(game.phase === "main", "Würfle zuerst und schließe die aktuelle Aufgabe ab.");
  let statusLog: { entry: CatanLogEntry; playerId: string; text: string } | undefined;
  const logAction = (text: string, status: string, playerId = actorId) => {
    statusLog = { entry: addLog(game, text), playerId, text: status };
  };
  switch (action.type) {
    case "build": {
      assert(Number.isInteger(action.position), "Wähle einen Bauplatz auf der Insel.");
      const setup = game.phase.startsWith("setup"); const free = game.phase === "free_roads";
      if (!setup && !free) main();
      if (action.building === "road") {
        assert(!setup || game.phase === "setup_road", "Gründe zuerst deine Siedlung.");
        assert(legalRoads(game, actorId, setup ? game.setupVertex : null).includes(action.position), "Hier kannst du keine Straße bauen.");
        if (!setup && !free) transfer(player.resources, game.bank, COSTS.road);
        game.board.edges[action.position].owner = actorId;
        logAction(`${player.name} baut eine Straße.`, "Hat eine Straße gebaut.");
        if (setup) {
          game.setupIndex++; game.setupVertex = null;
          if (game.setupIndex === game.players.length * 2) { game.phase = "roll"; game.currentPlayer = 0; game.turn = 1; addLog(game, "Die Gründung ist abgeschlossen. Das Spiel beginnt."); }
          else { game.currentPlayer = game.setupIndex < game.players.length ? game.setupIndex : game.players.length * 2 - 1 - game.setupIndex; game.phase = "setup_settlement"; }
        } else if (free) {
          game.freeRoads--;
          if (!game.freeRoads || !legalRoads(game, actorId).length) { game.freeRoads = 0; game.phase = game.returnPhase; }
        }
      } else if (action.building === "settlement") {
        assert(!free && (!setup || game.phase === "setup_settlement"), "Baue jetzt eine Straße.");
        assert(legalSettlements(game, actorId, setup).includes(action.position), setup
          ? "Wähle einen Bauplatz mit Abstand zur nächsten Siedlung, der Platz für alle Gründungen lässt."
          : "Hier fehlt der Anschluss oder der Abstand zur nächsten Siedlung.");
        if (!setup) transfer(player.resources, game.bank, COSTS.settlement);
        const vertex = game.board.vertices[action.position]; vertex.owner = actorId; vertex.building = "settlement";
        logAction(`${player.name} gründet eine Siedlung.`, "Hat eine Siedlung gegründet.");
        if (setup) {
          game.setupVertex = vertex.id; game.phase = "setup_road";
          if (game.setupIndex >= game.players.length) for (const id of vertex.hexes) {
            const r = game.board.hexes[id].resource; if (r !== "desert") transfer(game.bank, player.resources, { [r]: 1 });
          }
        }
      } else if (action.building === "city") {
        assert(!setup && !free, "Städte kannst du erst nach der Gründung bauen.");
        assert(legalCities(game, actorId).includes(action.position), "Wähle eine eigene Siedlung. Du darfst höchstens vier Städte haben.");
        transfer(player.resources, game.bank, COSTS.city); game.board.vertices[action.position].building = "city";
        logAction(`${player.name} baut eine Siedlung zur Stadt aus.`, "Hat eine Siedlung zur Stadt ausgebaut.");
      } else throw new Error("Unbekanntes Bauwerk.");
      game.trade = null; updateAwards(game); break;
    }
    case "roll": {
      assert(game.phase === "roll", "Du hast bereits gewürfelt oder musst erst deine Aufgabe abschließen.");
      game.dice = [random(6) + 1, random(6) + 1]; const roll = game.dice[0] + game.dice[1];
      logAction(`${player.name} würfelt ${roll} (${game.dice.join(" + ")}).`, `Hat eine ${roll} gewürfelt.`);
      if (roll === 7) {
        game.discards = Object.fromEntries(game.players.filter((p) => resourceCount(p.resources) > 7).map((p) => [p.id, Math.floor(resourceCount(p.resources) / 2)]));
        game.returnPhase = "main"; game.phase = Object.keys(game.discards).length ? "discard" : "robber";
      } else { produce(game, roll); game.phase = "main"; }
      break;
    }
    case "cheat": {
      const bag = readResources(action.resources, game.playerTier);
      const count = resourceCount(bag);
      assert(count > 0, "Wähle mindestens einen Rohstoff.");
      const limit = cheatCardLimit(player.resources);
      assert(count <= limit, `Beim Mogeln kannst du gerade höchstens ${limit === 1 ? "eine Karte" : `${limit} Karten`} wählen.`);
      assert(canAfford(cheatResourceLimits(game), bag), "In der Bank sind nicht genügend Rohstoffe verfügbar.");
      logAction(`${player.name} hat gemogelt.`, "Hat gemogelt.");
      game.pendingCheat = { id: game.sequence, playerId: actorId, expiresAt: now + CHEAT_WINDOW_MS, resources: bag };
      break;
    }
    case "pay_cheat_penalty": {
      const penalty = game.cheatPenalty;
      assert(penalty && penalty.attemptId === action.attemptId, "Diese Strafe ist nicht mehr offen.");
      const bag = readResources(action.resources, game.playerTier);
      const cards = penalty.count === 1 ? "1 Rohstoffkarte" : `${penalty.count} Rohstoffkarten`;
      assert(resourceCount(bag) === penalty.count, `Gib genau ${cards} ab.`);
      transfer(player.resources, game.bank, bag);
      delete game.cheatPenalty;
      // The penalty can leave fewer cards than an outstanding seven or an open offer requires.
      if (game.discards[actorId]) {
        game.discards[actorId] = Math.min(game.discards[actorId], resourceCount(player.resources));
        if (!game.discards[actorId]) delete game.discards[actorId];
        if (!Object.keys(game.discards).length) game.phase = "robber";
      }
      if (game.trade?.fromId === actorId && !canAfford(player.resources, game.trade.give)) game.trade = null;
      addLog(game, `${player.name} gibt fürs Mogeln ${cards} ab.`);
      break;
    }
    case "discard": {
      assert(game.phase === "discard" && game.discards[actorId] > 0, "Du musst gerade keine Rohstoffe abgeben.");
      const bag = readResources(action.resources, game.playerTier);
      assert(resourceCount(bag) === game.discards[actorId], `Gib genau ${game.discards[actorId]} Rohstoffkarten ab.`);
      transfer(player.resources, game.bank, bag); delete game.discards[actorId];
      const count = resourceCount(bag);
      logAction(`${player.name} gibt ${count} Rohstoffkarten ab.`, `Hat ${count} ${count === 1 ? "Rohstoffkarte" : "Rohstoffkarten"} abgegeben.`);
      if (!Object.keys(game.discards).length) game.phase = "robber";
      break;
    }
    case "move_robber": {
      assert(game.phase === "robber", "Der Räuber wird gerade nicht versetzt.");
      assert(Number.isInteger(action.hex) && game.board.hexes[action.hex] && action.hex !== game.robberHex, "Wähle ein anderes Landfeld für den Räuber.");
      game.robberHex = action.hex;
      if (player.robberMoves !== undefined) player.robberMoves++;
      const owners = new Set(game.board.hexes[action.hex].vertices.map((id) => game.board.vertices[id].owner));
      game.victims = game.players.filter((p) => p.id !== actorId && owners.has(p.id) && resourceCount(p.resources) > 0).map((p) => p.id);
      game.phase = game.victims.length ? "steal" : game.returnPhase;
      logAction(`${player.name} versetzt den Räuber auf Feld ${action.hex + 1}.`, "Hat den Räuber versetzt."); break;
    }
    case "steal": {
      assert(game.phase === "steal" && game.victims.includes(action.victimId), "Wähle eine Person am Räuberfeld mit Rohstoffkarten.");
      const victim = game.players.find((p) => p.id === action.victimId)!;
      let index = random(resourceCount(victim.resources));
      for (const r of RESOURCES) {
        if (index < victim.resources[r]) {
          transfer(victim.resources, player.resources, { [r]: 1 });
          if (victim.timesRobbed !== undefined) victim.timesRobbed++;
          break;
        }
        index -= victim.resources[r];
      }
      logAction(`${player.name} stiehlt ${victim.name} eine verdeckte Rohstoffkarte.`, `Hat ${victim.name} eine Rohstoffkarte gestohlen.`);
      game.victims = []; game.phase = game.returnPhase; break;
    }
    case "bank_trade": {
      main(); assert(isResource(action.give) && isResource(action.receive) && action.give !== action.receive, "Wähle zwei unterschiedliche Rohstoffarten.");
      assert(game.bank[action.receive] > 0, "Dieser Rohstoff ist in der Bank aufgebraucht.");
      const ratio = tradeRatio(game, actorId, action.give);
      transfer(player.resources, game.bank, { [action.give]: ratio }); transfer(game.bank, player.resources, { [action.receive]: 1 });
      game.trade = null;
      logAction(`${player.name} tauscht ${ratio} ${RESOURCE_INFO[action.give].label} gegen 1 ${RESOURCE_INFO[action.receive].label}.`,
        ratio < 4 ? "Hat am Hafen getauscht." : "Hat mit der Bank getauscht.");
      break;
    }
    case "offer_trade": {
      main(); const to = game.players.find((p) => p.id === action.toId);
      assert(action.toId === null ? active.id === actorId : to && to.id !== actorId && (active.id === actorId || active.id === to.id), "Ein Handel muss die Person am Zug einschließen.");
      assert(!game.trade || game.trade.fromId === actorId || isTradeRecipient(game.trade, actorId), "Warte, bis der laufende Handel beendet ist.");
      const give = readResources(action.give, game.playerTier); const receive = readResources(action.receive, game.playerTier);
      assert(resourceCount(give) > 0 || resourceCount(receive) > 0, "Wähle mindestens einen Rohstoff zum Abgeben oder Erhalten.");
      assert(RESOURCES.every((r) => !give[r] || !receive[r]), "Gleiche Rohstoffarten dürfen nicht auf beiden Seiten stehen.");
      assert(canAfford(player.resources, give), "Du besitzt die angebotenen Rohstoffe nicht.");
      logAction(`${player.name} bietet ${to ? to.name : "allen Mitspielenden"} einen Handel an.`,
        actorId === active.id ? "Hat ein Handelsangebot gemacht." : `Hat ein Handelsangebot von ${player.name} erhalten.`, active.id);
      game.trade = { id: game.sequence, fromId: actorId, toId: action.toId, give, receive }; break;
    }
    case "accept_trade": {
      main(); const offer = game.trade;
      assert(offer && offer.id === action.offerId && isTradeRecipient(offer, actorId), "Dieses Angebot ist nicht mehr für dich verfügbar.");
      const from = game.players.find((p) => p.id === offer.fromId)!;
      assert(canAfford(from.resources, offer.give) && canAfford(player.resources, offer.receive), "Mindestens einer Seite fehlen inzwischen die Rohstoffe.");
      transfer(from.resources, player.resources, offer.give); transfer(player.resources, from.resources, offer.receive);
      const partner = actorId === active.id ? from : player;
      const isOfferer = from.id === active.id;
      const gives = resourceCount(isOfferer ? offer.give : offer.receive);
      const receives = resourceCount(isOfferer ? offer.receive : offer.give);
      const status = !receives ? `Hat ${partner.name} Rohstoffe geschenkt.`
        : !gives ? `Hat Rohstoffe von ${partner.name} geschenkt bekommen.` : `Hat mit ${partner.name} gehandelt.`;
      logAction(tradeGiftMessage(offer, from.name, player.name) ?? `${from.name} und ${player.name} handeln miteinander.`, status, active.id);
      game.trade = null; break;
    }
    case "cancel_trade": {
      main(); const offer = game.trade;
      assert(offer && offer.id === action.offerId && (offer.fromId === actorId || isTradeRecipient(offer, actorId) || active.id === actorId), "Dieses Angebot kannst du nicht schließen.");
      if (offer.toId === null && offer.fromId !== actorId) {
        offer.declinedBy = [...(offer.declinedBy ?? []), actorId];
        logAction(`${player.name} lehnt das Handelsangebot ab.`, `${player.name} hat das Handelsangebot abgelehnt.`, active.id);
        if (!game.players.some((p) => isTradeRecipient(offer, p.id))) game.trade = null;
        break;
      }
      const verb = offer.fromId === actorId ? "zurückgezogen" : "abgelehnt";
      const subject = active.id === actorId ? "Hat" : `${player.name} hat`;
      logAction(`${player.name} beendet das Handelsangebot.`, `${subject} das Handelsangebot ${verb}.`, active.id);
      game.trade = null; break;
    }
    case "buy_development": {
      main(); assert(game.deck.length, "Alle Entwicklungskarten wurden gekauft.");
      transfer(player.resources, game.bank, COSTS.development);
      player.development.push({ id: `${game.id}-${game.deck.length}`, type: game.deck.pop()!, boughtOnTurn: game.turn });
      game.trade = null;
      logAction(`${player.name} kauft eine verdeckte Entwicklungskarte.`, "Hat eine Entwicklungskarte gekauft."); break;
    }
    case "play_development": {
      assert(game.phase === "roll" || game.phase === "main", "Schließe zuerst die aktuelle Aufgabe ab.");
      assert(!game.playedDevelopment, "Du darfst pro Zug nur eine Entwicklungskarte ausspielen.");
      const card = player.development.find((c) => c.id === action.cardId);
      assert(card && card.type !== "victory", "Siegpunktkarten zählen automatisch und bleiben bis zum Ende verdeckt.");
      assert(card.boughtOnTurn < game.turn, "Neu gekaufte Entwicklungskarten darfst du erst in einem späteren Zug ausspielen.");
      game.returnPhase = game.phase;
      if (card.type === "knight") { player.knights++; game.phase = "robber"; updateAwards(game); }
      if (card.type === "road_building") {
        assert(legalRoads(game, actorId).length, "Du hast keine Straße oder keinen freien Bauplatz mehr.");
        game.freeRoads = Math.min(2, remainingPieces(pieceCounts(game, actorId), "road")); game.phase = "free_roads";
      }
      if (card.type === "plenty") {
        const bag = readResources(action.resources, game.playerTier);
        assert(resourceCount(bag) === Math.min(2, resourceCount(game.bank)), "Wähle zwei verfügbare Rohstoffe aus der Bank.");
        transfer(game.bank, player.resources, bag);
      }
      if (card.type === "monopoly") {
        assert(isResource(action.resource), "Wähle eine Rohstoffart für das Monopol.");
        for (const other of game.players) if (other.id !== actorId) transfer(other.resources, player.resources, { [action.resource]: other.resources[action.resource] });
      }
      player.development = player.development.filter((c) => c.id !== card.id); game.playedDevelopment = true; game.trade = null;
      const label = DEVELOPMENT_INFO[card.type].label;
      logAction(`${player.name} spielt „${label}“.`, `Hat „${label}“ ausgespielt.`); break;
    }
    case "end_turn": {
      main(); game.currentPlayer = (game.currentPlayer + 1) % game.players.length; game.turn++; game.phase = "roll";
      game.playedDevelopment = false; game.dice = null; game.trade = null;
      addLog(game, `${game.players[game.currentPlayer].name} ist am Zug.`); break;
    }
    default: throw new Error("Unbekannter Spielzug.");
  }
  if (statusLog) {
    const { entry, playerId, text } = statusLog;
    entry.status = { playerId, turn: original.turn, phase: game.phase, text };
  }
  checkWinner(game);
  recordStatistics(original, game, actorId, action, now);
  recordTurnChanges(original, game, action);
  recordNotifications(original, game, actorId, action);
  return game;
}

export type PublicCatanPlayer = Pick<CatanPlayer, "id" | "name" | "color" | "knights" | "robberMoves" | "timesRobbed"> & {
  resourceCount: number; developmentCount: number; points: number; roadLength: number; pieces: ReturnType<typeof pieceCounts>;
};
export type CatanView = Omit<CatanGame, "players" | "deck" | "pendingCheat" | "turnStartedAt" | "statistics"> & {
  players: PublicCatanPlayer[]; deckCount: number; me: CatanPlayer | null;
  statistics?: CatanStatisticsView;
  pendingCheat?: Omit<NonNullable<CatanGame["pendingCheat"]>, "resources">;
};

function visibleStatistics(game: CatanGame, statistics: CatanStatistics, viewerId: string | null): CatanStatisticsView {
  const stats: CatanStatisticsView = structuredClone(statistics);
  if (game.phase === "finished") return stats;

  // Victory cards stay in hand until the end. Remove them at the turn of purchase
  // and omit frames where only a hidden card changed the score.
  const hidden = game.players.map(p => p.development.filter(card => card.type === "victory"));
  const points: CatanStatistics["points"] = [];
  for (const frame of stats.points) {
    const scores = frame.scores.map((score, i) => score - hidden[i].filter(card => card.boughtOnTurn <= frame.turn).length);
    const previous = points.at(-1);
    if (!previous || scores.some((score, i) => score !== previous.scores[i])) points.push({ turn: frame.turn, scores });
  }
  if (!game.turn && game.phase.startsWith("setup")) {
    points.push({ turn: 0, scores: game.players.map(player => victoryPoints(game, player, false)) });
  }
  stats.points = points;

  // The number of discarded or stolen cards is public, their kinds are private.
  for (const row of stats.players) {
    if (row.id === viewerId || !row.lost) continue;
    row.lostTotal = resourceCount(row.lost);
    row.lost = null;
  }
  for (const frame of stats.history ?? []) {
    for (const change of frame.changes) {
      if (change.lost && stats.players[change.seat].id !== viewerId) {
        change.lostTotal = resourceCount(change.lost);
        delete change.lost;
      }
    }
  }
  return stats;
}
/** Explicit projection: opponents' hands, hidden VP and deck order never leave the server. */
export function catanView(game: CatanGame, viewerId: string | null): CatanView {
  const { players, deck, notifications, pendingCheat, statistics, ...publicGame } = game;
  delete publicGame.turnStartedAt;
  const showRobberStats = game.phase === "finished" && players.every((p) => p.robberMoves !== undefined && p.timesRobbed !== undefined);
  const me = viewerId === null ? null : structuredClone(players.find((p) => p.id === viewerId) ?? null);
  if (me && !showRobberStats) { delete me.robberMoves; delete me.timesRobbed; }
  return {
    ...structuredClone(publicGame), deckCount: deck.length,
    ...(statistics && { statistics: visibleStatistics(game, statistics, viewerId) }),
    ...(pendingCheat && { pendingCheat: { id: pendingCheat.id, playerId: pendingCheat.playerId, expiresAt: pendingCheat.expiresAt } }),
    notifications: structuredClone((notifications ?? []).filter((notice) => notice.playerId === null || notice.playerId === viewerId)),
    players: players.map((p) => ({ id: p.id, name: p.name, color: p.color, resourceCount: resourceCount(p.resources), developmentCount: p.development.length, knights: p.knights,
      ...(showRobberStats && { robberMoves: p.robberMoves, timesRobbed: p.timesRobbed }),
      points: victoryPoints(game, p, game.phase === "finished"), roadLength: longestRoadLength(game.board, p.id), pieces: pieceCounts(game, p.id) })),
    me,
  };
}
export function localActorId(game: Pick<CatanGame, "phase" | "players" | "discards" | "trade" | "currentPlayer" | "mapVote" | "cheatPenalty">): string {
  if (game.cheatPenalty) return game.cheatPenalty.playerId;
  if (game.phase === "map_vote" && game.mapVote) {
    return [...mapVoteProgress(game).pending].sort((a, b) => a.color - b.color)[0]?.id ?? game.mapVote.hostPlayerId;
  }
  if (game.phase === "discard") return game.players.find((p) => game.discards[p.id] > 0)!.id;
  if (game.trade) return game.players.find((p) => isTradeRecipient(game.trade, p.id))?.id ?? game.players[game.currentPlayer].id;
  return game.players[game.currentPlayer].id;
}
