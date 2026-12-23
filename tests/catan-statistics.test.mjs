import assert from "node:assert/strict";
import test from "node:test";
import {
  RESOURCES, applyCatanAction, catanStatisticsAtTurn, catanView, createCatanGame, emptyResources, legalCities,
  legalRoads, legalSettlements, resourceCount, settleCatanCheat, tradeRatio,
} from "../lib/catan.ts";
import { acceptMap } from "./catan-helpers.mjs";

const start = 1_000_000;
const seats = ["a", "b", "c"].map((id) => ({ id, name: id.toUpperCase() }));
// Fixed terrain and initial rotation. The first turn belongs to c, not the host.
const fresh = () => createCatanGame(seats, 8, (length) => length - 1);
const active = (game) => game.players[game.currentPlayer].id;
const act = (game, move, ms = 0, id = active(game), random = () => 0) =>
  applyCatanAction(game, id, move, random, start + ms);
const bag = (values = {}) => ({ ...emptyResources(), ...values });
const rows = (game, field) => game.statistics.players.map((p) => p[field]);
const resume = (game) => JSON.parse(JSON.stringify(game));

function started(steps = 12) {
  let game = acceptMap(fresh(), applyCatanAction);
  for (let i = 0; i < steps; i++) {
    const road = game.phase === "setup_road";
    const choices = road ? legalRoads(game, active(game), game.setupVertex) : legalSettlements(game, active(game), true);
    game = act(game, { type: "build", building: road ? "road" : "settlement", position: choices[0] }, (i - 11) * 500);
  }
  return game;
}

function roll(game, sum, ms = 0) {
  const first = Math.min(sum - 1, 6);
  const dice = [first, sum - first];
  return act(game, { type: "roll" }, ms, active(game), () => dice.shift() - 1);
}

function fund(game, id, amounts) {
  const player = game.players.find((p) => p.id === id);
  for (const r of RESOURCES) game.bank[r] += player.resources[r] - (amounts[r] ?? 0);
  player.resources = bag(amounts);
}

function card(game, type) {
  const index = game.deck.indexOf(type);
  assert.ok(index >= 0);
  game.deck.splice(index, 1);
  game.players[game.currentPlayer].development.push({ type, id: type + game.deck.length, boughtOnTurn: 0 });
}

function assertLiveStatistics(game) {
  for (const viewer of [null, ...game.players.map((p) => p.id)]) {
    const view = catanView(game, viewer);
    assert.ok(!Object.hasOwn(view, "turnStartedAt"));
    const stats = view.statistics;
    assert.deepEqual(stats.dice, game.statistics.dice);
    if (game.phase !== "map_vote") assert.deepEqual(stats.points.at(-1)?.scores, view.players.map(p => p.points));
    for (const [i, row] of stats.players.entries()) {
      const actual = game.statistics.players[i];
      if (row.id === viewer) assert.deepEqual(row, actual);
      else assert.deepEqual(row, { ...actual, lost: null, lostTotal: resourceCount(actual.lost) });
    }
    const { history, ...totals } = stats;
    if (history) {
      for (const frame of history) for (const change of frame.changes) {
        if (stats.players[change.seat].id !== viewer) assert.ok(!Object.hasOwn(change, "lost"));
      }
      assert.deepEqual(catanStatisticsAtTurn(stats, game.turn), totals);
    }
  }
}

test("Setup starts the clock once, preserves seat order and excludes starting resources", () => {
  for (const game of [fresh(), started(11)]) {
    assertLiveStatistics(game);
    assert.deepEqual(game.statistics.points, []);
    assert.equal(game.turnStartedAt, undefined);
  }
  const game = started();
  assertLiveStatistics(game);
  assert.equal(game.turnStartedAt, start);
  assert.deepEqual(game.statistics.points, [{ turn: 0, scores: [2, 2, 2] }]);
  assert.deepEqual(game.statistics.dice, Array(11).fill(0));
  assert.deepEqual(rows(game, "id"), ["c", "a", "b"]);
  assert.ok(game.players.every((player) => resourceCount(player.resources) > 0));
  assert.deepEqual(rows(game, "produced"), [bag(), bag(), bag()]);
  assert.deepEqual(rows(game, "turns"), [0, 0, 0]);
});

test("The robber blocks nominal city and settlement yields, while production counts only actual payments", () => {
  let game = roll(started(), 12);
  fund(game, "c", { ore: 3, grain: 2 });
  game = act(game, { type: "build", building: "city", position: 0 });
  game = act(game, { type: "end_turn" });
  // Both forests roll 3. Field 1 serves c's city and one settlement each for
  // a and b. The other forest pays c and b one wood each.
  game.robberHex = 1;
  const snapshot = structuredClone(game);
  const paid = roll(game, 3);
  assert.deepEqual(game, snapshot);
  assertLiveStatistics(paid);
  const { history, ...atEndOfFirstTurn } = catanView(snapshot, null).statistics;
  assert.equal(history.length, 1);
  assert.deepEqual(catanStatisticsAtTurn(catanView(paid, null).statistics, 1), atEndOfFirstTurn);
  assert.deepEqual(rows(paid, "produced"), [bag({ wood: 1 }), bag(), bag({ wood: 1 })]);
  assert.deepEqual(rows(paid, "blocked"), [bag({ wood: 2 }), bag({ wood: 1 }), bag({ wood: 1 })]);
  assert.deepEqual(rows(paid, "lost"), [bag(), bag(), bag()]);
  fund(game, "a", { wood: 16 });
  assert.equal(game.bank.wood, 1);
  const shortage = roll(game, 3);
  assert.deepEqual(rows(shortage, "blocked"), rows(paid, "blocked"));
  assert.deepEqual(rows(shortage, "produced"), [bag(), bag(), bag()]);

  const partial = started();
  fund(partial, "c", { brick: 16 });
  assert.equal(partial.bank.brick, 1);
  // A single recipient can collect the last brick despite two qualifying settlements.
  assert.deepEqual(rows(roll(partial, 4), "produced"), [bag(), bag({ wood: 1, brick: 1 }), bag()]);
});

test("Seven, theft, monopoly and a caught cheat debit the actual losers without creating production", () => {
  let game = started();
  fund(game, "c", { ore: 6 });
  fund(game, "a", { wood: 3, brick: 5 });
  fund(game, "b", { wood: 2 });
  card(game, "monopoly");
  game = roll(game, 7, 1000);
  game = act(game, { type: "discard", resources: { wood: 1, brick: 3 } }, 2000, "a");
  game = act(game, { type: "move_robber", hex: 0 }, 3000);
  game = act(game, { type: "steal", victimId: "a" }, 4000);
  assert.deepEqual(rows(game, "lost"), [bag(), bag({ wood: 2, brick: 3 }), bag()]);
  game = act(game, { type: "play_development", cardId: game.players[0].development[0].id, resource: "wood" }, 5000);
  game = act(game, { type: "cheat", resources: { wool: 1 } }, 6000);
  const attemptId = game.pendingCheat.id;
  game = act(game, { type: "catch_cheat", attemptId }, 7000, "b");
  assert.deepEqual(rows(game, "lost")[0], bag());
  game = act(game, { type: "pay_cheat_penalty", attemptId, resources: { ore: 2 } }, 8000);
  game = act(game, { type: "end_turn" }, 9000);
  assert.deepEqual(rows(game, "lost"), [bag({ ore: 2 }), bag({ wood: 3, brick: 3 }), bag({ wood: 2 })]);
  assert.deepEqual(rows(game, "produced"), [bag(), bag(), bag()]);
  assert.deepEqual(rows(game, "turnMs"), [9000, 0, 0]);
  assert.deepEqual(game.statistics.dice, [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]);
  assertLiveStatistics(game);
});

test("Paying a penalty during founding records lost cards without starting a turn", () => {
  let game = started(7);
  game = act(game, { type: "cheat", resources: { ore: 1 } });
  const attemptId = game.pendingCheat.id;
  game = act(game, { type: "catch_cheat", attemptId }, 100, "c");
  game = act(game, { type: "pay_cheat_penalty", attemptId, resources: { wood: 2 } }, 200);
  assert.deepEqual(rows(game, "lost"), [bag(), bag(), bag({ wood: 2 })]);
  assertLiveStatistics(game);
  assert.deepEqual(game.statistics.points, []);
  assert.equal(game.turnStartedAt, undefined);
});

test("Only completed two-way trades count for both parties. Harbor trades count with the bank", () => {
  let game = roll(started(), 12);
  fund(game, "c", { wood: 12 });
  fund(game, "a", { ore: 1 });
  fund(game, "b", { grain: 2 });
  const swap = { type: "bank_trade", give: "wood", receive: "wool" };
  assert.equal(tradeRatio(game, "c", "wood"), 4);
  game = act(game, swap);
  game.board.harbors.find((h) => h.resource === "wood").edge = 5;
  assert.equal(tradeRatio(game, "c", "wood"), 2);
  game = act(game, swap);
  game = act(game, { type: "offer_trade", toId: null, give: { wood: 2 }, receive: { ore: 1 } });
  game = act(game, { type: "cancel_trade", offerId: game.trade.id }, 0, "b");
  assert.deepEqual(rows(game, "playerTrades"), [0, 0, 0]);
  game = act(game, { type: "accept_trade", offerId: game.trade.id }, 0, "a");
  assert.deepEqual(rows(game, "playerTrades"), [1, 1, 0]);
  game = act(game, { type: "offer_trade", toId: "c", give: { grain: 2 }, receive: { wood: 1 } }, 0, "b");
  game = act(game, { type: "accept_trade", offerId: game.trade.id });
  for (const [give, receive] of [[{ ore: 1 }, {}], [{}, { wood: 1 }]]) {
    game = act(game, { type: "offer_trade", toId: "a", give, receive });
    game = act(game, { type: "accept_trade", offerId: game.trade.id }, 0, "a");
  }
  card(game, "plenty");
  game = act(game, { type: "play_development", cardId: game.players[0].development[0].id, resources: { grain: 2 } });
  game = settleCatanCheat(act(game, { type: "cheat", resources: { wool: 1 } }), start + 10_000);
  assert.deepEqual(rows(game, "playerTrades"), [2, 1, 1]);
  assert.deepEqual(rows(game, "bankTrades"), [2, 0, 0]);
  assertLiveStatistics(game);
  assert.equal(game.statistics.history.length, 1);
  for (const field of ["lost", "produced", "blocked"]) assert.deepEqual(rows(game, field), [bag(), bag(), bag()]);
});

test("A longest-road takeover changes both scores together, with one entry per changed turn", () => {
  let game = started();
  for (const roads of [[12, 13, 15, 14], [2, 8, 16, 17, 18]]) {
    game = roll(game, 12);
    fund(game, active(game), { wood: roads.length, brick: roads.length });
    for (const position of roads) game = act(game, { type: "build", building: "road", position });
    assert.equal(game.longestRoad, active(game));
    game = act(game, { type: "end_turn" });
  }
  assert.deepEqual(game.statistics.points, [
    { turn: 0, scores: [2, 2, 2] }, { turn: 1, scores: [4, 2, 2] }, { turn: 2, scores: [2, 4, 2] },
  ]);
  assert.deepEqual(rows(game, "lost"), [bag(), bag(), bag()]);
});

test("A hidden purchase leaves no extra point on the live curve, including after a public build", () => {
  const initial = roll(started(), 12);
  fund(initial, "c", { wool: 1, ore: 4, grain: 3 });
  function buy(type) {
    const game = resume(initial);
    game.deck.push(...game.deck.splice(game.deck.indexOf(type), 1));
    return act(game, { type: "buy_development" });
  }
  let secret = buy("victory"), other = buy("knight");
  assert.deepEqual(catanView(secret, null).statistics.points, [{ turn: 0, scores: [2, 2, 2] }]);
  assert.equal(catanView(secret, "c").me.development[0].type, "victory");
  const build = { type: "build", building: "city", position: 0 };
  for (const move of [null, build, { type: "end_turn" }]) {
    if (move) { secret = act(secret, move); other = act(other, move); }
    assertLiveStatistics(secret);
    for (const viewer of [null, "b", "c"]) {
      assert.deepEqual(catanView(secret, viewer).statistics, catanView(other, viewer).statistics);
    }
  }
  assert.deepEqual(catanView(secret, "b").statistics.points.at(-1), { turn: 1, scores: [3, 2, 2] });
  assert.equal(secret.statistics.points.at(-1).scores[0], 4);
});

test("Hidden points and the winning turn appear only at game end and survive a save and reload", () => {
  let game = roll(started(), 2, 300);
  fund(game, "c", { ore: 6, grain: 4 });
  for (const position of legalCities(game, "c")) game = act(game, { type: "build", building: "city", position }, 1000);
  game = act(game, { type: "end_turn" }, 4000);
  game = act(roll(game, 12, 5000), { type: "end_turn" }, 10_000);
  game = act(roll(game, 2, 11_000), { type: "end_turn" }, 18_000);
  game = roll(resume(game), 3, 19_000);
  fund(game, "c", { wool: 4, ore: 4, grain: 4 });
  for (const time of [20_000, 21_000, 22_000, 23_750]) {
    assertLiveStatistics(game);
    assert.equal(catanView(game, "b").players[0].points, 4);
    game.deck.push(...game.deck.splice(game.deck.indexOf("victory"), 1));
    game = act(game, { type: "buy_development" }, time);
  }
  assert.equal(game.winner, "c");
  assert.equal(game.turnStartedAt, undefined);
  assert.deepEqual(game.statistics.points, [
    { turn: 0, scores: [2, 2, 2] }, { turn: 1, scores: [4, 2, 2] }, { turn: 4, scores: [8, 2, 2] },
  ]);
  assert.deepEqual(game.statistics.dice, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(rows(game, "turns"), [2, 1, 1]);
  assert.deepEqual(rows(game, "turnMs"), [9750, 6000, 8000]);
  assert.deepEqual(rows(game, "lost"), [bag(), bag(), bag()]);
  for (const viewer of [null, "a", "b", "c"]) {
    const view = catanView(game, viewer);
    assert.deepEqual(view.statistics, game.statistics);
    const { history, ...totals } = game.statistics;
    assert.equal(history.length, 4);
    assert.deepEqual(catanStatisticsAtTurn(view.statistics, 4), totals);
    assert.deepEqual(catanStatisticsAtTurn(view.statistics, 3).points.at(-1).scores, [4, 2, 2]);
    assert.deepEqual(view.statistics.points.at(-1).scores, view.players.map((p) => p.points));
    view.statistics.players[0].lost.wood = 99;
    assert.equal(game.statistics.players[0].lost.wood, 0);
  }
});

test("Immediate victory at handover counts only the outgoing player's elapsed turn", () => {
  let game = roll(started(), 12, 300);
  // The next player has reached the target out of turn and wins as soon as play passes.
  for (const vertex of game.board.vertices.filter((v) => v.owner === "a")) vertex.building = "city";
  game.players[1].development = Array.from({ length: 4 }, (_, i) => ({ id: "vp" + i, type: "victory", boughtOnTurn: 0 }));
  game.deck.splice(game.deck.indexOf("victory"), 4);
  game = act(game, { type: "end_turn" }, 4800);
  assert.equal(game.winner, "a");
  assert.deepEqual(rows(game, "turns"), [1, 0, 0]);
  assert.deepEqual(rows(game, "turnMs"), [4800, 0, 0]);
  assert.equal(game.turnStartedAt, undefined);
  assert.deepEqual(game.statistics.points.at(-1).scores, [2, 8, 2]);
});

test("Statistics outlast the event log. Invalid moves and backwards clocks cannot corrupt them", () => {
  let game = started();
  for (let turn = 0; turn < 60; turn++) {
    game = roll(game, 12, turn * 1000);
    game = act(game, { type: "end_turn" }, (turn + 1) * 1000);
  }
  assert.ok(game.log.length < game.turn);
  assert.equal(game.statistics.dice[10], 60);
  const stats = catanView(resume(game), null).statistics;
  for (const turn of [0, 1, 7, 30, 60]) {
    const snapshot = catanStatisticsAtTurn(stats, turn);
    assert.equal(snapshot.dice[10], turn);
    assert.equal(snapshot.players.reduce((sum, p) => sum + p.turns, 0), turn);
    assert.equal(snapshot.players.reduce((sum, p) => sum + p.turnMs, 0), turn * 1000);
  }
  assert.deepEqual(rows(game, "turns"), [20, 20, 20]);
  assert.deepEqual(game.statistics.points, [{ turn: 0, scores: [2, 2, 2] }]);
  const snapshot = structuredClone(game);
  assert.throws(() => act(game, { type: "end_turn" }, 65_000));
  assert.deepEqual(game, snapshot);
  game = act(roll(game, 12, 59_000), { type: "end_turn" }, 59_500);
  assert.deepEqual(rows(game, "turnMs"), [20_000, 20_000, 20_000]);
  assertLiveStatistics(game);
});

test("Saves with totals only retain live totals and the score curve without inventing a timeline", () => {
  let game = roll(started(), 12);
  delete game.statistics.history;
  game = act(resume(game), { type: "end_turn" }, 5000);
  game = roll(game, 12, 7000);
  assertLiveStatistics(game);
  const stats = catanView(game, null).statistics;
  assert.equal(stats.history, undefined);
  assert.equal(stats.dice[10], 2);
  assert.equal(stats.players[0].turnMs, 5000);
  assert.deepEqual(stats.points, [{ turn: 0, scores: [2, 2, 2] }]);
});

test("Older saves without statistics never report partial statistics, even after a victory", () => {
  let game = started();
  delete game.statistics;
  delete game.turnStartedAt;
  game = roll(resume(game), 2);
  fund(game, "c", { ore: 3, grain: 2 });
  for (let i = 0; i < 5; i++) card(game, "victory");
  game = act(game, { type: "build", building: "city", position: legalCities(game, "c")[0] });
  assert.equal(game.phase, "finished");
  assert.equal(game.statistics, undefined);
  assert.ok(!Object.hasOwn(catanView(game, null), "statistics"));
});
