import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import {
  RESOURCES, applyCatanAction, catanResourceCardsPerType, catanView, createCatanGame,
  emptyResources, resourceCount, victoryPoints,
} from "../lib/catan.ts";
import { acceptMap } from "./catan-helpers.mjs";

const { outputFiles } = await build({
  entryPoints: [resolve(import.meta.dirname, "../lib/catan-substitute.ts")],
  bundle: true, write: false, platform: "node", format: "esm",
});
const { catanRequiredActors: actors, catanSubstituteAction: action } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

function rng(seed) {
  return (size) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * size);
  };
}
const seats = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}` }));
const fresh = () => createCatanGame(seats.slice(0, 4), 12, rng(19), "p2");
function step(game, id = actors(game)[0], mode = "timeout", random = () => 0) {
  const move = action(game, id, mode);
  assert.ok(move, `missing action for ${id} in ${game.phase}`);
  return applyCatanAction(game, id, move, random);
}
function started() {
  let game = acceptMap(fresh(), applyCatanAction);
  for (let i = 0; i < game.players.length * 4; i++) game = step(game);
  assert.equal(game.phase, "roll");
  return game;
}
function hand(game, player, stock) {
  for (const r of RESOURCES) game.bank[r] += player.resources[r] - (stock[r] ?? 0);
  player.resources = { ...emptyResources(), ...stock };
}
function card(game, player, type) {
  game.deck.splice(game.deck.indexOf(type), 1);
  player.development.push({ id: type, type, boughtOnTurn: 0 });
}

test("Only outstanding voters act, then only the host can break a tie", () => {
  let game = fresh();
  const { hostPlayerId, id: mapId } = game.mapVote;
  assert.deepEqual(actors(game), game.players.map((p) => p.id));
  assert.equal(action(game, "unknown", "bot"), null);
  game = step(game, "p3", "bot");
  assert.equal(action(game, "p3", "timeout"), null);
  game = step(game, "p0");
  for (const id of ["p1", "p2"]) game = applyCatanAction(game, id, { type: "map_vote", accept: false, mapId });
  assert.deepEqual(actors(game), [hostPlayerId]);
  assert.equal(action(game, "p0", "bot"), null);
  assert.deepEqual(action(game, hostPlayerId, "timeout"), { type: "resolve_map_tie", mapId, accept: true });
  assert.equal(step(game).phase, "setup_settlement");
});

test("Timeout completes setup, rolls and ends the turn without spending or replying to trades", () => {
  let game = started();
  const [active, other] = game.players;
  hand(game, active, emptyResources(3));
  card(game, active, "knight");
  game = step(game);
  assert.equal(game.phase, "main");
  game = applyCatanAction(game, other.id, { type: "offer_trade", toId: active.id, give: {}, receive: { wood: 1 } });
  assert.deepEqual(actors(game), [active.id]);
  assert.equal(action(game, other.id, "bot"), null);
  assert.deepEqual(action(game, active.id, "timeout"), { type: "end_turn" });
  const next = step(game);
  assert.deepEqual(next.players, game.players);
  assert.equal(next.trade, null);
  assert.deepEqual(actors(next), [other.id]);
});

test("A pending challenge pauses all substitutes, then penalty, simultaneous discards and robber resolve in order", () => {
  let game = started();
  const [active, other] = game.players;
  hand(game, active, { wood: 8 });
  hand(game, other, { wool: 9 });
  const dice = [2, 3];
  game = step(game, active.id, "timeout", () => dice.shift());
  assert.deepEqual(actors(game), [active.id, other.id]);
  game = applyCatanAction(game, active.id, { type: "cheat", resources: { ore: 1 } }, rng(11), 1000);
  assert.deepEqual(actors(game), []);
  assert.equal(action(game, active.id, "bot"), null);
  assert.equal(action(game, other.id, "timeout"), null);
  const attemptId = game.pendingCheat.id;
  game = applyCatanAction(game, other.id, { type: "catch_cheat", attemptId }, rng(12), 2000);
  assert.deepEqual(actors(game), [active.id]);
  assert.equal(action(game, active.id, "bot").type, "pay_cheat_penalty");
  game = step(game);
  assert.equal(resourceCount(game.players[0].resources), 6);
  game = step(game, other.id, "bot");
  assert.deepEqual(actors(game), [active.id]);
  assert.equal(action(game, other.id, "bot"), null);
  game = step(game);
  assert.equal(game.phase, "robber");
  assert.equal(resourceCount(game.players[0].resources), 2);
  // The penalty and both automatic discards share one frame. Their resources
  // must be private in the replay as well as in the live totals.
  for (const viewer of [active.id, other.id, null]) {
    const stats = catanView(game, viewer).statistics;
    for (const [seat, resource, amount] of [[0, "wood", 6], [1, "wool", 4]]) {
      const row = stats.players[seat];
      const change = stats.history.at(-1).changes.find(change => change.seat === seat);
      if (viewer === row.id) {
        assert.equal(row.lost[resource], amount);
        assert.deepEqual(change.lost, { [resource]: amount });
      } else {
        assert.equal(row.lost, null);
        assert.equal(row.lostTotal, amount);
        assert.equal(change.lost, undefined);
        assert.equal(change.lostTotal, amount);
      }
    }
  }
  game = step(game);
  assert.equal(game.phase, "steal");
  assert.equal(step(game).phase, "main");
});

test("Timeout completes both free roads and returns to rolling", () => {
  let game = started();
  const [active] = game.players;
  card(game, active, "road_building");
  game = applyCatanAction(game, active.id, { type: "play_development", cardId: "road_building" });
  for (const remaining of [2, 1]) {
    assert.equal(game.freeRoads, remaining);
    game = step(game);
  }
  assert.equal(game.phase, "roll");
  assert.deepEqual(game.players[0].resources, active.resources);
});

test("Bots use the bank to complete a city, without spending a freshly purchased card", () => {
  const game = step(started());
  const [me] = game.players;
  hand(game, me, { wool: 4, ore: 2, grain: 2 });
  card(game, me, "knight");
  me.development[0].boughtOnTurn = game.turn;
  assert.deepEqual(action(game, me.id, "bot"), { type: "bank_trade", give: "wool", receive: "ore" });
  const ready = step(game, me.id, "bot");
  assert.equal(action(ready, me.id, "bot").building, "city");
  assert.ok(step(ready, me.id, "bot").board.vertices.some((v) => v.owner === me.id && v.building === "city"));
});

test("Different hidden hands and deck orders give the same bot decision and leave the snapshot intact", () => {
  const game = step(started());
  const [me, b, c] = game.players;
  hand(game, b, { wood: 5 });
  hand(game, c, { wood: 2, ore: 3 });
  card(game, me, "monopoly");
  card(game, b, "victory");
  card(game, c, "knight");
  game.turn = 5;
  const changed = structuredClone(game);
  changed.turnStartedAt += 60_000;
  changed.deck.reverse();
  const [, second, third] = changed.players;
  [second.resources, third.resources] = [third.resources, second.resources];
  [second.development, third.development] = [third.development, second.development];
  // The same two purchases can hide a point in either hand. Only the private
  // score history changes, on the turn when its holder bought the card.
  for (const state of [game, changed]) {
    for (const i of [1, 2]) {
      const [bought] = state.players[i].development;
      bought.boughtOnTurn = i + 1;
      if (bought.type === "victory") {
        state.statistics.points.push({ turn: i + 1, scores: state.players.map(p => victoryPoints(state, p)) });
      }
    }
  }
  const original = structuredClone(game);
  assert.deepEqual(catanView(game, me.id), catanView(changed, me.id));
  assert.deepEqual(catanView(game, null), catanView(changed, null));
  const move = action(game, me.id, "bot");
  assert.deepEqual(move, { type: "play_development", cardId: "monopoly", resource: "wood" });
  assert.deepEqual(action(changed, me.id, "bot"), move);
  assert.deepEqual(game, original);
});

test("Bot-only games finish via the rules engine without gifts, cheating or lost resources", () => {
  for (const [count, tier] of [[4, "3-4"], [8, "7-8"]]) {
    const random = rng(71 + count);
    let game = createCatanGame(seats.slice(0, count), 12, random, "p1", tier);
    let rolls = 0, playingMs = 0;
    for (let i = 0; !game.winner && i < 1500; i++) {
      const [actor] = actors(game);
      const move = action(game, actor, "bot");
      assert.ok(move, game.phase);
      assert.ok(!["cheat", "offer_trade", "accept_trade"].includes(move.type));
      if (move.type === "roll") rolls++;
      if (game.turn > 0) playingMs += 1800;
      game = applyCatanAction(game, actor, move, random, i * 1800);
      for (const r of RESOURCES) {
        assert.equal(game.bank[r] + game.players.reduce((n, p) => n + p.resources[r], 0), catanResourceCardsPerType(tier));
      }
    }
    assert.equal(game.phase, "finished");
    assert.ok(victoryPoints(game, game.players.find((p) => p.id === game.winner)) >= game.targetPoints);
    const { statistics } = catanView(game, null);
    assert.equal(statistics.dice.reduce((sum, n) => sum + n, 0), rolls);
    assert.equal(statistics.players.reduce((sum, p) => sum + p.turnMs, 0), playingMs);
    assert.deepEqual(statistics.points.at(-1).scores, game.players.map(p => victoryPoints(game, p)));
    assert.deepEqual(actors(game), []);
    assert.equal(action(game, game.winner, "bot"), null);
  }
});
