import assert from "node:assert/strict";
import test from "node:test";
import { createCatanGame, catanView } from "../lib/catan.ts";
import { defaultDesigns, earnedDesigns, readDesigns } from "../lib/catan-rewards.ts";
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

test("stored designs are validated, including locked choices and incomplete data", () => {
  for (const raw of [null, "{", "null", "[]", '{"earned":"royal","ship":"royal","building":"palace"}']) {
    assert.deepEqual(readDesigns(raw), defaultDesigns);
  }
  const saved = { unseen: true, building: "market", ship: "merchant", weather: false, earned: ["market", "merchant"] };
  assert.deepEqual(readDesigns(JSON.stringify(saved)), saved);
  assert.deepEqual(readDesigns(JSON.stringify({ ...saved, earned: ["merchant", "unknown", "merchant"] })),
    { ...saved, building: "classic", earned: ["merchant"] });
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
