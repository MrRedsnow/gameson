import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin: { contents: 'export { MapPlayback } from "./components/catan/map/effects"; export { createBoard } from "./lib/catan";', resolveDir: fileURLToPath(new URL("../", import.meta.url)) },
  bundle: true, write: false, format: "iife", globalName: "api",
});

function setup(ambient = true) {
  const calls = [];
  const ctx = { scale() {}, strokeText() {}, fillText() {} };
  const doc = { createElement: () => ({ getContext: () => ctx }), documentElement: { classList: new Set() } };
  doc.documentElement.classList.contains = name => doc.documentElement.classList.has(name);
  const { MapPlayback, createBoard } = runInNewContext(outputFiles[0].text + ";api", { document: doc });
  const board = createBoard(() => 0);
  const game = { id: "map", board, sequence: 10, dice: null, players: [], turn: 1, robberHex: board.hexes.find(hex => hex.number === 6).id };
  const state = { game, ambient, water: false, visible: true, baseline: 1 };
  const painter = { texture: () => "blocked" };
  for (const name of ["line", "circle", "fillHex", "sprite"]) painter[name] = (...args) => calls.push([name, ...args]);
  const playback = new MapPlayback(painter, state);
  return { playback, state, game, calls, doc };
}

for (const ambient of [false, true]) for (const reduced of [false, true]) test(`WebGL ${ambient ? "live" : "battery"} waits for dice before a ${reduced ? "reduced" : "normal"} roll highlight`, () => {
  const { playback, state, game, doc, calls } = setup(ambient);
  const rolled = { ...game, sequence: 11, dice: [3, 3] };
  playback.update({ ...state, game: rolled }, reduced);
  // The synchronous camera paint precedes the sibling dice overlay's layout effect.
  playback.tick(0, false);
  assert.equal(playback.effects.roll, undefined);
  doc.documentElement.classList.add("catan-dice-rolling");
  playback.tick(100);
  playback.tick(1700);
  assert.equal(playback.effects.roll, undefined);
  doc.documentElement.classList.clear();
  playback.tick(2000);
  playback.tick(2200);
  assert.equal(playback.effects.roll.intensity, 1);
  assert.ok(playback.effects.roll.hits.has(game.robberHex));
  playback.roll(state, { scale: .6 });
  assert.equal(calls.filter(([kind, label]) => kind === "sprite" && label === "blocked").length, 1);
  assert.equal(calls.filter(([kind]) => kind === "fillHex").length, game.board.hexes.filter(hex => hex.number === 6).length);
  const end = 2000 + (reduced ? 450 : 900);
  playback.tick(end - 1);
  assert.ok(playback.busy);
  playback.tick(end);
  assert.equal(playback.busy, false);
  assert.equal(playback.effects.roll, undefined);
  playback.update({ ...state, game: rolled }, false);
  playback.update(state, false);
  playback.update({ ...state, game: rolled }, false);
  assert.equal(playback.busy, false);
});

test("construction follows the confirmed location and shares its clock with harbor effects", () => {
  const { playback, state, game, calls } = setup();
  const next = structuredClone(game);
  next.sequence++;
  const road = next.board.edges[next.board.harbors[0].edge];
  road.owner = "a";
  Object.assign(next.board.vertices[road.a], { owner: "a", building: "settlement" });
  playback.update({ ...state, game: next }, false);
  playback.tick(0);
  playback.tick(350);
  assert.equal(playback.effects.road.get(road.id), .5);
  assert.equal(playback.effects.building.get(road.a), 350 / 750);
  assert.ok(playback.effects.harbors.has(road.id));
  playback.construction(state);
  assert.equal(calls.filter(([kind]) => kind === "circle").length, 8);
  playback.tick(750);
  assert.equal(playback.effects.building.size + playback.effects.road.size, 0);
  assert.ok(playback.effects.harbors.has(road.id));
  playback.tick(1200);
  assert.equal(playback.busy, false);
});

test("robber travels from the previous hex. New baselines, hidden and battery views drop ongoing movement", () => {
  for (const change of [{ baseline: 2 }, { visible: false }, { ambient: false }]) {
    const { playback, state, game } = setup();
    const destination = game.board.hexes.find(hex => hex.x !== game.board.hexes[game.robberHex].x);
    const next = { ...state, game: { ...game, sequence: 11, robberHex: destination.id } };
    playback.update(next, false);
    playback.tick(0);
    const dx = game.board.hexes[game.robberHex].x - destination.x;
    assert.equal(playback.effects.robber.dx, dx);
    playback.tick(325);
    assert.equal(playback.effects.robber.dx, dx / 2);
    playback.update({ ...next, ...change }, false);
    playback.tick(420);
    assert.equal(playback.effects.robber, undefined);
    assert.equal(playback.busy, false);
    playback.update(next, false);
    assert.equal(playback.busy, false);
  }
});

test("a renderer taking over from SVG consumes the latest turn without replay", () => {
  const { playback, state, game } = setup();
  const latest = { ...state, game: { ...game, dice: [3, 3], sequence: 13 } };
  playback.seek(latest);
  playback.update(latest, false);
  playback.tick(120);
  assert.equal(playback.busy, false);
});
