// Standalone check with the real controls and game engine. No server or vibration hardware required.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const { outputFiles } = await build({
  stdin: { resolveDir: root, loader: "tsx", contents: `
    import { createRoot } from "react-dom/client";
    import { flushSync } from "react-dom";
    import { EndTurnButton, useCatanInteractions, useLocalGameVibration } from "./components/catan/interactions";
    import { SettingsPanel } from "./components/catan/settings-panel";
    import { applyCatanAction, createCatanGame, catanView, emptyResources } from "./lib/catan";
    const root = createRoot(document.querySelector("main"));
    const params = new URLSearchParams(location.search);
    const players = ["Anna", "Bob"].map(name => ({ name, id: name }));
    let game = createCatanGame(players, 10, () => 0);
    game.phase = "main";
    game.turn = 1;
    delete game.mapVote;
    for (const player of game.players) player.resources = emptyResources(4);
    // The deterministic dice always roll two.
    const site = game.board.hexes.find(hex => hex.number === 2).vertices[0];
    window.positions = { settlement: site, city: site, road: game.board.vertices[site].edges[0] };
    if (params.has("setup")) {
      game.phase = "setup_settlement";
      game.turn = 0;
      if (params.get("setup") === "second") game.setupIndex = 3;
    }
    if (params.has("production")) {
      game.phase = "roll";
      Object.assign(game.board.vertices[site], { owner: params.get("production"), building: "settlement" });
    }
    window.ends = 0;
    window.pulses = [];
    Object.defineProperty(navigator, "vibrate", { value: params.has("unsupported") ? undefined : ms => window.pulses.push(ms) });
    if (params.has("blocked")) Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
    function App({ game, local, disabled, baseline }) {
      const interactions = useCatanInteractions(local ? null : catanView(game, "Anna"), baseline);
      useLocalGameVibration(local ? game : null);
      return <>
        <EndTurnButton disabled={disabled} hold={interactions.hold} onEnd={() => window.ends++} />
        <SettingsPanel open controls={{ no3d: true, view: "map" }} interactions={interactions}
          defaultMapTheme="classic" mapTheme={{ override: null }} timeOfDay={{ override: null }} />
      </>;
    }
    window.update = ({ actor = "Anna", move, ...props } = {}) => {
      if (move) game = applyCatanAction(game, actor, move, () => 0);
      flushSync(() => root.render(<App game={game} {...props} />));
    };
    window.update();
  ` },
  bundle: true, write: false, platform: "browser", jsx: "automatic", format: "iife",
});
const browser = await chromium.launch({ headless: true });
try {
  const errors = [];
  const page = await browser.newPage({ hasTouch: true, isMobile: true });
  const desktop = await browser.newPage();
  for (const target of [page, desktop]) {
    target.on("pageerror", (error) => errors.push(error.message));
    await target.route("http://127.0.0.1/**", (route) => route.fulfill({ contentType: "text/html", body: "<main></main>" }));
  }
  async function load(path = "", target = page) {
    await target.goto("http://127.0.0.1/" + path);
    await target.addStyleTag({ path: resolve(root, "components/catan/interactions.css") });
    await target.addScriptTag({ content: outputFiles[0].text });
  }
  await load("", desktop);
  await expect(desktop.getByRole("checkbox", { name: "Zugende absichern" })).not.toBeChecked();
  await expect(desktop.getByRole("checkbox", { name: "Vibration" })).not.toBeChecked();
  await desktop.close();
  await load();
  const end = page.getByRole("button", { name: "Zug beenden", exact: true });
  const hold = page.getByRole("checkbox", { name: "Zugende absichern" });
  const vibration = page.getByRole("checkbox", { name: "Vibration" });
  const otherReactions = page.getByRole("checkbox", { name: "Reaktionen anderer Spieler" });
  const ends = () => page.evaluate(() => window.ends);
  const pulses = () => page.evaluate(() => window.pulses);
  const update = (props) => page.evaluate((options) => window.update(options), props);
  const purchase = { move: { type: "buy_development" } };
  const positions = await page.evaluate(() => window.positions);
  const buildPiece = (building) => ({ move: { type: "build", building, position: positions[building] } });
  await expect(hold).toBeChecked();
  await expect(vibration).toBeChecked();
  await expect(otherReactions).toBeChecked();
  await end.tap();
  assert.equal(await ends(), 0, "A fresh touch device protects the turn by default");
  await update(purchase);
  assert.deepEqual(await pulses(), [12]);
  await hold.uncheck();
  await vibration.uncheck();
  await load();
  await expect(hold).not.toBeChecked();
  await expect(vibration).not.toBeChecked();
  await end.tap();
  assert.equal(await ends(), 1);
  await update(purchase);
  await update({ move: { type: "bank_trade", give: "wood", receive: "ore" } });
  await hold.check();
  await vibration.check();
  assert.deepEqual(await pulses(), []);
  await load();
  await expect(hold).toBeChecked();
  await expect(vibration).toBeChecked();
  await end.click();
  await end.tap();
  assert.equal(await ends(), 0, "A short tap or click cannot finish the turn");
  await end.press("Space");
  await end.press("Enter");
  assert.equal(await ends(), 0, "A short key press cannot finish the turn");
  await end.hover();
  await page.mouse.down();
  await expect(end).toHaveAttribute("data-holding", "true");
  assert.equal(await end.evaluate(el => getComputedStyle(el, "::after").animationName), "catan-hold-progress");
  await page.mouse.move(500, 300);
  await page.mouse.up();
  assert.equal(await ends(), 0, "Moving outside cancels the hold");
  await end.focus();
  await page.keyboard.down("Space");
  await page.keyboard.press("Escape");
  await page.keyboard.up("Space");
  assert.equal(await ends(), 0, "Escape cancels the hold");
  await page.keyboard.down("Enter");
  await update({ disabled: true });
  await page.keyboard.up("Enter");
  await page.waitForTimeout(800);
  assert.equal(await ends(), 0, "Early release, leaving the button, Escape and a disabled action cancel the timer");
  await update();
  await end.press("Enter", { delay: 800 });
  assert.equal(await ends(), 1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await end.hover();
  await page.mouse.down();
  assert.equal(await end.evaluate(el => getComputedStyle(el, "::after").animationName), "none");
  await expect.poll(ends).toBe(2);
  await page.mouse.up();
  assert.equal(await ends(), 2);
  const cdp = await page.context().newCDPSession(page);
  const box = await end.boundingBox();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
  await expect.poll(ends).toBe(3);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  assert.equal(await ends(), 3);

  await update(purchase);
  await update();
  await update({ ...purchase, baseline: 1 });
  await update();
  assert.deepEqual(await pulses(), [12], "Neither identical snapshots nor a reconnect replay a purchase");
  await update({ actor: "Bob", move: { type: "offer_trade", toId: "Anna", give: {}, receive: { wood: 1 } } });
  assert.deepEqual(await pulses(), [12, 18]);
  await load();
  await update({ move: { type: "end_turn" } });
  await update({ actor: "Bob", move: { type: "roll" } });
  assert.deepEqual(await pulses(), [], "Another player's turn is silent");
  await update({ actor: "Bob", move: { type: "end_turn" } });
  assert.deepEqual(await pulses(), [24], "The online player is notified at the start of their turn");
  await load("?production=Anna");
  await update({ move: { type: "roll" } });
  await update();
  assert.deepEqual(await pulses(), [12], "The dice payout pulses once");
  await update(buildPiece("city"));
  assert.deepEqual(await pulses(), [12, 16], "An upgrade and its payment give a single pulse");
  await update({ move: { type: "end_turn" } });
  await update({ actor: "Bob", move: { type: "roll" } });
  assert.deepEqual(await pulses(), [12, 16, 12], "Two resources from another player's roll give one pulse");
  await load("?production=Bob");
  await update({ move: { type: "roll" } });
  await update({ move: { type: "end_turn" } });
  await update({ actor: "Bob", move: { type: "roll" } });
  await update({ actor: "Bob", ...buildPiece("road") });
  assert.deepEqual(await pulses(), [], "Other players' resources and construction are silent");
  await load("?setup=second");
  await update(buildPiece("settlement"));
  assert.deepEqual(await pulses(), [16], "Starting resources and a free settlement share one pulse");
  await update(buildPiece("road"));
  assert.deepEqual(await pulses(), [16, 24], "The last setup road and the first turn share one pulse");
  await load("?setup");
  await update(buildPiece("settlement"));
  await update(buildPiece("road"));
  assert.deepEqual(await pulses(), [16, 16], "An online player feels both free placements without a payment receipt");
  await load("?setup");
  await update({ local: true });
  await expect(otherReactions).toHaveCount(0);
  await update({ local: true, ...buildPiece("settlement") });
  await update({ local: true, ...buildPiece("road") });
  assert.deepEqual(await pulses(), [16, 24], "A free build followed by a road and handoff gives one pulse per action");
  await load();
  await update({ local: true });
  await update({ local: true, move: { type: "bank_trade", give: "wood", receive: "ore" } });
  await update({ local: true, move: { type: "end_turn" } });
  assert.deepEqual(await pulses(), [12, 24], "Local trade gains and turn handoffs each pulse once");
  await load("?blocked");
  await expect(hold).toBeChecked();
  await expect(vibration).toBeChecked();
  await otherReactions.uncheck();
  await vibration.uncheck();
  await update(purchase);
  await expect(otherReactions).not.toBeChecked();
  assert.deepEqual(await pulses(), [], "Opting out still works when storage is unavailable");
  await load("?unsupported");
  await expect(vibration).toHaveCount(0);
  await expect(hold).toBeChecked();
  await update(purchase);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
