import { acceptMap, terrainGroups } from "./catan-helpers.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { RESOURCES, COSTS, DEFAULT_TARGET_POINTS, PLAYER_COLORS, PLAYER_COLOR_NAMES, createBoard, createCatanGame, applyCatanAction, catchCatanCheat, settleCatanCheat, legalSettlements, legalRoads, legalCities, pieceCounts, longestRoadLength, victoryPoints, tradeRatio, resourceCount, emptyResources, canAfford, cheatCardLimit, cheatResourceLimits, requiredDiscard, isTradeRecipient, catanView, localActorId, catanResourceCardsPerType } from "../lib/catan.ts";

const seats = ["Anna", "Ben", "Clara", "David"].map((name, i) => ({ id: `p${i}`, name }));
const extendedSeats = [...seats, ...["Eva", "Finn", "Greta", "Hugo"].map((name, i) => ({ id: `p${i + 4}`, name }))];
const tiersBySeatCount = [[2, "3-4"], [3, "3-4"], [4, "3-4"], [5, "5-6"], [6, "5-6"], [7, "7-8"], [8, "7-8"]];
function rng(seed = 19) { return (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 4294967296 * n); }; }
function fresh(count = 4, points = 12) { return acceptedCatanGame(seats.slice(0, count), points, rng()); }
function active(g) { return g.players[g.currentPlayer]; }
function act(g, action, random = rng()) { return applyCatanAction(g, active(g).id, action, random); }
function started(count = 4, points = 12) {
  let g = fresh(count, points);
  while (g.phase.startsWith("setup")) {
    const road = g.phase === "setup_road"; const choices = road ? legalRoads(g, active(g).id, g.setupVertex) : legalSettlements(g, active(g).id, true);
    g = act(g, { type: "build", building: road ? "road" : "settlement", position: choices[0] });
  }
  return g;
}
function fund(g, id, bag) { const p = g.players.find((p) => p.id === id); for (const r of RESOURCES) { g.bank[r] += p.resources[r]; p.resources[r] = bag[r] ?? 0; g.bank[r] -= p.resources[r]; } }
function card(g, type) { const index = g.deck.indexOf(type); assert.ok(index >= 0); g.deck.splice(index, 1); active(g).development.push({ type, id: type, boughtOnTurn: 0 }); }
function invariant(g) {
  for (const r of RESOURCES) {
    assert.equal(g.bank[r] + g.players.reduce((n, p) => n + p.resources[r], 0), catanResourceCardsPerType(g.playerTier), r);
    assert.ok(g.bank[r] >= 0 && g.players.every((p) => Number.isInteger(p.resources[r]) && p.resources[r] >= 0));
  }
  for (const p of g.players) { const n = pieceCounts(g, p.id); assert.ok(n.road <= 15 && n.settlement <= 5 && n.city <= 4); }
}

test("Catan behält die Basisspiel-Geometrie und Vorräte bei frei zufälligen Positionen", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const b = createBoard(rng(seed));
    assert.deepEqual([b.hexes.length, b.vertices.length, b.edges.length, b.harbors.length], [19, 54, 72, 9]);
    assert.deepEqual(RESOURCES.map((r) => b.hexes.filter((h) => h.resource === r).length), [4, 3, 4, 4, 3]);
    assert.equal(b.hexes.filter((h) => h.resource === "desert" && h.number === null).length, 1);
    assert.deepEqual(b.hexes.map((h) => h.number).filter(Boolean).sort((a, b) => a - b), [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
    assert.equal(new Set(b.harbors.flatMap((h) => [b.edges[h.edge].a, b.edges[h.edge].b])).size, 18);
    assert.ok(b.harbors.every((h) => b.edges[h.edge].hexes.length === 1));
    assert.equal(b.harbors.filter((h) => h.resource === "any").length, 4);
    assert.ok(RESOURCES.every((resource) => b.harbors.filter((h) => h.resource === resource).length === 1));
  }
  const g = fresh(); assert.equal(g.deck.length, 25); assert.equal(g.deck.filter((c) => c === "knight").length, 14);
  assert.equal(g.deck.filter((c) => c === "victory").length, 5); assert.equal(resourceCount(g.bank), 95);
});

test("freie Zufallskarten enthalten auch Vierergruppen, benachbarte rote Zahlen und unterschiedliche Hafenplätze", () => {
  let largerGroups = 0; let adjacentReds = 0; let tripleReds = 0; const layouts = new Set(); const desertPositions = new Set(); const harborPositions = new Set();
  const resourcesByPosition = Array.from({ length: 19 }, () => new Set());
  const numbersByPosition = Array.from({ length: 19 }, () => new Set());
  const random = rng(918273);
  for (let sample = 0; sample < 500; sample++) {
    const board = createBoard(random); const groups = terrainGroups(board);
    if (groups.some((group) => group.length === 4)) largerGroups++;
    if (board.edges.some((edge) => edge.hexes.length === 2 && edge.hexes.every((id) => [6, 8].includes(board.hexes[id].number)))) adjacentReds++;
    if (board.vertices.some((vertex) => vertex.hexes.length === 3 && vertex.hexes.every((id) => [6, 8].includes(board.hexes[id].number)))) tripleReds++;
    layouts.add(board.hexes.map((hex) => hex.resource).join(","));
    desertPositions.add(board.hexes.find((hex) => hex.resource === "desert").id);
    harborPositions.add(board.harbors.map((harbor) => harbor.edge).sort((a, b) => a - b).join(","));
    for (const hex of board.hexes) { resourcesByPosition[hex.id].add(hex.resource); numbersByPosition[hex.id].add(hex.number); }
  }
  assert.equal(layouts.size, 500, "Die Karten wiederholen keine festen Landschaftsvorlagen.");
  assert.equal(desertPositions.size, 19, "Auch die Wüste kann überall stehen.");
  assert.ok(largerGroups > 0 && largerGroups < 500, "Vier gleiche Rohstofffelder dürfen zusammenhängen.");
  assert.ok(adjacentReds > 0 && adjacentReds < 500, "Rote Zahlen dürfen sich berühren oder getrennt stehen.");
  assert.ok(tripleReds > 0, "Auch drei starke Zahlen an einem Bauplatz werden nicht ausgesiebt.");
  assert.ok(harborPositions.size > 400, "Häfen wechseln ihre Küstenplätze ohne feste Platzierungsvorlagen.");
  assert.ok(resourcesByPosition.every((resources) => resources.size === 6), "Jeder Feldplatz kann jeden Landschaftstyp erhalten.");
  assert.ok(numbersByPosition.every((numbers) => numbers.size === 11), "Jeder Feldplatz kann jede Ertragszahl oder die Wüste erhalten.");
  assert.deepEqual(createBoard(rng(23)), createBoard(rng(23)), "Die eingespeiste Zufallsquelle bleibt reproduzierbar.");
});

test("Landschaften, Zahlen und Häfen bevorzugen weder Mitte noch Rand noch einzelne Küstenplätze", () => {
  const topology = createBoard(rng(19)); const random = rng(918273); const samples = 5000;
  const observed = Array(19).fill(0); const expected = Array(19).fill(0); const variance = Array(19).fill(0);
  const terrain = topology.hexes.map(() => Object.fromEntries([...RESOURCES, "desert"].map((resource) => [resource, 0])));
  const harbors = new Map(topology.edges.filter((edge) => edge.hexes.length === 1).map((edge) => [edge.id, 0]));
  for (let sample = 0; sample < samples; sample++) {
    const board = createBoard(random);
    for (const hex of board.hexes) {
      const probability = hex.resource === "desert" ? 0 : 4 / 18;
      expected[hex.id] += probability; variance[hex.id] += probability * (1 - probability);
      if ([6, 8].includes(hex.number)) observed[hex.id]++;
      terrain[hex.id][hex.resource]++;
    }
    for (const harbor of board.harbors) harbors.set(harbor.edge, harbors.get(harbor.edge) + 1);
  }
  for (const hex of topology.hexes) {
    assert.ok(Math.abs(observed[hex.id] - expected[hex.id]) < 5 * Math.sqrt(variance[hex.id]), `Rote Zahlen bevorzugen Feld ${hex.id}: ${observed[hex.id]} statt ungefähr ${Math.round(expected[hex.id])}.`);
    for (const resource of [...RESOURCES, "desert"]) {
      const probability = topology.hexes.filter((field) => field.resource === resource).length / 19;
      assert.ok(Math.abs(terrain[hex.id][resource] - samples * probability) < 5 * Math.sqrt(samples * probability * (1 - probability)), `${resource} bevorzugt Feld ${hex.id}.`);
    }
  }
  const probability = 9 / harbors.size;
  for (const [edge, count] of harbors) {
    assert.ok(Math.abs(count - samples * probability) < 5 * Math.sqrt(samples * probability * (1 - probability)), `Häfen bevorzugen Küstenkante ${edge}: ${count}.`);
  }
});

test("konstante Zufallsquellen werden unverfälscht genutzt und lösen keine Ersatzvorlagen aus", () => {
  for (const value of [() => 0, (length) => length - 1]) {
    let calls = 0; const random = (length) => { calls++; return value(length); };
    const previous = createBoard(random); const snapshot = structuredClone(previous);
    for (let cycle = 0; cycle < 10; cycle++) {
      calls = 0; const board = createBoard(random);
      assert.ok(calls < 80, "Ein Neuwurf benötigt nur die einzelnen Mischungen, ohne Wiederholungsversuche.");
      assert.deepEqual(board, snapshot, "Gleiche Zufallswerte ergeben dieselbe Verteilung, auch bei einem Neuwurf.");
      assert.notEqual(board, previous); assert.notEqual(board.hexes, previous.hexes);
    }
  }
  const unshuffled = createBoard((length) => length - 1);
  assert.ok(terrainGroups(unshuffled).some((group) => group.length === 4));
  assert.ok(unshuffled.edges.some((edge) => edge.hexes.length === 2 && edge.hexes.every((id) => [6, 8].includes(unshuffled.hexes[id].number))));
});

test("Basisspiel für 2–4 Personen, eindeutige Namen und ein gültiges wählbares Punktziel", () => {
  assert.equal(DEFAULT_TARGET_POINTS, 12);
  assert.equal(acceptedCatanGame(seats).targetPoints, 12);
  for (const n of [8, 10, 12, 15]) assert.equal(fresh(3, n).targetPoints, n);
  for (const n of [0, 7, 16, 10.5, "12", null, NaN]) assert.throws(() => fresh(4, n), /Siegpunkte/);
  assert.throws(() => fresh(1), /2 bis 4/);
  assert.throws(() => acceptedCatanGame([...seats, { id: "p4", name: "Eva" }]), /2 bis 4/);
  assert.throws(() => acceptedCatanGame([{ id: "a", name: "Anna" }, { id: "b", name: " anna " }, { id: "c", name: "Ben" }]), /unterschiedliche/);
});

test("Größenstufen haben zusammenhängende Inseln, eigene Vorräte und getrennte Spielfarben", () => {
  const layouts = [
    { tier: "5-6", count: 6, fields: 29, harbors: 11, bank: 29, deck: 38 },
    { tier: "7-8", count: 8, fields: 43, harbors: 15, bank: 38, deck: 50 },
  ];
  for (const { tier, count, fields, harbors, bank, deck } of layouts) {
    const game = createCatanGame(extendedSeats.slice(0, count), 12, rng(31), seats[0].id, tier);
    assert.equal(game.playerTier, tier);
    assert.equal(game.deck.length, deck);
    assert.deepEqual(game.bank, emptyResources(bank));
    assert.equal(new Set(game.players.map((p) => PLAYER_COLORS[p.color])).size, count);
    assert.equal(new Set(game.players.map((p) => PLAYER_COLOR_NAMES[p.color])).size, count);
    assert.ok(game.players.every((p) => PLAYER_COLOR_NAMES[p.color] && PLAYER_COLORS[p.color]));
    const { board } = game;
    assert.equal(board.hexes.length, fields);
    assert.equal(board.harbors.length, harbors);
    assert.ok(board.harbors.every((h) => board.edges[h.edge].hexes.length === 1));
    assert.equal(new Set(board.harbors.flatMap((h) => [board.edges[h.edge].a, board.edges[h.edge].b])).size, harbors * 2);
    const connected = new Set([0]);
    for (const hexId of connected) for (const edge of board.edges) {
      if (edge.hexes.includes(hexId)) for (const neighbor of edge.hexes) connected.add(neighbor);
    }
    assert.equal(connected.size, fields);
    assert.equal(board.hexes[game.robberHex].resource, "desert");
    assert.ok(board.hexes.every((hex) => hex.resource === "desert" ? hex.number === null : hex.number >= 2 && hex.number <= 12 && hex.number !== 7));
  }
  assert.throws(() => createCatanGame(seats, 12, rng(), seats[0].id, "5-6"), /5 bis 6/);
  assert.throws(() => createCatanGame(extendedSeats, 12, rng(), seats[0].id, "5-6"), /5 bis 6/);
  assert.throws(() => createCatanGame(extendedSeats.slice(0, 6), 12, rng(), seats[0].id, "7-8"), /7 bis 8/);
  assert.throws(() => createCatanGame([...extendedSeats, { id: "p8", name: "Ida" }], 12, rng(), seats[0].id, "7-8"), /7 bis 8/);
});

test("Kartenwechsel in älteren Partien verwendet die gespeicherte Spielerstufe", () => {
  for (const [count, tier] of tiersBySeatCount) {
    const initial = createCatanGame(extendedSeats.slice(0, count), 12, rng(31), seats[0].id, tier);
    delete initial.islandTier;
    if (count <= 4) delete initial.playerTier;
    let game = JSON.parse(JSON.stringify(initial));
    const mapId = game.mapVote.id;
    for (const [index, player] of game.players.entries()) {
      game = applyCatanAction(game, player.id, { type: "map_vote", mapId, accept: count === 8 && index < 4 }, rng(59));
    }
    if (count === 8) {
      const decision = { type: "resolve_map_tie", mapId, accept: false };
      assert.throws(() => applyCatanAction(game, seats[1].id, decision, rng(59)), /nur die Spielleitung/);
      game = applyCatanAction(game, seats[0].id, decision, rng(59));
    }
    assert.deepEqual(game.board, createBoard(rng(59), tier));
    assert.notEqual(game.mapVote.id, mapId);
    assert.deepEqual(game.mapVote.votes, {});
    for (const key of ["id", "players", "bank", "deck", "playerTier"]) assert.deepEqual(game[key], initial[key], key);
  }
});

test("Größere Rohstoffvorräte erlauben entsprechend größere Handelsangebote", () => {
  for (const [count, tier] of tiersBySeatCount) {
    const game = acceptedCatanGame(extendedSeats.slice(0, count), 12, rng(31), seats[0].id, tier);
    game.phase = "main";
    const [seller, buyer] = game.players;
    const amount = catanResourceCardsPerType(tier);
    fund(game, seller.id, { wood: amount });
    fund(game, buyer.id, { ore: 1 });
    const move = { type: "offer_trade", toId: buyer.id, give: { wood: amount }, receive: { ore: 1 } };
    assert.throws(() => act(game, { ...move, give: { wood: amount + 1 } }), new RegExp(`0 und ${amount}`));
    const offered = act(game, move);
    const next = applyCatanAction(offered, buyer.id, { type: "accept_trade", offerId: offered.trade.id });
    assert.equal(next.players[1].resources.wood, amount);
    invariant(next);
  }
});

test("Gründung läuft vorwärts/rückwärts und nur die zweite Siedlung erhält Ressourcen", () => {
  let g = fresh(); const ids = g.players.map((p) => p.id); const order = [];
  for (let i = 0; i < 8; i++) {
    const id = active(g).id; order.push(id); const v = legalSettlements(g, id, true)[0]; const expected = emptyResources();
    for (const hex of g.board.vertices[v].hexes) { const r = g.board.hexes[hex].resource; if (r !== "desert") expected[r]++; }
    const before = { ...active(g).resources };
    g = act(g, { type: "build", building: "settlement", position: v });
    assert.deepEqual(active(g).resources, i < 4 ? before : expected);
    assert.equal(g.phase, "setup_road");
    assert.throws(() => act(g, { type: "build", building: "settlement", position: legalSettlements(g, id, true)[0] }), /Straße/);
    g = act(g, { type: "build", building: "road", position: legalRoads(g, id, v)[0] });
  }
  assert.deepEqual(order, [...ids, ...ids.toReversed()]); assert.equal(active(g).id, ids[0]); assert.equal(g.phase, "roll");
  for (const p of g.players) assert.deepEqual(pieceCounts(g, p.id), { road: 2, settlement: 2, city: 0 }); invariant(g);
});

test("ungültige Bauzüge ändern weder Ressourcen noch Spielstand", () => {
  let g = started(); const snapshot = structuredClone(g);
  assert.throws(() => act(g, { type: "end_turn" }), /Würfle/);
  assert.throws(() => applyCatanAction(g, g.players[1].id, { type: "roll" }), /noch nicht/);
  assert.throws(() => act(g, { type: "build", building: "road", position: -1 }), /Würfle/);
  assert.deepEqual(g, snapshot);
  g.phase = "main"; fund(g, active(g).id, {});
  const v = g.board.vertices.find((v) => v.owner); const e = g.board.edges[v.edges[0]]; const neighbor = e.a === v.id ? e.b : e.a;
  assert.ok(!legalSettlements(g, active(g).id, true).includes(neighbor));
  assert.throws(() => act(g, { type: "build", building: "road", position: legalRoads(g, active(g).id)[0] }), /fehlen/);
  fund(g, active(g).id, { ore: 3, grain: 2 });
  g = act(g, { type: "build", building: "city", position: legalCities(g, active(g).id)[0] });
  assert.deepEqual(pieceCounts(g, active(g).id), { road: 2, settlement: 1, city: 1 }); invariant(g);
});

test("Erträge gelten für alle, Städte produzieren doppelt und der Räuber sperrt sein Feld", () => {
  let g = fresh(); g.phase = "roll"; g.turn = 1;
  const hex = g.board.hexes.find((h) => h.number === 6); const [a, b] = g.players;
  Object.assign(g.board.vertices[hex.vertices[0]], { owner: a.id, building: "city" });
  Object.assign(g.board.vertices[hex.vertices[2]], { owner: b.id, building: "settlement" });
  let produced = act(g, { type: "roll" }, () => 2);
  assert.equal(produced.players[0].resources[hex.resource], 2); assert.equal(produced.players[1].resources[hex.resource], 1); invariant(produced);
  g.robberHex = hex.id; produced = act(g, { type: "roll" }, () => 2);
  assert.equal(produced.players[0].resources[hex.resource], 0); assert.equal(produced.players[1].resources[hex.resource], 0);
});

test("Bankknappheit blockiert mehrere Empfänger, ein einzelner bekommt den Rest", () => {
  let g = fresh(); g.phase = "roll"; g.turn = 1;
  const hex = g.board.hexes.find((h) => h.number === 6); const r = hex.resource;
  Object.assign(g.board.vertices[hex.vertices[0]], { owner: g.players[0].id, building: "city" });
  Object.assign(g.board.vertices[hex.vertices[2]], { owner: g.players[1].id, building: "settlement" });
  fund(g, g.players[3].id, { [r]: 18 });
  const none = act(g, { type: "roll" }, () => 2); assert.equal(none.players[0].resources[r], 0); assert.equal(none.players[1].resources[r], 0); invariant(none);
  Object.assign(g.board.vertices[hex.vertices[2]], { owner: null, building: null });
  const rest = act(g, { type: "roll" }, () => 2); assert.equal(rest.players[0].resources[r], 1); assert.equal(rest.bank[r], 0); invariant(rest);
});

test("7: alle werfen korrekt ab, danach muss der Räuber ziehen und eine zufällige Karte stehlen", () => {
  let g = started(); const [a, b] = g.players;
  fund(g, a.id, { wood: 9 }); fund(g, b.id, { brick: 8 });
  let die = 0; g = act(g, { type: "roll" }, () => die++ ? 3 : 2);
  assert.equal(g.phase, "discard"); assert.equal(g.discards[a.id], 4); assert.equal(g.discards[b.id], 4);
  assert.throws(() => act(g, { type: "move_robber", hex: 1 }), /gerade nicht/);
  assert.throws(() => applyCatanAction(g, a.id, { type: "discard", resources: { wood: 3 } }), /genau 4/);
  g = applyCatanAction(g, b.id, { type: "discard", resources: { brick: 4 } }); assert.equal(g.phase, "discard");
  g = applyCatanAction(g, a.id, { type: "discard", resources: { wood: 4 } }); assert.equal(g.phase, "robber");
  assert.throws(() => act(g, { type: "move_robber", hex: g.robberHex }), /anderes/);
  assert.ok(g.players.every((player) => player.robberMoves === 0 && player.timesRobbed === 0));
  const hex = g.board.hexes.find((h) => h.id !== g.robberHex && h.vertices.some((id) => g.board.vertices[id].owner === b.id));
  g = act(g, { type: "move_robber", hex: hex.id }); assert.ok(g.victims.includes(b.id));
  assert.throws(() => act(g, { type: "steal", victimId: a.id }), /Person/);
  assert.equal(active(g).robberMoves, 1);
  assert.ok(g.players.every((player) => player.timesRobbed === 0));
  g = act(g, { type: "steal", victimId: b.id }, () => 0);
  assert.deepEqual(g.players.map((player) => player.timesRobbed), [0, 1, 0, 0]);
  assert.equal(g.phase, "main"); assert.equal(g.players.find((p) => p.id === a.id).resources.brick, 1); assert.equal(g.players.find((p) => p.id === b.id).resources.brick, 3); invariant(g);
});

test("Die Räuberstatistik bleibt nach dem Speichern erhalten und wird erst am Ende sichtbar", () => {
  let g = fresh(3); g.phase = "roll"; g.turn = 1;
  const [actor, first, second] = g.players;
  const target = g.board.hexes.find((hex) => hex.id !== g.robberHex);
  for (const [index, player] of [first, second].entries()) {
    Object.assign(g.board.vertices[target.vertices[index * 2]], { owner: player.id, building: "settlement" });
    fund(g, player.id, { ore: 2 });
  }
  card(g, "knight");
  g = act(g, { type: "play_development", cardId: "knight" });
  assert.equal(active(g).robberMoves, 0);
  const empty = g.board.hexes.find((h) => h.id !== g.robberHex && h.vertices.every((id) => !g.board.vertices[id].owner));
  g = act(g, { type: "move_robber", hex: empty.id });
  assert.equal(active(g).robberMoves, 1);
  assert.equal(g.phase, "roll");
  let die = 0;
  g = act(JSON.parse(JSON.stringify(g)), { type: "roll" }, () => die++ ? 3 : 2);
  g = act(g, { type: "move_robber", hex: target.id });
  assert.deepEqual(g.victims, [first.id, second.id]);
  g = act(g, { type: "steal", victimId: second.id });
  assert.throws(() => act(g, { type: "steal", victimId: second.id }), /Person/);
  const stats = (game) => game.players.map((player) => [player.robberMoves, player.timesRobbed]);
  const expected = [[2, 0], [0, 0], [0, 1]];
  assert.deepEqual(stats(g), expected);
  for (const viewer of [actor.id, second.id, null]) {
    assert.doesNotMatch(JSON.stringify(catanView(g, viewer)), /robberMoves|timesRobbed/);
  }
  const finished = JSON.parse(JSON.stringify({ ...g, phase: "finished", winner: actor.id, log: [], notifications: [] }));
  for (const viewer of [actor.id, second.id, null]) {
    const view = catanView(finished, viewer);
    assert.deepEqual(stats(view), expected);
    assert.ok(view.players.every((player) => !("resources" in player) && !("development" in player)));
    assert.equal(view.me?.id ?? null, viewer);
  }
  delete finished.players[1].timesRobbed;
  assert.doesNotMatch(JSON.stringify(catanView(finished, actor.id)), /robberMoves|timesRobbed/);
});

test("Alte Spielstände beginnen keine lückenhafte Räuberstatistik mitten in der Partie", () => {
  let g = started(2);
  for (const player of g.players) { delete player.robberMoves; delete player.timesRobbed; }
  const victim = g.players[1];
  fund(g, victim.id, { wood: 1 });
  const target = g.board.hexes.find((h) => h.id !== g.robberHex && h.vertices.some((id) => g.board.vertices[id].owner === victim.id));
  let die = 0;
  g = act(g, { type: "roll" }, () => die++ ? 3 : 2);
  g = act(g, { type: "move_robber", hex: target.id });
  g = act(g, { type: "steal", victimId: victim.id });
  assert.equal(resourceCount(g.players[1].resources), 0);
  assert.ok(g.players.every((player) => player.robberMoves === undefined && player.timesRobbed === undefined));
  assert.doesNotMatch(JSON.stringify(catanView({ ...g, phase: "finished", winner: active(g).id }, victim.id)), /robberMoves|timesRobbed/);
});

test("Bank und Häfen erlauben 4:1, 3:1 und passende 2:1-Tausche", () => {
  let g = fresh(); g.phase = "main"; g.turn = 1; const p = active(g);
  assert.equal(tradeRatio(g, p.id, "wood"), 4);
  const general = g.board.harbors.find((h) => h.resource === "any"); const specific = g.board.harbors.find((h) => h.resource === "wood");
  Object.assign(g.board.vertices[g.board.edges[general.edge].a], { owner: p.id, building: "settlement" }); assert.equal(tradeRatio(g, p.id, "wood"), 3);
  Object.assign(g.board.vertices[g.board.edges[specific.edge].a], { owner: p.id, building: "settlement" }); assert.equal(tradeRatio(g, p.id, "wood"), 2);
  assert.equal(tradeRatio(g, p.id, "ore"), 3);
  fund(g, p.id, { wood: 2 }); g = act(g, { type: "bank_trade", give: "wood", receive: "ore" });
  assert.equal(active(g).resources.wood, 0); assert.equal(active(g).resources.ore, 1); invariant(g);
  assert.throws(() => act(g, { type: "bank_trade", give: "ore", receive: "ore" }), /unterschiedliche/);
});

const cheat = { type: "cheat", resources: { wood: 2, grain: 1 } };

test("Das Mogellimit gilt für die gesamte Auswahl und zählt nur Rohstoffkarten auf der Hand", () => {
  const game = started();
  card(game, "knight"); card(game, "victory");
  for (const [hand, limit] of [[0, 1], [1, 1], [2, 1], [3, 1], [4, 2], [5, 2], [6, 3], [24, 3]]) {
    const player = active(game);
    fund(game, player.id, { ore: Math.floor(hand / 2), wool: Math.ceil(hand / 2) });
    assert.equal(cheatCardLimit(player.resources), limit, `${hand} Rohstoffkarten`);
    for (const resources of [{ wood: limit + 1 }, { wood: limit, grain: 1 }]) {
      assert.throws(() => act(game, { type: "cheat", resources }), /Mogeln/);
    }
    const pending = act(game, { type: "cheat", resources: { wood: limit } });
    const { expiresAt } = pending.pendingCheat;
    assert.deepEqual(settleCatanCheat(pending, expiresAt - 1).players, game.players);
    const settled = settleCatanCheat(pending, expiresAt);
    assert.equal(active(settled).resources.wood, limit);
    assert.equal(resourceCount(active(settled).resources), hand + limit);
    assert.deepEqual(active(settled).development, player.development);
    invariant(settled);
  }
});

test("Mogeln vor und nach dem Würfeln zeigt nur den Status und bucht nach zehn Sekunden genau einmal", () => {
  const before = started();
  fund(before, active(before).id, { wool: 3, ore: 3 });
  for (const game of [before, act(before, { type: "roll" }, () => 0)]) {
    const player = active(game);
    const pending = applyCatanAction(game, player.id, cheat, rng(), 1000);
    const { id, expiresAt } = pending.pendingCheat;
    assert.ok(Number.isInteger(id));
    assert.equal(expiresAt, 11000);
    assert.deepEqual(pending.pendingCheat.resources, { ...emptyResources(), ...cheat.resources });
    assert.deepEqual(pending.players, game.players);
    assert.deepEqual(pending.bank, game.bank);
    for (const viewer of [player.id, game.players[1].id, null]) {
      const view = catanView(pending, viewer);
      assert.deepEqual(view.pendingCheat, { id, playerId: player.id, expiresAt });
      assert.equal(view.log.at(-1).text, `${player.name} hat gemogelt.`);
      assert.deepEqual(view.log.at(-1).status, { playerId: player.id, turn: game.turn, phase: game.phase, text: "Hat gemogelt." });
      assert.deepEqual(view.notifications, catanView(game, viewer).notifications);
    }
    const snapshot = structuredClone(pending);
    assert.deepEqual(settleCatanCheat(pending, expiresAt - 1), snapshot);
    const next = settleCatanCheat(pending, expiresAt);
    assert.deepEqual(pending, snapshot);
    assert.ok(!next.pendingCheat);
    assert.ok(!next.cheatPenalty);
    assert.equal(next.log.at(-1).status, undefined);
    assert.deepEqual(active(next).resources, { ...player.resources, wood: player.resources.wood + 2, grain: player.resources.grain + 1 });
    assert.deepEqual(next.bank, { ...game.bank, wood: game.bank.wood - 2, grain: game.bank.grain - 1 });
    assert.deepEqual(next.players.slice(1), game.players.slice(1));
    for (const key of ["currentPlayer", "turn", "phase", "dice"]) assert.deepEqual(next[key], game[key], key);
    const settled = structuredClone(next);
    assert.deepEqual(settleCatanCheat(next, expiresAt + 1), settled);
    invariant(next);
  }
});

test("Mitspieler und lokaler Einspruch verhindern die Gutschrift und zeigen allen die versuchten Rohstoffe", () => {
  const game = started();
  const player = active(game);
  fund(game, player.id, { wool: 3, ore: 3 });
  const pending = applyCatanAction(game, player.id, cheat, rng(), 1000);
  const { id, expiresAt } = pending.pendingCheat;
  const action = { type: "catch_cheat", attemptId: id };
  for (const actor of [game.players[1].id, game.players[2].id, null]) {
    const caught = actor === null
      ? catchCatanCheat(pending, id, null, expiresAt - 1)
      : applyCatanAction(pending, actor, action, rng(), expiresAt - 1);
    assert.ok(!caught.pendingCheat);
    assert.deepEqual(caught.cheatPenalty, { attemptId: id, playerId: player.id, count: 6 });
    assert.deepEqual(caught.players, game.players);
    assert.deepEqual(caught.bank, game.bank);
    assert.equal(caught.currentPlayer, game.currentPlayer);
    assert.equal(caught.phase, game.phase);
    for (const viewer of [...game.players.map((p) => p.id), null]) {
      const view = catanView(caught, viewer);
      assert.ok(!view.pendingCheat);
      const notices = view.notifications.filter((notice) => notice.kind === "cheat_caught");
      assert.equal(notices.length, 1);
      const [notice] = notices;
      assert.equal(notice.actionId, id);
      assert.equal(notice.playerId, null);
      assert.ok(notice.title);
      assert.equal(notice.message, `${player.name} wollte 2 Holz und 1 Getreide nehmen und muss jetzt 6 eigene Karten abgeben.`);
      assert.equal(notice.resources, undefined);
    }
    const snapshot = structuredClone(caught);
    assert.throws(() => applyCatanAction(caught, game.players[3].id, action, rng(), expiresAt - 1), /vorbei/);
    assert.deepEqual(settleCatanCheat(caught, expiresAt), snapshot);
    assert.throws(() => act(caught, { type: "roll" }), /Strafe/);
    const paid = act(caught, { type: "pay_cheat_penalty", attemptId: id, resources: player.resources });
    assert.deepEqual(active(paid).resources, emptyResources());
    assert.equal(act(paid, { type: "roll" }, () => 0).phase, "main");
    invariant(paid);
  }
});

test("Nur der Ertappte wählt genau die doppelte Kartenzahl aus seiner Hand und erhält einen privaten Beleg", () => {
  const game = act(started(), { type: "roll" }, () => 0);
  const [player, other] = game.players;
  fund(game, player.id, { brick: 3, wool: 2, ore: 1 });
  const offered = act(game, { type: "offer_trade", toId: other.id, give: { wool: 2 }, receive: {} });
  assert.equal(localActorId(offered), other.id);
  const pending = act(offered, { type: "cheat", resources: { wood: 1, grain: 1 } });
  const attemptId = pending.pendingCheat.id;
  const pay = { type: "pay_cheat_penalty", attemptId, resources: { brick: 1, wool: 2, ore: 1 } };
  assert.throws(() => act(pending, pay), /Sekunden/);
  const caught = applyCatanAction(pending, other.id, { type: "catch_cheat", attemptId });
  assert.deepEqual(caught.cheatPenalty, { attemptId, playerId: player.id, count: 4 });
  assert.equal(localActorId(caught), player.id);
  const snapshot = structuredClone(caught);
  assert.throws(() => applyCatanAction(caught, other.id, pay), /Strafe/);
  assert.throws(() => act(caught, { ...pay, attemptId: attemptId + 1 }), /nicht mehr offen/);
  assert.throws(() => act(caught, { type: "end_turn" }), /Strafe/);
  assert.throws(() => act(caught, cheat), /Strafe/);
  for (const resources of [{}, { brick: 3 }, { brick: 3, wool: 2 }, { brick: 4 }, { ore: -1, brick: 3, wool: 2 }]) {
    assert.throws(() => act(caught, { ...pay, resources }), JSON.stringify(resources));
  }
  const paid = act(caught, pay);
  assert.deepEqual(caught, snapshot);
  assert.ok(!paid.cheatPenalty);
  assert.equal(paid.trade, null, "Die angebotene Wolle wurde als Strafe abgegeben.");
  assert.equal(paid.phase, game.phase);
  assert.deepEqual(active(paid).resources, { ...emptyResources(), brick: 2 });
  assert.deepEqual(paid.players.slice(1), game.players.slice(1));
  assert.deepEqual(paid.bank, { ...game.bank, brick: game.bank.brick + 1, wool: game.bank.wool + 2, ore: game.bank.ore + 1 });
  for (const viewer of [player.id, other.id, null]) {
    const receipts = catanView(paid, viewer).notifications.filter((n) => n.id > caught.sequence && n.kind === "resources");
    assert.equal(receipts.length, viewer === player.id ? 1 : 0);
    if (viewer === player.id) {
      assert.equal(receipts[0].tone, "loss");
      assert.deepEqual(receipts[0].resources, { ...emptyResources(), ...pay.resources });
    }
  }
  assert.throws(() => act(paid, pay), /nicht mehr offen/);
  assert.equal(active(act(paid, { type: "end_turn" })).id, other.id);
  invariant(paid);
});

test("Bei weniger als zwei Rohstoffkarten kostet ein aufgedeckter Versuch höchstens die vorhandene Hand", () => {
  for (const hand of [0, 1, 2]) {
    const game = started();
    const [player, other] = game.players;
    fund(game, player.id, { ore: hand });
    card(game, "knight");
    const pending = act(game, { type: "cheat", resources: { wood: 1 } });
    const attemptId = pending.pendingCheat.id;
    const caught = applyCatanAction(pending, other.id, { type: "catch_cheat", attemptId });
    assert.deepEqual(caught.players, game.players);
    assert.equal(caught.cheatPenalty?.count ?? 0, hand);
    if (hand === 0) assert.ok(!caught.cheatPenalty);
    const paid = hand ? act(caught, { type: "pay_cheat_penalty", attemptId, resources: { ore: hand } }) : caught;
    assert.deepEqual(active(paid).resources, emptyResources());
    assert.deepEqual(active(paid).development, player.development);
    assert.equal(act(paid, { type: "roll" }, () => 0).phase, "main");
    invariant(paid);
  }
});

test("Bei einer 7 bleiben die regulären Abgaben nach der Mogelstrafe erfüllbar", () => {
  const game = started();
  const [player, other] = game.players;
  fund(game, player.id, { wool: 8 });
  fund(game, other.id, { ore: 8 });
  let die = 0;
  const rolled = act(game, { type: "roll" }, () => die++ ? 3 : 2);
  assert.deepEqual(rolled.discards, { [player.id]: 4, [other.id]: 4 });
  const pending = act(rolled, cheat);
  const attemptId = pending.pendingCheat.id;
  const caught = applyCatanAction(pending, other.id, { type: "catch_cheat", attemptId });
  const discard = { type: "discard", resources: { ore: 4 } };
  assert.equal(requiredDiscard(catanView(caught, player.id)), 6);
  assert.equal(requiredDiscard(catanView(caught, other.id)), 0);
  assert.equal(requiredDiscard(catanView(caught, null)), 0);
  assert.throws(() => applyCatanAction(caught, other.id, discard), /Strafe/);
  const paid = act(caught, { type: "pay_cheat_penalty", attemptId, resources: { wool: 6 } });
  assert.equal(paid.phase, "discard");
  assert.deepEqual(paid.discards, { [player.id]: 2, [other.id]: 4 });
  assert.equal(requiredDiscard(catanView(paid, player.id)), 2);
  assert.equal(requiredDiscard(catanView(paid, other.id)), 4);
  const discarded = act(paid, { type: "discard", resources: { wool: 2 } });
  const ready = applyCatanAction(discarded, other.id, discard);
  assert.equal(ready.phase, "robber");
  invariant(ready);
});

test("Nur Mitspieler dürfen den aktuellen Mogelversuch vor Ablauf der Frist aufdecken", () => {
  const game = started();
  const [player, other] = game.players;
  fund(game, player.id, { ore: 12 });
  const pending = applyCatanAction(game, player.id, cheat, rng(), 1000);
  const { id, expiresAt } = pending.pendingCheat;
  const action = { type: "catch_cheat", attemptId: id };
  const snapshot = structuredClone(pending);
  for (const actor of [player.id, "unbekannt", null]) {
    assert.throws(() => applyCatanAction(pending, actor, action, rng(), 2000), /Mitspiel|Teil dieser Partie/);
  }
  for (const attemptId of [undefined, String(id), id + 1]) {
    assert.throws(() => applyCatanAction(pending, other.id, { ...action, attemptId }, rng(), 2000), /vorbei/);
  }
  assert.throws(() => applyCatanAction(pending, other.id, action, rng(), expiresAt), /vorbei/);
  assert.throws(() => catchCatanCheat(pending, id, null, expiresAt), /vorbei/);
  assert.deepEqual(pending, snapshot);

  const caught = applyCatanAction(pending, other.id, action, rng(), 2000);
  const paid = act(caught, { type: "pay_cheat_penalty", attemptId: id, resources: { ore: 6 } });
  const retry = applyCatanAction(paid, player.id, cheat, rng(), 3000);
  assert.notEqual(retry.pendingCheat.id, id);
  assert.throws(() => applyCatanAction(retry, other.id, action, rng(), 4000), /vorbei/);
});

test("Während der Einspruchsfrist sind auch weitere Mogelversuche, Zugende und fremde Handelsangebote gesperrt", () => {
  const game = act(started(), { type: "roll" }, () => 0);
  const [player, other] = game.players;
  fund(game, player.id, { wool: 3, ore: 3 });
  fund(game, other.id, { ore: 1 });
  const offer = { type: "offer_trade", toId: player.id, give: { ore: 1 }, receive: {} };
  assert.ok(applyCatanAction(game, other.id, offer).trade);
  const pending = applyCatanAction(game, player.id, cheat, rng(), 1000);
  const snapshot = structuredClone(pending);
  for (const [actor, action] of [[player.id, cheat], [player.id, { type: "end_turn" }], [other.id, offer]]) {
    assert.throws(() => applyCatanAction(pending, actor, action, rng(), 10999), /Sekunden/);
  }
  assert.deepEqual(pending, snapshot);
  const settled = settleCatanCheat(pending, 11000);
  assert.equal(active(act(settled, { type: "end_turn" })).id, other.id);
});

test("Cheat lehnt fremde Züge, ungültige Mengen und fehlende Bankkarten ohne Teilbuchung ab", () => {
  const game = fresh(); game.phase = "main"; game.turn = 1;
  fund(game, active(game).id, { wool: 3, ore: 3 });
  fund(game, game.players[1].id, { wood: game.bank.wood - 1 });
  const snapshot = structuredClone(game);
  const action = { type: "cheat", resources: { grain: 1 } };
  assert.throws(() => applyCatanAction(game, game.players[1].id, action), /am Zug/);
  assert.throws(() => act(createCatanGame(seats), action), /über die Karte/);
  assert.throws(() => act({ ...game, phase: "finished" }, action), /beendet/);
  assert.throws(() => act(game, cheat), /Bank/);
  for (const resources of [{}, { wood: 0 }, { gold: 1 }, { wood: -1 }, { wood: 0.5 }, { wood: "1" }]) {
    assert.throws(() => act(game, { type: "cheat", resources }), JSON.stringify(resources));
  }
  assert.deepEqual(game, snapshot);
});

test("Auch nach maximaler Entnahme bleiben alle Startrohstoffe für die Gründung verfügbar", () => {
  let game = fresh();
  fund(game, active(game).id, { wood: 6 });
  assert.throws(() => act(game, { type: "cheat", resources: { wood: 2 } }), /Bank/);
  while (game.phase.startsWith("setup")) {
    const available = cheatResourceLimits(catanView(game, active(game).id));
    for (const resource of RESOURCES) {
      let remaining = available[resource];
      while (remaining > 0) {
        const amount = Math.min(remaining, cheatCardLimit(active(game).resources));
        const pending = act(game, { type: "cheat", resources: { [resource]: amount } });
        game = settleCatanCheat(pending, pending.pendingCheat.expiresAt);
        remaining -= amount;
      }
    }
    const road = game.phase === "setup_road";
    const positions = road ? legalRoads(game, active(game).id, game.setupVertex) : legalSettlements(game, active(game).id, true);
    game = act(game, { type: "build", building: road ? "road" : "settlement", position: positions[0] });
  }
  assert.equal(game.phase, "roll");
  invariant(game);
});

test("Spielerhandel schließt die Person am Zug ein und kann gekontert werden", () => {
  let g = fresh(); g.phase = "main"; g.turn = 1; const [a, b, c] = g.players;
  fund(g, a.id, { wood: 3 }); fund(g, b.id, { ore: 2 });
  assert.throws(() => applyCatanAction(g, b.id, { type: "offer_trade", toId: c.id, give: { ore: 1 }, receive: { wood: 1 } }), /am Zug/);
  assert.throws(() => act(g, { type: "offer_trade", toId: b.id, give: { wood: 1 }, receive: { wood: 1 } }), /Gleiche/);
  g = act(g, { type: "offer_trade", toId: b.id, give: { wood: 1 }, receive: { ore: 1 } });
  assert.equal(localActorId(g), b.id); const oldId = g.trade.id;
  assert.throws(() => applyCatanAction(g, c.id, { type: "accept_trade", offerId: oldId }), /verfügbar/);
  g = applyCatanAction(g, b.id, { type: "offer_trade", toId: a.id, give: { ore: 1 }, receive: { wood: 2 } });
  assert.throws(() => applyCatanAction(g, b.id, { type: "accept_trade", offerId: oldId }), /verfügbar/);
  g = act(g, { type: "accept_trade", offerId: g.trade.id });
  assert.equal(g.trade, null); assert.equal(active(g).resources.wood, 1); assert.equal(active(g).resources.ore, 1); invariant(g);
});

test("Spielerhandel überträgt angebotene und angefragte Geschenke erst nach Annahme", () => {
  for (const isRequest of [false, true]) {
    const game = fresh(); game.phase = "main"; game.turn = 1;
    const [from, to] = game.players;
    const giver = isRequest ? to : from;
    const receiver = isRequest ? from : to;
    fund(game, giver.id, { wood: 3 });
    const action = { type: "offer_trade", toId: to.id, give: isRequest ? {} : { wood: 2 }, receive: isRequest ? { wood: 2 } : {} };
    const offer = act(game, action);
    assert.deepEqual(offer.players, game.players);
    assert.equal(localActorId(offer), to.id);
    const accept = { type: "accept_trade", offerId: offer.trade.id };
    const decline = { type: "cancel_trade", offerId: offer.trade.id };
    const declined = applyCatanAction(offer, to.id, decline);
    assert.equal(declined.trade, null);
    assert.deepEqual(declined.players, game.players);

    const accepted = applyCatanAction(offer, to.id, accept);
    assert.equal(accepted.trade, null);
    assert.equal(localActorId(accepted), from.id);
    assert.equal(accepted.players.find((p) => p.id === giver.id).resources.wood, 1);
    assert.equal(accepted.players.find((p) => p.id === receiver.id).resources.wood, 2);
    assert.deepEqual(accepted.players.slice(2), game.players.slice(2));
    assert.deepEqual(accepted.bank, game.bank);
    assert.equal(accepted.log.at(-1).text, `${giver.name} schenkt ${receiver.name} Rohstoffe.`);
    assert.deepEqual(accepted.notifications.map(({ playerId, tone, title, resources }) => [playerId, tone, title, resources.wood]).sort(), [
      [giver.id, "loss", "Geschenk", 2], [receiver.id, "gain", "Geschenk", 2],
    ].sort());
    assert.throws(() => applyCatanAction(accepted, to.id, accept), /verfügbar/);
    invariant(accepted);

    if (isRequest) {
      const unaffordable = act(game, { ...action, receive: { wood: 4 } });
      assert.throws(() => applyCatanAction(unaffordable, to.id, { ...accept, offerId: unaffordable.trade.id }), /fehlen/);
      assert.deepEqual(unaffordable.players, game.players);
    } else {
      assert.throws(() => act(game, { ...action, give: { wood: 4 } }), /besitzt/);
    }
  }
});

test("Angebote an alle erlauben jedem Empfänger genau einen gemeinsamen Tausch", () => {
  for (const count of [2, 3, 4]) for (let recipient = 1; recipient < count; recipient++) {
    const before = fresh(count); before.phase = "main"; before.turn = 1;
    const [from] = before.players; fund(before, from.id, { wood: 2 });
    for (const player of before.players.slice(1)) fund(before, player.id, { ore: 2 });
    const offered = act(before, { type: "offer_trade", toId: null, give: { wood: 1 }, receive: { ore: 1 } });
    assert.equal(offered.trade.toId, null); assert.deepEqual(offered.players, before.players);
    assert.equal(isTradeRecipient(offered.trade, from.id), false);
    assert.ok(offered.players.slice(1).every((p) => isTradeRecipient(offered.trade, p.id)));
    assert.throws(() => act(offered, { type: "accept_trade", offerId: offered.trade.id }), /verfügbar/);
    const accepted = applyCatanAction(offered, before.players[recipient].id, { type: "accept_trade", offerId: offered.trade.id });
    assert.equal(accepted.trade, null);
    assert.deepEqual(accepted.players[0].resources, { ...emptyResources(), wood: 1, ore: 1 });
    assert.deepEqual(accepted.players[recipient].resources, { ...emptyResources(), wood: 1, ore: 1 });
    for (const player of accepted.players.slice(1).filter((p) => p.id !== before.players[recipient].id)) {
      assert.deepEqual(player.resources, before.players.find((p) => p.id === player.id).resources);
      assert.throws(() => applyCatanAction(accepted, player.id, { type: "accept_trade", offerId: offered.trade.id }), /verfügbar/);
    }
    invariant(accepted);
  }
});

test("Ablehnen eines Angebots an alle lässt die anderen antworten und gibt das Gerät weiter", () => {
  let game = fresh(); game.phase = "main"; game.turn = 1;
  const [a, b, c, d] = game.players; fund(game, a.id, { wood: 2 }); fund(game, c.id, { ore: 1 });
  game = act(game, { type: "offer_trade", toId: null, give: { wood: 1 }, receive: { ore: 1 } });
  const offerId = game.trade.id; const resources = game.players.map((p) => p.resources);
  assert.equal(localActorId(game), b.id);
  assert.throws(() => applyCatanAction(game, b.id, { type: "accept_trade", offerId }), /Rohstoffe/);
  game = applyCatanAction(game, b.id, { type: "cancel_trade", offerId });
  assert.equal(game.trade.id, offerId); assert.equal(localActorId(game), c.id);
  assert.equal(isTradeRecipient(game.trade, b.id), false); assert.equal(isTradeRecipient(game.trade, d.id), true);
  assert.throws(() => applyCatanAction(game, b.id, { type: "accept_trade", offerId }), /verfügbar/);
  assert.throws(() => applyCatanAction(game, b.id, { type: "cancel_trade", offerId }), /schließen/);
  assert.throws(() => applyCatanAction(game, b.id, { type: "offer_trade", toId: a.id, give: { ore: 1 }, receive: { wood: 1 } }), /laufende/);
  const accepted = applyCatanAction(game, c.id, { type: "accept_trade", offerId });
  assert.equal(accepted.trade, null); assert.equal(localActorId(accepted), a.id); invariant(accepted);
  game = applyCatanAction(game, c.id, { type: "cancel_trade", offerId }); assert.equal(localActorId(game), d.id);
  game = applyCatanAction(game, d.id, { type: "cancel_trade", offerId });
  assert.equal(game.trade, null); assert.equal(localActorId(game), a.id);
  assert.deepEqual(game.players.map((p) => p.resources), resources); invariant(game);
});

test("Angebote an alle halten Zugregeln und Rohstoffprüfung ein und können zurückgezogen oder gekontert werden", () => {
  const game = fresh(); game.phase = "main"; game.turn = 1;
  const [a, b] = game.players; fund(game, a.id, { wood: 3 }); fund(game, b.id, { ore: 2 });
  const action = { type: "offer_trade", toId: null, give: { wood: 1 }, receive: { ore: 1 } };
  assert.throws(() => applyCatanAction(game, b.id, { ...action, give: { ore: 1 }, receive: { wood: 1 } }), /am Zug/);
  assert.throws(() => act({ ...game, phase: "roll" }, action), /Würfle/);
  assert.throws(() => act(game, { ...action, give: { wood: 4 } }), /besitzt/);
  assert.throws(() => act(game, { ...action, give: {}, receive: {} }), /mindestens einen Rohstoff/);
  assert.throws(() => act(game, { ...action, receive: { wood: 1 } }), /Gleiche/);
  const offered = act(game, action); const offerId = offered.trade.id;
  assert.equal(act(offered, { type: "cancel_trade", offerId }).trade, null);
  const changed = act(offered, { ...action, give: { wood: 2 } });
  assert.notEqual(changed.trade.id, offerId);
  assert.throws(() => applyCatanAction(changed, b.id, { type: "accept_trade", offerId }), /verfügbar/);
  const counter = applyCatanAction(offered, b.id, { type: "offer_trade", toId: a.id, give: { ore: 1 }, receive: { wood: 2 } });
  assert.equal(localActorId(counter), a.id); assert.equal(counter.trade.toId, a.id);
  const accepted = act(counter, { type: "accept_trade", offerId: counter.trade.id });
  assert.equal(accepted.trade, null); assert.equal(accepted.players[0].resources.wood, 1); invariant(accepted);
});

test("Entwicklungskarten: nicht neu, höchstens eine; Ritter vor dem Würfeln kehrt zum Würfeln zurück", () => {
  let g = started(); const id = active(g).id; card(g, "knight"); card(g, "monopoly");
  g = act(g, { type: "play_development", cardId: "knight" }); assert.equal(g.phase, "robber");
  const hex = g.board.hexes.find((h) => h.id !== g.robberHex && !h.vertices.some((id) => g.board.vertices[id].owner));
  g = act(g, { type: "move_robber", hex: hex.id }); assert.equal(g.phase, "roll");
  assert.throws(() => act(g, { type: "play_development", cardId: "monopoly", resource: "wood" }), /nur eine/);
  assert.equal(g.players.find((p) => p.id === id).knights, 1);
  g = act(g, { type: "roll" }, () => 0); g.playedDevelopment = false;
  fund(g, id, COSTS.development); g.deck.push("knight");
  g = act(g, { type: "buy_development" }); const bought = active(g).development.at(-1);
  assert.throws(() => act(g, { type: "play_development", cardId: bought.id }), /Neu gekaufte/);
});

test("Erfindung, Monopol und Straßenbau beachten Bank, Straße und Phasen", () => {
  let g = started(); g.phase = "main"; card(g, "plenty");
  g = act(g, { type: "play_development", cardId: "plenty", resources: { wood: 2 } }); invariant(g);
  assert.equal(g.phase, "main");
  g.playedDevelopment = false; card(g, "monopoly"); fund(g, g.players[1].id, { ore: 3 });
  g = act(g, { type: "play_development", cardId: "monopoly", resource: "ore" });
  assert.equal(g.players[1].resources.ore, 0); assert.ok(active(g).resources.ore >= 3); invariant(g);
  g.playedDevelopment = false; card(g, "road_building"); const hand = structuredClone(active(g).resources);
  g = act(g, { type: "play_development", cardId: "road_building" }); assert.equal(g.phase, "free_roads");
  assert.throws(() => act(g, { type: "end_turn" }), /Würfle/);
  for (let i = 0; i < 2; i++) g = act(g, { type: "build", building: "road", position: legalRoads(g, active(g).id)[0] });
  assert.equal(g.phase, "main"); assert.deepEqual(active(g).resources, hand); invariant(g);
});

test("Längste Straße zählt Kanten einmal, keine Verzweigungen zusammen, fremde Gebäude unterbrechen", () => {
  function graph(edges) {
    const vertices = Array.from({ length: 10 }, (_, id) => ({ id, owner: null, edges: [] }));
    const links = edges.map(([a, b], id) => { vertices[a].edges.push(id); vertices[b].edges.push(id); return { id, a, b, owner: "a" }; });
    return { vertices, edges: links, hexes: [], harbors: [] };
  }
  const fork = graph([[0, 1], [1, 2], [2, 3], [3, 4], [2, 5], [5, 6]]); assert.equal(longestRoadLength(fork, "a"), 4);
  const loop = graph([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 6]]); assert.equal(longestRoadLength(loop, "a"), 7);
  const line = graph([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]); line.vertices[3].owner = "b"; assert.equal(longestRoadLength(line, "a"), 3);
});

test("Siegpunkte bleiben verdeckt; Sieg nur im eigenen Zug, auch durch frisch gekaufte Karte", () => {
  let g = fresh(3, 8); g.phase = "main"; g.turn = 1;
  const [a, b] = g.players;
  for (const v of g.board.vertices.slice(0, 3)) Object.assign(v, { owner: a.id, building: "city" });
  a.development.push({ id: "secret-point", type: "victory", boughtOnTurn: 0 });
  g.deck = ["victory"]; fund(g, a.id, COSTS.development);
  const hidden = catanView(g, b.id); assert.equal(hidden.players.find((p) => p.id === a.id).points, 6);
  assert.ok(!JSON.stringify(hidden).includes("secret-point")); assert.equal(hidden.deck, undefined); assert.equal(hidden.players[0].resources, undefined);
  g = act(g, { type: "buy_development" }); assert.equal(g.winner, a.id); assert.equal(g.phase, "finished");
  assert.equal(catanView(g, b.id).players.find((p) => p.id === a.id).points, 8);
  assert.throws(() => act(g, { type: "roll" }), /beendet/);
  g = fresh(3, 8); g.phase = "main"; g.turn = 1;
  for (const v of g.board.vertices.slice(0, 4)) Object.assign(v, { owner: g.players[1].id, building: "city" });
  assert.equal(g.winner, null); g = act(g, { type: "end_turn" }); assert.equal(g.winner, g.players[1].id);
});

test("untrusted actions cannot create resources or reveal seat credentials", () => {
  let g = fresh(); g.phase = "main"; g.turn = 1;
  for (const value of [-1, .5, Infinity, "2", null]) {
    if (value === null) continue;
    assert.throws(() => act(g, { type: "offer_trade", toId: g.players[1].id, give: { wood: value }, receive: { ore: 1 } }));
  }
  assert.throws(() => act(g, { type: "offer_trade", toId: g.players[1].id, give: { gold: 1 }, receive: { ore: 1 } }));
  assert.throws(() => act(g, { type: "roll", dice: [6, 6] }), /bereits/);
  const game = acceptedCatanGame(seats.map((p) => ({ ...p, tokenHash: "never-copy" })));
  assert.ok(!JSON.stringify(game).includes("never-copy"));
});

test("vollständige Partien mit 2 bis 8 Personen erreichen 12 Punkte ohne Sackgasse oder verlorene Rohstoffe", () => {
  for (const [count, tier] of tiersBySeatCount) {
    const random = rng(71 + count); let g = acceptedCatanGame(extendedSeats.slice(0, count), 12, random, seats[0].id, tier); let moves = 0;
    const score = (v) => g.board.vertices[v].hexes.reduce((n, h) => n + (g.board.hexes[h].number ? 6 - Math.abs(7 - g.board.hexes[h].number) : 0), 0);
    const chooseSettlement = (list) => [...list].sort((a, b) => score(b) - score(a))[0];
    const chooseRoad = (list) => {
      const sites = new Set(legalSettlements(g, active(g).id, true));
      const rank = (e) => Math.max(...[e.a, e.b].map((id) => (sites.has(id) ? 30 : 0) + score(id))) + random(8);
      return list.map((id) => ({ id, score: rank(g.board.edges[id]) })).sort((a, b) => b.score - a.score)[0].id;
    };
    while (!g.winner && moves++ < 6500) {
      const p = active(g); let action; let actor = p.id;
      if (g.phase === "setup_settlement") action = { type: "build", building: "settlement", position: chooseSettlement(legalSettlements(g, p.id, true)) };
      else if (g.phase === "setup_road") action = { type: "build", building: "road", position: chooseRoad(legalRoads(g, p.id, g.setupVertex)) };
      else if (g.phase === "roll") action = { type: "roll" };
      else if (g.phase === "discard") {
        actor = Object.keys(g.discards)[0]; const hand = { ...g.players.find((p) => p.id === actor).resources }; const bag = emptyResources();
        for (let i = 0; i < g.discards[actor]; i++) { const r = [...RESOURCES].sort((a, b) => hand[b] - hand[a])[0]; bag[r]++; hand[r]--; }
        action = { type: "discard", resources: bag };
      } else if (g.phase === "robber") {
        const hex = g.board.hexes.filter((h) => h.id !== g.robberHex).map((h) => ({ id: h.id, score: h.vertices.reduce((n, id) => n + (g.board.vertices[id].owner ? g.board.vertices[id].owner === p.id ? -5 : 2 : 0), 0) })).sort((a, b) => b.score - a.score)[0];
        action = { type: "move_robber", hex: hex.id };
      } else if (g.phase === "steal") action = { type: "steal", victimId: g.victims[0] };
      else if (g.phase === "free_roads") action = { type: "build", building: "road", position: chooseRoad(legalRoads(g, p.id)) };
      else {
        const development = !g.playedDevelopment && p.development.find((c) => c.type !== "victory" && c.boughtOnTurn < g.turn && (c.type !== "road_building" || legalRoads(g, p.id).length));
        if (development) {
          const chosen = emptyResources();
          for (let i = 0; i < Math.min(2, resourceCount(g.bank)); i++) { const r = [...RESOURCES].filter((r) => g.bank[r] > chosen[r]).sort((a, b) => p.resources[a] + chosen[a] - p.resources[b] - chosen[b])[0]; chosen[r]++; }
          const monopoly = [...RESOURCES].sort((a, b) => g.players.filter((q) => q.id !== p.id).reduce((n, q) => n + q.resources[b] - q.resources[a], 0))[0];
          action = { type: "play_development", cardId: development.id, resource: monopoly, resources: chosen };
        } else {
          const options = [
            { kind: "city", positions: legalCities(g, p.id) }, { kind: "settlement", positions: legalSettlements(g, p.id) },
            { kind: "road", positions: legalRoads(g, p.id) }, { kind: "development", positions: g.deck.length ? [0] : [] },
          ].filter((o) => o.positions.length);
          const affordable = options.find((o) => canAfford(p.resources, COSTS[o.kind]));
          if (affordable) action = affordable.kind === "development" ? { type: "buy_development" } : { type: "build", building: affordable.kind, position: affordable.kind === "road" ? chooseRoad(affordable.positions) : chooseSettlement(affordable.positions) };
          else {
            for (const option of options) {
              const cost = COSTS[option.kind]; const receive = RESOURCES.find((r) => p.resources[r] < (cost[r] ?? 0) && g.bank[r] > 0);
              const give = [...RESOURCES].filter((r) => r !== receive && p.resources[r] - (cost[r] ?? 0) >= tradeRatio(g, p.id, r)).sort((a, b) => p.resources[b] - p.resources[a])[0];
              if (receive && give) { action = { type: "bank_trade", give, receive }; break; }
            }
            action ??= { type: "end_turn" };
          }
        }
      }
      g = applyCatanAction(g, actor, action, random); invariant(g);
    }
    assert.ok(g.winner, `${count} players failed to finish in ${moves} moves; scores ${g.players.map((p) => victoryPoints(g, p))}`);
    assert.equal(g.phase, "finished"); assert.ok(victoryPoints(g, active(g)) >= 12);
  }
});

function acceptedCatanGame(...args) { return acceptMap(createCatanGame(...args), applyCatanAction); }
