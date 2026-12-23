import {
  COSTS, RESOURCES, canAfford, catanResourceCardsPerType, catanView, emptyResources, legalCities,
  legalRoads, legalSettlements, mapVoteProgress, resourceCount, tradeRatio,
  type CatanAction, type CatanGame, type CatanView, type Resources,
} from "./catan";

/** Seats whose next action is necessary to advance the game. Trade replies are optional. */
export function catanRequiredActors(game: CatanGame): string[] {
  if (game.phase === "finished" || game.pendingCheat) return [];
  if (game.cheatPenalty) return [game.cheatPenalty.playerId];
  if (game.phase === "map_vote") {
    if (!game.mapVote) return [];
    const { pending, tied } = mapVoteProgress(game);
    return tied ? [game.mapVote.hostPlayerId] : pending.map((player) => player.id);
  }
  if (game.phase === "discard") return game.players.filter((p) => game.discards[p.id] > 0).map((p) => p.id);
  return [game.players[game.currentPlayer].id];
}

// Keep ties deterministic so a retried server action makes the same choice.
function best<T>(options: readonly T[], score: (option: T) => number): T {
  let choice = options[0];
  let high = -Infinity;
  for (const option of options) {
    const value = score(option);
    if (value > high) { choice = option; high = value; }
  }
  return choice;
}

function discard(hand: Resources, count: number) {
  const cards = emptyResources();
  for (let i = 0; i < count; i++) cards[best(RESOURCES, (r) => hand[r] - cards[r])]++;
  return cards;
}

function production(number: number | null) {
  return number ? 6 - Math.abs(7 - number) : 0;
}

function siteScore(view: CatanView, id: number) {
  const fields = view.board.vertices[id].hexes.map((h) => view.board.hexes[h]);
  const diversity = new Set(fields.filter((h) => h.number).map((h) => h.resource)).size;
  return fields.reduce((total, h) => total + production(h.number), 0) + diversity;
}

function chooseRoad(view: CatanView, roads: number[]) {
  const { edges, vertices } = view.board;
  const open = new Set(legalSettlements(view, view.me!.id, true));
  // Prefer opening a site now, then directing the next road towards a productive site.
  function extension(id: number) {
    if (vertices[id].owner) return 0;
    if (open.has(id)) return 20 + siteScore(view, id);
    return Math.max(0, ...vertices[id].edges.map((index) => {
      const edge = edges[index];
      const next = edge.a === id ? edge.b : edge.a;
      return !edge.owner && open.has(next) ? siteScore(view, next) : 0;
    }));
  }
  return best(roads, (id) => Math.max(extension(edges[id].a), extension(edges[id].b)));
}

function robberTarget(view: CatanView) {
  const options = view.board.hexes.filter((hex) => hex.id !== view.robberHex);
  return best(options, (hex) => {
    let score = 0;
    for (const id of hex.vertices) {
      const vertex = view.board.vertices[id];
      if (!vertex.owner) continue;
      if (vertex.owner === view.me!.id) return -1;
      const rival = view.players.find((p) => p.id === vertex.owner)!;
      score += rival.points + (rival.resourceCount ? 10 : 0) + production(hex.number) * (vertex.building === "city" ? 2 : 1);
    }
    return score;
  }).id;
}

function playCard(view: CatanView, roads: number[]): CatanAction | null {
  const me = view.me!;
  if (view.playedDevelopment) return null;
  for (const card of me.development) {
    if (card.boughtOnTurn >= view.turn) continue;
    const action = { type: "play_development", cardId: card.id } as const;
    if (card.type === "knight" || (card.type === "road_building" && roads.length)) return action;
    if (card.type === "plenty" && resourceCount(view.bank)) {
      const resources = emptyResources();
      for (let i = 0; i < Math.min(2, resourceCount(view.bank)); i++) {
        const available = RESOURCES.filter((r) => view.bank[r] > resources[r]);
        resources[best(available, (r) => -me.resources[r] - resources[r])]++;
      }
      return { ...action, resources };
    }
    if (card.type === "monopoly") {
      // Only public bank stocks and our own hand are needed to count cards in circulation.
      const supply = catanResourceCardsPerType(view.playerTier);
      const resource = best(RESOURCES, (r) => supply - view.bank[r] - me.resources[r]);
      if (supply > view.bank[resource] + me.resources[resource]) return { ...action, resource };
    }
  }
  return null;
}

/** Exchange only surplus cards and only if the entire purchase is within reach. */
function tradeFor(view: CatanView, cost: Partial<Resources>): CatanAction | null {
  const me = view.me!;
  const spare = emptyResources();
  const needed = emptyResources();
  for (const r of RESOURCES) {
    const balance = me.resources[r] - (cost[r] ?? 0);
    if (balance > 0) spare[r] = Math.floor(balance / tradeRatio(view, me.id, r));
    if (balance < 0) needed[r] = -balance;
  }
  if (!canAfford(view.bank, needed) || resourceCount(spare) < resourceCount(needed)) return null;
  return { type: "bank_trade", give: best(RESOURCES, (r) => spare[r]), receive: best(RESOURCES, (r) => needed[r]) };
}

function botMain(view: CatanView): CatanAction {
  const me = view.me!;
  const roads = legalRoads(view, me.id);
  const card = playCard(view, roads);
  if (card) return card;
  const cities = legalCities(view, me.id);
  const settlements = legalSettlements(view, me.id);
  const plans: (keyof typeof COSTS)[] = [];
  if (cities.length) plans.push("city");
  if (settlements.length) plans.push("settlement");
  if (view.deckCount) plans.push("development");
  if (roads.length && !settlements.length) plans.push("road");
  for (const building of plans) {
    const cost = COSTS[building];
    if (!canAfford(me.resources, cost)) {
      const trade = tradeFor(view, cost);
      if (trade) return trade;
      continue;
    }
    if (building === "development") return { type: "buy_development" };
    const position = building === "road" ? chooseRoad(view, roads)
      : best(building === "city" ? cities : settlements, (id) => siteScore(view, id));
    return { type: "build", building, position };
  }
  return { type: "end_turn" };
}

/** Propose one normal engine action. Re-evaluate the required seats after applying it. */
export function catanSubstituteAction(game: CatanGame, playerId: string, mode: "timeout" | "bot"): CatanAction | null {
  if (!catanRequiredActors(game).includes(playerId)) return null;
  const view = catanView(game, playerId);
  const me = view.me;
  if (!me) return null;
  const penalty = view.cheatPenalty;
  if (penalty) return { type: "pay_cheat_penalty", attemptId: penalty.attemptId, resources: discard(me.resources, penalty.count) };
  switch (view.phase) {
    case "map_vote":
      return { type: mapVoteProgress(view).tied ? "resolve_map_tie" : "map_vote", mapId: view.mapVote!.id, accept: true };
    case "setup_settlement": {
      const sites = legalSettlements(view, me.id, true);
      return { type: "build", building: "settlement", position: best(sites, (id) => siteScore(view, id)) };
    }
    case "setup_road":
    case "free_roads": {
      const roads = legalRoads(view, me.id, view.phase === "setup_road" ? view.setupVertex : null);
      return { type: "build", building: "road", position: chooseRoad(view, roads) };
    }
    case "roll": return { type: "roll" };
    case "discard": return { type: "discard", resources: discard(me.resources, view.discards[me.id]) };
    case "robber": return { type: "move_robber", hex: robberTarget(view) };
    case "steal": return { type: "steal", victimId: best(view.victims, (id) => view.players.find((p) => p.id === id)!.points) };
    case "main": return mode === "bot" ? botMain(view) : { type: "end_turn" };
    case "finished": return null;
  }
}
