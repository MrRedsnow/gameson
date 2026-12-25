// Start the local Worker with npm run dev -- --port 3189, then run node tests/catan-map-ping-browser.mjs.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { openSettings } from "./catan-settings-helpers.mjs";

const baseURL = process.env.CATAN_QA_URL ?? "http://localhost:3189";
const browser = await chromium.launch();
const seats = [];
const errors = [];
const toggle = ".catan-map-ping-toggle";

async function post(page, data, session) {
  const response = await page.request.post("/api/catan", {
    headers: session && { Authorization: `Bearer ${session.token}` },
    data: { ...data, lobbyId: session?.lobbyId },
  });
  const body = await response.json();
  assert.equal(response.status(), 200, `${data.action}: ${body.error}`);
  return body;
}

async function snapshot() {
  const { page, session } = seats[0];
  const response = await page.request.get(`/api/catan?lobby=${session.lobbyId}`, {
    headers: { Authorization: `Bearer ${session.token}` },
  });
  assert.equal(response.status(), 200);
  return response.json();
}

async function command(seat, action, extra = {}) {
  const { lobby } = await snapshot();
  return post(seat.page, { action, revision: lobby.revision, ...extra }, seat.session);
}

async function join(playerName) {
  const page = await browser.newPage({ baseURL, hasTouch: true, serviceWorkers: "block" });
  const host = seats[0];
  const { session, state } = await post(page, host
    ? { action: "join", code: host.session.lobbyId, playerName }
    : { action: "create", name: `Ping ${Date.now()}`, playerName });
  const received = [];
  seats.push({ page, session, received, ...state.me });
  if (!host) await command(seats[0], "settings", { discoverable: false });
  page.on("pageerror", error => errors.push(error.message));
  page.on("websocket", socket => {
    if (new URL(socket.url()).pathname !== "/api/catan/live") return;
    socket.on("framereceived", ({ payload }) => {
      const event = JSON.parse(String(payload));
      if (event.type === "map_ping") received.push(event);
    });
  });
}

async function openBoard({ page, session }, view, viewport) {
  await page.setViewportSize(viewport);
  await page.addInitScript(({ session, view }) => {
    localStorage.setItem("gameson-catan-session-v1", JSON.stringify(session));
    localStorage.setItem("catan-island-view", view);
  }, { session, view });
  await page.goto(`/catan?lobby=${session.lobbyId}`);
  await expect(page.locator(".catan-board-viewport")).toHaveAttribute("data-renderer", view === "simple" ? "3d" : "webgl", { timeout: 30000 });
  await expect(page.locator(toggle)).toBeEnabled();
}

async function cleanUp() {
  if (!seats.length) return;
  const { game } = await snapshot();
  if (game) for (const seat of seats) {
    const { state } = await command(seat, "abortVote", { gameId: game.id, vote: true });
    if (!state.game) break;
  }
  for (const seat of [...seats].reverse()) await command(seat, "leave");
}

// Pick an exposed settlement spot so an accidental build selection would be observable.
async function settlementPoint(page) {
  const point = await page.locator("[data-catan-build-target] > circle:first-child").evaluateAll(circles => circles
    .map(circle => {
      const { x, y } = new DOMPoint(circle.cx.baseVal.value, circle.cy.baseVal.value).matrixTransform(circle.getScreenCTM());
      return { x: Math.round(x), y: Math.round(y) };
    })
    .sort((a, b) => Math.hypot(a.x - innerWidth / 2, a.y - innerHeight / 2) - Math.hypot(b.x - innerWidth / 2, b.y - innerHeight / 2))
    .find(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-catan-build-target]")));
  assert.ok(point, "Expected a reachable settlement spot");
  return point;
}

async function checkPosition(marker, world) {
  await expect.poll(() => marker.evaluate((element, point) => {
    const { x, y } = new DOMPoint(point.x, point.y).matrixTransform(document.querySelector("[data-catan-ground]").getScreenCTM());
    const box = element.getBoundingClientRect();
    return Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y);
  }, world), { timeout: 2000 }).toBeLessThan(3);
}

try {
  await join("Anna");
  await join("Ben");
  const { state } = await command(seats[0], "start");
  for (const seat of seats) {
    await command(seat, "move", { move: { type: "map_vote", mapId: state.game.mapVote.id, accept: true } });
  }
  const before = await snapshot();
  assert.equal(before.game.phase, "setup_settlement");
  const sender = seats.find(seat => seat.id === before.game.players[before.game.currentPlayer].id);
  const other = seats.find(seat => seat !== sender);
  await Promise.all([
    openBoard(sender, "map", { width: 390, height: 844 }),
    openBoard(other, "simple", { width: 1024, height: 768 }),
  ]);
  const { page } = sender;
  const button = page.locator(toggle);
  const build = page.locator(".catan-placement-actions .catan-primary");
  await expect(build).toBeDisabled();
  await button.tap();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await button.tap();
  await expect(button).toHaveAttribute("aria-pressed", "false");

  const start = await settlementPoint(page);
  const board = page.locator("svg.catan-board");
  const viewBox = await board.getAttribute("viewBox");
  await button.tap();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 45, start.y + 20, { steps: 5 });
  await page.mouse.up();
  await expect(board).not.toHaveAttribute("viewBox", viewBox);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".catan-map-ping")).toHaveCount(0);
  await expect(build).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-pressed", "false");

  const point = await settlementPoint(page);
  await button.tap();
  const world = await page.locator("[data-catan-ground]").evaluate((ground, point) => {
    const { x, y } = new DOMPoint(point.x, point.y).matrixTransform(ground.getScreenCTM().inverse());
    return { x, y };
  }, point);
  await page.touchscreen.tap(point.x, point.y);
  const selector = `.catan-map-ping[data-player-id="${sender.id}"]`;
  await Promise.all(seats.map(async ({ page }) => {
    const marker = page.locator(selector);
    await expect(marker.locator("bdi")).toBeVisible();
    await expect(marker.locator("bdi")).toHaveText(sender.name);
    await checkPosition(marker, world);
  }));
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(build).toBeDisabled();
  assert.equal(other.received.length, 1);
  assert.equal(other.received[0].playerId, sender.id);
  assert.equal(other.received[0].gameId, before.game.id);
  assert.deepEqual(sender.received, []);

  // The receiving camera can move independently while the ping is visible.
  await other.page.locator(".catan-board-viewport").press("+");
  await expect(other.page.locator(".catan-board")).not.toHaveAttribute("data-zoom", "1");
  await checkPosition(other.page.locator(selector), world);
  await page.touchscreen.tap(point.x, point.y);
  await expect(build).toBeEnabled();
  await Promise.all(seats.map(({ page }) => expect(page.locator(".catan-map-ping")).toHaveCount(0, { timeout: 6000 })));

  // Keyboard pings also work out of turn. Muting incoming reactions hides
  // the marker without preventing delivery or affecting an existing selection.
  const panel = await openSettings(page);
  await panel.getByRole("checkbox", { name: "Reaktionen anderer Spieler" }).uncheck();
  await panel.getByRole("button", { name: "Menü schließen" }).click();
  const peerButton = other.page.locator(toggle);
  await peerButton.press("Enter");
  await expect(other.page.locator(".catan-map-ping-target")).toBeFocused();
  await other.page.keyboard.press("ArrowRight");
  await other.page.keyboard.press("Enter");
  await expect(peerButton).toBeFocused();
  await expect(other.page.locator(".catan-map-ping bdi")).toHaveText(other.name);
  await expect.poll(() => sender.received.length).toBe(1);
  await expect(page.locator(".catan-map-ping")).toHaveCount(0);
  await expect(build).toBeEnabled();
  const after = await snapshot();
  assert.equal(after.lobby.revision, before.lobby.revision);
  assert.deepEqual(after.game, before.game);
  assert.deepEqual(errors, []);
  console.log("Catan map pings passed across live 2D and 3D boards.");
} finally {
  try { await cleanUp(); } finally { await browser.close(); }
}
