import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createBoard } from "../lib/catan.ts";

const { outputFiles } = await build({
  entryPoints: [resolve(import.meta.dirname, "../components/catan/longest-route.tsx")],
  bundle: true, write: false, platform: "node", packages: "external", format: "iife", globalName: "api", jsx: "automatic",
});
const { LongestRoute } = runInNewContext(outputFiles[0].text + ";api", { require: createRequire(import.meta.url) });
const render = (game, tilted = false, active = true) => renderToStaticMarkup(
  createElement("svg", null, createElement(LongestRoute, { game, active, tilted })),
);
const highlighted = (markup) => [...markup.matchAll(/data-catan-route-edge="(\d+)"/g)].map((match) => Number(match[1]));

// The six edges of the central hex and a road extending from its north corner.
function loop() {
  const board = createBoard(() => 0);
  for (const edge of board.edges) if (edge.hexes.includes(9) || edge.id === 21) edge.owner = "alice";
  return { board, longestRoad: "alice" };
}

test("A loop with a tail lights up in contiguous order, following the direction of each road", () => {
  const game = loop();
  const html = render(game);
  assert.deepEqual(highlighted(html), [21, 22, 36, 41, 40, 39, 26]);
  // Edges 41, 40 and 39 have their board endpoints in reverse traversal order.
  const origins = [...html.matchAll(/transform="translate\(([^ ]+) ([^)]+)\) rotate/g)].map(([, x, y]) => [Number(x), Number(y)]);
  assert.deepEqual(origins, [8, 18, 19, 29, 32, 31, 21].map((id) => {
    const { x, y } = game.board.vertices[id];
    return [x, y];
  }));
  assert.deepEqual(highlighted(render({ ...game, longestRoad: null })), []);
});

test("Tied branches show one exact path. Enemy buildings cut it shorter and a lost award clears it", () => {
  const game = loop();
  for (const id of [23, 25, 37, 44, 53]) game.board.edges[id].owner = "alice";
  assert.deepEqual(highlighted(render(game)), [21, 22, 36, 41, 40, 39, 25]);
  Object.assign(game.board.vertices[18], { owner: "bob", building: "settlement" });
  assert.deepEqual(highlighted(render(game)), [22, 36, 41, 40, 39, 25]);
  Object.assign(game.board.vertices[29], { owner: "bob", building: "city" });
  assert.equal(render(game), "<svg></svg>");
});

test("The gold edges sit outside the paint, keep the same route when tilted or paused and ignore input", () => {
  const game = loop();
  for (const tilted of [true, false]) {
    const html = render(game, tilted, false);
    assert.match(html, /aria-hidden="true" pointer-events="none" fill="none"/);
    assert.match(html, /data-active="false"/);
    assert.deepEqual(highlighted(html), highlighted(render(game)));
    const marks = [...html.matchAll(/class="catan-route-gold" d="M[\d.]+ ([\d.]+)H[\d.]+ M[\d.]+ (-[\d.]+)H/g)];
    assert.equal(marks.length, 7);
    for (const [, left, right] of marks) {
      assert.equal(Number(left), -Number(right));
      assert.ok(Number(left) - 1.2 >= (tilted ? 3.75 : 3));
    }
  }
});
