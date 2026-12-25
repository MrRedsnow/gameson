import assert from "node:assert/strict";
import test from "node:test";
import { createCatanGame, catanView } from "../lib/catan.ts";
import { defaultDesigns, earnedDesigns, readDesigns, roundDesigns, saveDesigns } from "../lib/catan-rewards.ts";
import { victoryCamera, victoryLandmarks } from "../lib/catan-victory.ts";

function gameWithCities() {
  const game = createCatanGame([{ id: "a", name: "Anna" }, { id: "b", name: "Ben" }], 12, () => 0);
  const { board } = game;
  const { a, b } = board.edges[board.harbors[0].edge];
  for (const id of [a, b]) Object.assign(board.vertices[id], { owner: "b", building: "settlement" });
  game.phase = "main";
  game.mapVote = null;
  return game;
}

test("designs reward the viewer's own harbor, first and third city and victory", () => {
  const game = gameWithCities();
  const earned = id => earnedDesigns(catanView(game, id));
  assert.deepEqual(earned("a"), []);
  assert.deepEqual(earned("b"), ["merchant"]);
  const { board } = game;
  const ports = new Set(board.harbors.flatMap(({ edge }) => [board.edges[edge].a, board.edges[edge].b]));
  const sites = board.vertices.filter(v => !ports.has(v.id));
  for (let i = 0; i < 3; i++) {
    Object.assign(sites[i], { owner: "a", building: "city" });
    assert.deepEqual(earned("a"), i < 2 ? ["market"] : ["market", "palace"]);
  }
  game.winner = "b";
  assert.deepEqual(earned("b"), ["merchant"]);
  game.phase = "finished";
  assert.deepEqual(earned("b"), ["merchant", "royal"]);
  assert.deepEqual(earned("a"), ["market", "palace"]);
  assert.deepEqual(earned(null), []);
});

test("legacy device settings keep earned ships and weather, never grant building styles", () => {
  for (const raw of [null, "{", "null", "[]", '{"earned":"royal","ship":"royal","building":"palace"}']) {
    assert.deepEqual(readDesigns(raw), { ship: "classic", weather: true, earned: [], unseen: [], rounds: [] });
  }
  const saved = { unseen: true, building: "market", ship: "merchant", weather: false, earned: ["market", "merchant"] };
  const expected = { unseen: ["merchant"], ship: "merchant", weather: false, earned: ["merchant"], rounds: [] };
  assert.deepEqual(readDesigns(JSON.stringify(saved)), expected);
  assert.deepEqual(readDesigns(JSON.stringify({ ...saved, earned: ["merchant", "unknown", "merchant"], unseen: ["merchant", "royal"] })), expected);
});

test("only this player's cities unlock 2D and 3D choices, with one badge per new style", () => {
  const game = gameWithCities();
  const scope = JSON.stringify([game.id, "a"]);
  const settings = JSON.stringify({ rounds: [{ scope, building: "market", building3d: "palace", seen: ["market"] }] });
  const current = (id, raw = settings) => roundDesigns(catanView(game, id), readDesigns(raw), "3d");
  for (const raw of [null, "{", "null", settings]) {
    assert.equal(current("a", raw).building, "classic");
    assert.equal(current("a", raw).building3d, "classic");
  }
  const ports = new Set(game.board.harbors.flatMap(({ edge }) => [game.board.edges[edge].a, game.board.edges[edge].b]));
  const sites = game.board.vertices.filter(v => !ports.has(v.id));
  Object.assign(sites[0], { owner: "a", building: "city" });
  assert.deepEqual(current("a", null).unseen, ["market"]);
  assert.deepEqual(current("a").unseen, []);
  assert.equal(current("a").building, "market");
  assert.equal(current("a").building3d, "classic");
  for (const v of sites.slice(1, 3)) Object.assign(v, { owner: "a", building: "city" });
  assert.equal(current("a").building3d, "palace");
  assert.deepEqual(current("a").unseen, ["palace"]);
  assert.deepEqual(current("a", null).unseen, ["market", "palace"]);
  assert.deepEqual(current("b").earned, ["merchant"]);
  assert.deepEqual(current(null).earned, []);
  assert.equal(current("b").building, "classic");
  assert.equal(current(null).building3d, "classic");
});

test("2D shows only building badges and preserves new ship rewards for 3D", () => {
  const game = gameWithCities();
  game.board.vertices.find(v => v.owner === "b").building = "city";
  const view = catanView(game, "b");
  assert.deepEqual(roundDesigns(view, readDesigns(null), "2d").unseen, ["market"]);
  const saved = saveDesigns(view, null, "2d", { building: "market" });
  const device = readDesigns(saved);
  assert.deepEqual(roundDesigns(view, device, "2d").earned, ["market"]);
  assert.deepEqual(roundDesigns(view, device, "2d").unseen, []);
  assert.deepEqual(roundDesigns(view, device, "3d").unseen, ["merchant"]);
  const selected = saveDesigns(view, saved, "3d", { ship: "merchant" });
  assert.deepEqual(roundDesigns(view, readDesigns(selected), "3d").unseen, []);

  const victory = { ...view, phase: "finished", winner: "b" };
  const finished = saveDesigns(victory, selected, null);
  const reopened = readDesigns(saveDesigns(victory, finished, "2d", { weather: false }));
  assert.equal(reopened.ship, "merchant");
  assert.deepEqual(roundDesigns(victory, reopened, "2d").unseen, []);
  assert.deepEqual(roundDesigns(view, reopened, "3d").unseen, ["royal"]);
});

test("settings keep separate selections and read receipts for handoffs, reloads and rematches", () => {
  const game = gameWithCities();
  for (const id of ["a", "b"]) {
    const vertex = game.board.vertices.find(v => !v.owner);
    Object.assign(vertex, { owner: id, building: "city" });
  }
  const a = catanView(game, "a"), b = catanView(game, "b");
  const raw = saveDesigns(a, null, "3d", { building3d: "market" });
  const both = saveDesigns(b, raw, "3d", { building: "market" });
  const device = readDesigns(both);
  assert.equal(roundDesigns(a, device, "3d").building3d, "market");
  assert.equal(roundDesigns(a, device, "2d").building, "classic");
  assert.deepEqual(roundDesigns(a, device, "3d").unseen, []);
  assert.equal(roundDesigns(b, device, "3d").building3d, "classic");
  assert.equal(roundDesigns(b, device, "2d").building, "market");
  const rematch = roundDesigns({ ...a, id: "next" }, device, "3d");
  assert.deepEqual(rematch.unseen, ["market"]);
  assert.equal(rematch.building3d, "classic");
  const reset = readDesigns(saveDesigns(a, both, "3d", defaultDesigns));
  assert.equal(roundDesigns(a, reset, "3d").building3d, "classic");
  assert.deepEqual(roundDesigns(a, reset, "3d").unseen, []);
  assert.equal(roundDesigns(b, reset, "2d").building, "market");
  assert.equal(saveDesigns(catanView(game, null), null, "3d", defaultDesigns), null);
});

test("the victory camera prefers the winner's city, supports settlements and returns to the previous view", () => {
  const game = gameWithCities();
  assert.equal(victoryLandmarks(game), null);
  game.winner = "b";
  const houses = game.board.vertices.filter(v => v.owner === "b");
  assert.ok(victoryLandmarks(game));
  houses[0].building = "city";
  Object.assign(game.board.vertices.find(v => !v.owner), { owner: "a", building: "city" });
  const path = victoryLandmarks(game);
  assert.deepEqual(path.focus, { x: houses[0].x, y: houses[0].y - 12 });
  const start = { x: -27, y: 30, zoom: 1.15 };
  assert.deepEqual(victoryCamera(start, path, 0), start);
  assert.deepEqual(victoryCamera(start, path, 1), start);
  assert.deepEqual(victoryCamera(start, path, .66), { ...path.focus, zoom: 2.45 });
  for (let i = 0; i <= 100; i++) {
    const { x, y, zoom } = victoryCamera(start, path, i / 100);
    assert.ok([x,y,zoom].every(Number.isFinite));
    assert.ok(zoom >= start.zoom && zoom <= 2.45);
  }
});
