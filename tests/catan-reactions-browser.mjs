// Start the local Worker with npm run dev -- --port 3189, then run node tests/catan-reactions-browser.mjs.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { PLAYER_COLORS } from "../lib/catan.ts";
import { openSettings } from "./catan-settings-helpers.mjs";

const baseURL = "http://localhost:3189";
const browser = await chromium.launch();
const seats = [];
const errors = [];
const reactions = ["angry", "smug", "despair", "pleading", "cheer", "love"];
const flight = ".catan-reaction-flight";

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

async function join(playerName, view, taps) {
  const page = await browser.newPage({ baseURL, viewport: { width: 900, height: 720 }, serviceWorkers: "block" });
  const host = seats[0];
  const { session, state } = await post(page, host
    ? { action: "join", code: host.session.lobbyId, playerName }
    : { action: "create", name: `Reactions ${Date.now()}`, playerName });
  const received = [];
  seats.push({ page, session, view, taps, received, ...state.me });
  if (!host) await command(seats[0], "settings", { discoverable: false });
  page.on("pageerror", error => errors.push(`${playerName}: ${error.message}`));
  page.on("websocket", socket => {
    if (new URL(socket.url()).pathname !== "/api/catan/live") return;
    socket.on("framereceived", ({ payload }) => {
      const event = JSON.parse(String(payload));
      if (event.type === "reaction") received.push(event);
    });
  });
  await page.addInitScript(({ session, view }) => {
    localStorage.setItem("gameson-catan-session-v1", JSON.stringify(session));
    localStorage.setItem("catan-island-view", view);
  }, { session, view });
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

async function checkReactionPreference() {
  const [anna, ben, clara] = seats;
  const panel = await openSettings(ben.page);
  const option = panel.getByRole("checkbox", { name: "Reaktionen anderer Spieler", exact: true });
  const close = panel.getByRole("button", { name: "Menü schließen", exact: true });
  const picker = ben.page.locator("button.catan-reaction-toggle");
  const fromAnna = ben.page.locator(`${flight}[data-player-id="${anna.id}"]`);
  const send = reaction => anna.page.locator(`.catan-reaction-picker button[data-reaction="${reaction}"]`).click();

  // Disable while Anna's balloon is in flight. Clara should still see it.
  await expect(option).toBeChecked();
  await expect(fromAnna).toHaveCount(1);
  await option.uncheck();
  await expect(fromAnna).toHaveCount(0, { timeout: 1000 });
  await expect(clara.page.locator(`${flight}[data-reaction="love"] bdi`)).toHaveText(anna.name);
  await close.click();

  // Ben can still send and see his own reactions while hiding incoming ones.
  await picker.click();
  await send("smug");
  await ben.page.locator('.catan-reaction-picker button[data-reaction="cheer"]').click();
  await Promise.all(seats.map(({ page }) => expect(page.locator(`${flight}[data-reaction="cheer"] bdi`)).toHaveText(ben.name)));
  await expect(clara.page.locator(`${flight}[data-reaction="smug"] bdi`)).toHaveText(anna.name);
  await expect(fromAnna).toHaveCount(0);

  await ben.page.reload();
  await expect(picker).toBeEnabled({ timeout: 30000 });
  await openSettings(ben.page);
  await expect(option).not.toBeChecked();
  await close.click();
  const before = ben.received.length;
  await send("pleading");
  // Wait for delivery before checking absence so a slow WebSocket cannot pass this test.
  await expect.poll(() => ben.received.length).toBe(before + 1);
  await expect(clara.page.locator(`${flight}[data-reaction="pleading"] bdi`)).toHaveText(anna.name);
  await expect(fromAnna).toHaveCount(0);

  await openSettings(ben.page);
  await option.check();
  await close.click();
  await expect(fromAnna).toHaveCount(0);
  await send("angry");
  await expect(ben.page.locator(`${flight}[data-reaction="angry"] bdi`)).toHaveText(anna.name);
}

try {
  await join("Anna", "map", ["angry", "angry", "despair"]);
  await join("Ben", "map", ["smug", "pleading"]);
  await join("Clara", "simple", ["cheer", "love"]);
  const { state } = await command(seats[0], "start");
  for (const seat of seats) {
    await command(seat, "move", { move: { type: "map_vote", mapId: state.game.mapVote.id, accept: true } });
  }
  const before = await snapshot();
  assert.equal(before.game.phase, "setup_settlement");
  await Promise.all(seats.map(async ({ page, session, view }) => {
    await page.goto(`/catan?lobby=${session.lobbyId}`);
    await expect(page.locator(".catan-board-viewport")).toHaveAttribute("data-renderer", view === "simple" ? "3d" : "webgl", { timeout: 30000 });
    await page.locator("button.catan-reaction-toggle").click();
    const choices = page.locator(".catan-reaction-picker button[data-reaction]");
    assert.deepEqual((await choices.evaluateAll(buttons => buttons.map(button => button.dataset.reaction))).sort(), [...reactions].sort());
  }));
  await Promise.all(seats.map(async ({ page, taps }) => {
    for (const reaction of taps) await page.locator(`.catan-reaction-picker button[data-reaction="${reaction}"]`).click();
  }));

  const expected = seats.flatMap(({ id, name, taps }) => {
    const color = PLAYER_COLORS[before.game.players.find(player => player.id === id).color];
    return taps.map(reaction => [id, reaction, name, color]);
  });
  // Every tap is visible exactly once on every screen, even for the player who sent it.
  await Promise.all(seats.map(async ({ page, id, received, view }) => {
    const flights = page.locator(flight);
    await expect(flights).toHaveCount(expected.length);
    const shown = await flights.evaluateAll(nodes => nodes.map(node => [
      node.dataset.playerId, node.dataset.reaction, node.querySelector("bdi")?.textContent,
      getComputedStyle(node).getPropertyValue("--player-color").trim(),
    ]));
    assert.deepEqual(shown.sort(), [...expected].sort());
    const remote = expected.filter(([playerId]) => playerId !== id);
    assert.deepEqual(received.map(event => [event.gameId, event.playerId, event.reaction]).sort(),
      remote.map(([playerId, reaction]) => [before.game.id, playerId, reaction]).sort());
    await expect(page.locator(".catan-reaction-picker")).toBeVisible();
    if (view === "simple" || page === seats[0].page) {
      await page.waitForTimeout(1700);
      await page.screenshot({ path: `.wrangler/catan-reactions/multiplayer${view === "simple" ? "-3d" : ""}.png` });
    }
    await expect(flights).toHaveCount(0, { timeout: 12000 });
  }));
  // Recipients see the same reaction without opening their own picker.
  await Promise.all(seats.slice(1).map(({ page }) => page.locator("button.catan-reaction-toggle").click()));
  await seats[0].page.locator('.catan-reaction-picker button[data-reaction="love"]').click();
  await Promise.all(seats.slice(1).map(async ({ page }) => {
    await expect(page.locator(".catan-reaction-picker")).toHaveCount(0);
    await expect(page.locator(`${flight}[data-reaction="love"] bdi`)).toHaveText("Anna");
  }));
  await checkReactionPreference();
  const phone = seats[1].page;
  await expect(phone.locator(flight)).toHaveCount(0);
  await phone.setViewportSize({ width: 320, height: 568 });
  await phone.emulateMedia({ reducedMotion: "reduce" });
  const trigger = phone.getByRole("button", { name: "Reaktionen", exact: true });
  const speaker = await phone.locator(".catan-sound-toggle").boundingBox();
  const anchor = await trigger.boundingBox();
  assert.ok(anchor.x + anchor.width <= speaker.x && Math.abs(anchor.y - speaker.y) < 1);
  await trigger.press("Enter");
  const buttons = phone.locator(".catan-reaction-picker button");
  await expect(buttons.first()).toBeFocused();
  for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });
  await phone.keyboard.press("ArrowLeft");
  await expect(buttons.last()).toBeFocused();
  await phone.keyboard.press("Enter");
  await expect(phone.locator(flight)).toHaveCSS("animation-name", "none");
  await phone.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(phone.locator(flight)).toHaveCount(0);
  const after = await snapshot();
  assert.equal(after.lobby.revision, before.lobby.revision);
  assert.deepEqual(after.game, before.game);
  assert.deepEqual(errors, []);
  console.log("Catan reactions passed across three live players in 2D and 3D.");
} finally {
  try { await cleanUp(); } finally { await browser.close(); }
}
