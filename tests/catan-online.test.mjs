import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import {
  COSTS, RESOURCES, applyCatanAction, createCatanGame, legalCities, legalRoads, legalSettlements, resourceCount,
} from "../lib/catan.ts";
import { acceptMap } from "./catan-helpers.mjs";

const { outputFiles } = await build({
  entryPoints: [resolve(import.meta.dirname, "../lib/catan-online-server.ts")],
  bundle: true, write: false, platform: "node", format: "esm",
});
const { advanceCatanRound: advance, catanOnlineState, catanWakeAt: wake, onlineRules, resetOnlineRound, updateCatanClock } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

const start = 1_000_000;
const limit = 60_000;
const ids = ["a", "b", "c", "d"];
const seats = ids.map((id) => ({ id, name: id.toUpperCase() }));
const fresh = () => createCatanGame(seats, 12, () => 0, "c");
const setup = () => acceptMap(fresh(), applyCatanAction);
const state = (lobby, game, now) => catanOnlineState(lobby, ids, game, now);

function started() {
  let game = setup();
  while (game.phase.startsWith("setup")) {
    const id = game.players[game.currentPlayer].id;
    const road = game.phase === "setup_road";
    const positions = road ? legalRoads(game, id, game.setupVertex) : legalSettlements(game, id, true);
    game = applyCatanAction(game, id, { type: "build", building: road ? "road" : "settlement", position: positions[0] });
  }
  return game;
}

function fundCity(game) {
  for (const [r, amount] of Object.entries(COSTS.city)) {
    game.players[0].resources[r] += amount;
    game.bank[r] -= amount;
  }
}

function heartbeat(lobby, now, present = ids) {
  lobby.presence = JSON.stringify({ ...JSON.parse(lobby.presence), ...Object.fromEntries(present.map((id) => [id, now])) });
}

function room(game, turnSeconds = 60, substitute = false) {
  const lobby = { presence: "{}", online: JSON.stringify({ turnSeconds, substitute }) };
  const rules = onlineRules(lobby);
  updateCatanClock(rules, null, game, start);
  lobby.online = JSON.stringify(rules);
  heartbeat(lobby, start);
  return lobby;
}

function play(lobby, before, actor, action, now, random = () => 0) {
  const next = applyCatanAction(before, actor, action, random, now);
  const rules = onlineRules(lobby);
  updateCatanClock(rules, before, next, now);
  lobby.online = JSON.stringify(rules);
  heartbeat(lobby, now, [actor]);
  return next;
}

test("Existing lobbies and rounds without a timer or substitute never advance on their own", () => {
  const game = setup();
  const now = start + 180_000;
  for (const lobby of [{ presence: "{}" }, room(game, 0, false)]) {
    heartbeat(lobby, now, ["b"]);
    assert.equal(wake(lobby, game, now), null);
    assert.equal(advance(lobby, game, now), game);
    assert.deepEqual(state(lobby, game, now).botIds, []);
  }
});

test("A ballot has a single deadline. A replacement map or the host's tie decision starts a fresh one", () => {
  for (const rejections of [2, 3]) {
    let game = fresh();
    const lobby = room(game);
    const mapId = game.mapVote.id;
    const due = start + limit + 20_000; // first ballot includes reading time for the patch notes
    for (const id of ids.slice(0, rejections)) {
      game = play(lobby, game, id, { type: "map_vote", mapId, accept: false }, due - 1000);
    }
    assert.equal(wake(lobby, game, due - 1), due);
    assert.equal(advance(lobby, game, due - 1), game);
    game = advance(lobby, game, due);
    assert.equal(onlineRules(lobby).deadline, due + limit);
    if (rejections === 3) {
      assert.notEqual(game.mapVote.id, mapId);
      assert.deepEqual(game.mapVote.votes, {});
      assert.deepEqual(state(lobby, game, due).actors, ids);
    } else {
      assert.equal(game.mapVote.id, mapId);
      assert.deepEqual(state(lobby, game, due).actors, ["c"]);
    }
    heartbeat(lobby, due + limit);
    game = advance(lobby, game, due + limit);
    assert.equal(game.phase, "setup_settlement");
    assert.equal(game.setupIndex, 0);
    assert.equal(onlineRules(lobby).deadline, due + 2 * limit);
  }
});

test("A founding settlement shares its clock with the road. Late alarms stop at the next placement", () => {
  let game = setup();
  const lobby = room(game);
  const due = start + limit;
  game = play(lobby, game, "a", { type: "build", building: "settlement", position: legalSettlements(game, "a", true)[0] }, due - 1);
  assert.equal(onlineRules(lobby).deadline, due);
  game = advance(lobby, game, due);
  assert.equal(game.setupIndex, 1);
  assert.equal(game.phase, "setup_settlement");
  assert.deepEqual(state(lobby, game, due).actors, ["b"]);
  const late = due + 3 * limit;
  heartbeat(lobby, late);
  game = advance(lobby, game, late);
  assert.equal(game.setupIndex, 2);
  assert.equal(game.phase, "setup_settlement");
  assert.equal(onlineRules(lobby).deadline, late + limit);
  assert.equal(advance(lobby, game, late), game);
});

test("Rolling, building and trading do not extend a turn. Timeout leaves the next player a full turn", () => {
  let game = started();
  const lobby = room(game);
  const due = start + limit;
  game = play(lobby, game, "a", { type: "roll" }, due - 3000);
  fundCity(game);
  game = play(lobby, game, "a", { type: "build", building: "city", position: legalCities(game, "a")[0] }, due - 2000);
  game = play(lobby, game, "b", { type: "offer_trade", toId: "a", give: {}, receive: { wood: 1 } }, due - 1000);
  assert.equal(onlineRules(lobby).deadline, due);
  assert.equal(advance(lobby, game, due - 1), game);
  game = advance(lobby, game, due);
  assert.equal(game.trade, null);
  assert.equal(game.phase, "roll");
  assert.equal(game.turn, 2);
  assert.deepEqual(state(lobby, game, due).actors, ["b"]);
  assert.equal(onlineRules(lobby).deadline, due + limit);
  assert.match(game.log.at(-1).text, /Zeit abgelaufen/);
});

test("An unresolved challenge takes priority over an expired clock and pays out exactly once", () => {
  let game = started();
  const lobby = room(game);
  const due = start + limit;
  game = play(lobby, game, "a", { type: "roll" }, due - 2000);
  const before = game.players[0].resources.wood;
  game = play(lobby, game, "a", { type: "cheat", resources: { wood: 1 } }, due - 1000);
  const expiry = due + 9000;
  assert.equal(wake(lobby, game, due), expiry);
  assert.deepEqual(state(lobby, game, due).actors, []);
  assert.equal(advance(lobby, game, expiry - 1), game);
  game = advance(lobby, game, expiry);
  assert.equal(game.pendingCheat, undefined);
  assert.equal(game.players[0].resources.wood, before + 1);
  assert.equal(wake(lobby, game, expiry), due);
  game = advance(lobby, game, expiry);
  assert.equal(game.turn, 2);
  assert.equal(game.players[0].resources.wood, before + 1);
  assert.equal(advance(lobby, game, expiry), game);
});

test("A seven opens one shared discard window. Timeout settles every outstanding hand before the robber", () => {
  let game = started();
  const lobby = room(game);
  for (const [i, player] of game.players.entries()) {
    for (const r of RESOURCES) {
      const count = RESOURCES[i] === r ? 8 : 0;
      game.bank[r] += player.resources[r] - count;
      player.resources[r] = count;
    }
  }
  const rolledAt = start + 40_000;
  const due = rolledAt + limit;
  const dice = [2, 3];
  game = play(lobby, game, "a", { type: "roll" }, rolledAt, () => dice.shift());
  assert.deepEqual(state(lobby, game, rolledAt).actors, ids);
  game = play(lobby, game, "b", { type: "discard", resources: { brick: 4 } }, due - 1);
  assert.deepEqual(state(lobby, game, due).actors, ["a", "c", "d"]);
  assert.equal(onlineRules(lobby).deadline, due);
  game = advance(lobby, game, due);
  assert.equal(game.phase, "robber");
  assert.deepEqual(game.players.map((p) => resourceCount(p.resources)), [4, 4, 4, 4]);
  assert.deepEqual(state(lobby, game, due).actors, ["a"]);
  assert.equal(onlineRules(lobby).deadline, due + limit);
  heartbeat(lobby, due + limit);
  game = advance(lobby, game, due + limit);
  assert.equal(game.turn, 2);
  assert.equal(game.phase, "roll");
});

test("An empty table schedules no bot or timeout until a participant returns", () => {
  const game = setup();
  const now = start + 180_000;
  for (const seconds of [0, 60]) {
    const lobby = room(game, seconds, true);
    assert.equal(wake(lobby, game, now), null);
    assert.equal(advance(lobby, game, now), game);
    heartbeat(lobby, now, ["b"]);
    assert.ok(wake(lobby, game, now) <= now);
    assert.notEqual(advance(lobby, game, now), game);
  }
});

test("A bot takes a single step after 90 seconds away and immediately yields on reconnect", () => {
  let game = setup();
  const lobby = room(game, 0, true);
  const due = start + 90_000;
  heartbeat(lobby, start - 60_000, ["a"]);
  heartbeat(lobby, due - 1000, ["b", "c", "d"]);
  assert.equal(wake(lobby, game, due - 1), due);
  assert.equal(advance(lobby, game, due - 1), game);
  assert.deepEqual(state(lobby, game, due - 1).botIds, []);
  assert.deepEqual(state(lobby, game, due).botIds, ["a"]);
  game = advance(lobby, game, due);
  assert.equal(game.phase, "setup_road");
  assert.match(game.log.at(-1).text, /Vertretung/);
  const next = wake(lobby, game, due);
  assert.ok(next > due);
  assert.equal(advance(lobby, game, next - 1), game);
  heartbeat(lobby, due + 1, ["a"]);
  assert.deepEqual(state(lobby, game, next).botIds, []);
  assert.equal(wake(lobby, game, next), due + 1 + 90_000);
  assert.equal(advance(lobby, game, next), game);
});

test("A bot at the move limit ends its turn even if it could afford a city", () => {
  const game = applyCatanAction(started(), "a", { type: "roll" }, () => 0);
  const lobby = room(game, 0, true);
  const due = start + 90_000;
  fundCity(game);
  heartbeat(lobby, due, ["b"]);
  lobby.online = JSON.stringify({ ...onlineRules(lobby), botMoves: 12 });
  const next = advance(lobby, game, due);
  assert.equal(next.turn, 2);
  assert.deepEqual(next.players, game.players);
  assert.equal(onlineRules(lobby).botMoves, 0);
});

test("A finished round clears the clock, and a rematch resets readiness while retaining lobby settings", () => {
  const game = started();
  const lobby = room(game, 120, true);
  const rules = onlineRules(lobby);
  rules.abortVotes = ["b"];
  rules.nextBotAt = start + 500;
  const finished = { ...game, phase: "finished", winner: "a" };
  updateCatanClock(rules, game, finished, start + 10);
  assert.equal(rules.deadline, null);
  assert.equal(wake(lobby, finished, start + 10), null);
  assert.deepEqual(JSON.parse(resetOnlineRound(rules, 42)), { readySince: 42, turnSeconds: 120, substitute: true });
});
