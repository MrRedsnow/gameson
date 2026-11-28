import assert from "node:assert/strict";
import test from "node:test";
import { PLAYER_COLORS, applyCatanAction, createCatanGame } from "../lib/catan.ts";

const seats = ["Anna", "Ben", "Clara", "David", "Eva", "Finn", "Greta", "Hugo"]
  .map((name, index) => ({ id: `p${index}`, name }));
const host = seats[0].id;
const colorByPlayer = (game) => new Map(game.players.map(({ id, color }) => [id, color]));

test("jeder Bewerber kann dieselbe Wunschfarbe gewinnen und alle acht Farben werden genau einmal vergeben", () => {
  const wishes = new Map(seats.map(({ id }) => [id, 1]));
  for (const [draw, winner] of seats.entries()) {
    const random = (size) => Math.min(draw, size - 1);
    const game = createCatanGame(seats, 12, random, host, "7-8", wishes);
    assert.equal(colorByPlayer(game).get(winner.id), 1);
    assert.deepEqual(game.players.map(({ color }) => color).sort((a, b) => a - b), PLAYER_COLORS.map((_, index) => index));
  }
});

test("freie Farben kommen auch in einer Dreierpartie aus der ganzen Palette und Einzelwünsche bleiben reserviert", () => {
  const players = seats.slice(0, 3);
  const wishes = new Map([[players[0].id, 6], [players[1].id, 6], [players[2].id, 7]]);
  const game = createCatanGame(players, 12, () => 0, host, "3-4", wishes);
  const colors = colorByPlayer(game);
  assert.equal(colors.get(players[0].id), 6);
  assert.equal(colors.get(players[2].id), 7);
  assert.ok(colors.get(players[1].id) >= 0 && colors.get(players[1].id) < 6);

  let reloaded = JSON.parse(JSON.stringify(game));
  for (const { id } of players) {
    reloaded = applyCatanAction(reloaded, id, { type: "map_vote", mapId: game.mapVote.id, accept: false }, () => 0);
  }
  assert.notEqual(reloaded.mapVote.id, game.mapVote.id);
  assert.deepEqual(colorByPlayer(reloaded), colors);
});

test("eine Online-Partie ohne Wünsche lost Farben aus und eine lokale Partie behält die Platzfarben", () => {
  const players = seats.slice(0, 3);
  const random = (size) => size - 1;
  const online = createCatanGame(players, 12, random, host, "3-4", new Map());
  assert.deepEqual(players.map(({ id }) => colorByPlayer(online).get(id)), [7, 6, 5]);
  const local = createCatanGame(players, 12, random);
  assert.deepEqual(players.map(({ id }) => colorByPlayer(local).get(id)), [0, 1, 2]);
});
