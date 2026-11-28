/** Eight-player browser acceptance: node tests/baintpall-eight-player.mjs [http://localhost:3000] */
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const baseURL = process.env.BAINTPALL_BROWSER_URL ?? process.argv[2] ?? "http://localhost:3000";
const gameURL = new URL("/baintpall", baseURL).href;
const roomsURL = new URL("/api/baintpall/rooms", baseURL).href;
const timeout = 12_000;
const mouseSensitivity = 0.0025;
const desktop = { viewport: { width: 1360, height: 680 } };
const phone = { viewport: { width: 390, height: 480 }, isMobile: true, hasTouch: true };
const compact = { viewport: { width: 430, height: 360 } };
const errors = [];
const browser = await chromium.launch({
  channel: "chromium",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

async function openPlayer(name, profile) {
  const context = await browser.newContext({ ...profile, deviceScaleFactor: 1, serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  const player = { name, context, page, state: null, shots: 0, connections: 0 };
  page.on("pageerror", error => errors.push(`${name}: ${error.message}`));
  page.on("websocket", socket => {
    if (!/^\/api\/baintpall\/rooms\/[^/]+\/live$/.test(new URL(socket.url()).pathname)) return;
    player.connections += 1;
    socket.on("framereceived", ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === "snapshot") player.state = message.state;
      if (message.type === "shot") player.shots += 1;
    });
  });
  return player;
}

function member(observer, participant = observer) {
  return observer.state?.players.find(member => member.name === participant.name);
}

function relativeAngle(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function distance(first, second) {
  return Math.hypot(first.x - second.x, first.z - second.z);
}

async function centerOf(locator) {
  await expect(locator).toBeVisible({ timeout });
  const box = await locator.boundingBox();
  assert.ok(box, "The control has a hit area");
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

async function join(player, code, invitation) {
  const { page } = player;
  await page.bringToFront();
  const discovery = page.waitForResponse(response => response.url() === roomsURL && response.request().method() === "GET");
  await page.goto(invitation ? new URL(invitation, baseURL).href : gameURL, { waitUntil: "networkidle" });
  if (!invitation) await page.getByRole("button", { name: "Lobby beitreten", exact: true }).click();
  assert.ok((await discovery).ok(), "The join form has hydrated and loaded its lobby directory");
  const form = page.getByRole("form", { name: "Lobby beitreten", exact: true });
  const codeField = form.getByLabel("Raumcode");
  if (!invitation) await codeField.fill(code);
  await form.getByLabel("Name", { exact: true }).fill(player.name);
  await expect(codeField).toHaveValue(code, { timeout });
  await form.getByRole("button", { name: "Lobby beitreten", exact: true }).click();
}

async function selectMap(host, mapId) {
  const settings = host.page.getByRole("form", { name: "Lobby-Einstellungen" });
  await settings.getByLabel("Karte", { exact: true }).selectOption(mapId);
  await settings.getByRole("button", { name: "Einstellungen übernehmen", exact: true }).click();
  await expect.poll(() => host.state?.mapId, { timeout }).toBe(mapId);
}

async function startRound(host, players, mapId) {
  await host.page.getByRole("button", { name: "Runde starten", exact: true }).click();
  await expect.poll(() => players.every(({ state }) => state?.phase === "playing" && state.mapId === mapId), { timeout }).toBe(true);
  await Promise.all(players.map(async ({ page }) => {
    await expect(page.locator(".baintpall-arena canvas")).toBeVisible({ timeout });
    await expect(page.getByTestId("baintpall-minimap")).toHaveAttribute("data-map-id", mapId, { timeout });
  }));
}

async function activateMouse(host) {
  await host.page.bringToFront();
  const pointer = await centerOf(host.page.getByRole("button", { name: "Maussteuerung aktivieren", exact: true }));
  await host.page.mouse.click(pointer.x, pointer.y);
  await expect(host.page.locator(".baintpall-arena")).toHaveAttribute("data-mouse-mode", "locked", { timeout });
  return pointer;
}

async function moveAndFireTogether(host, mobile) {
  const hostStart = member(host);
  const mobileStart = member(host, mobile);
  const baselineShots = host.shots;
  const session = await mobile.context.newCDPSession(mobile.page);
  const touch = (type, touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
  const stick = { ...await centerOf(mobile.page.getByTestId("baintpall-joystick")), id: 1 };
  const forward = { ...stick, y: stick.y - 35 };
  const fire = { ...await centerOf(mobile.page.getByRole("button", { name: "Feuern", exact: true })), id: 2 };
  try {
    await Promise.all([host.page.keyboard.down("w"), touch("touchStart", [stick])]);
    await touch("touchMove", [forward]);
    await expect.poll(() => distance(member(host), hostStart) > 0.15 && distance(member(host, mobile), mobileStart) > 0.15, { timeout }).toBe(true);
    await host.page.keyboard.up("w");
    await touch("touchStart", [forward, fire]);
    const beforeDrag = member(host, mobile);
    await touch("touchMove", [forward, { ...fire, x: fire.x - 32 }]);
    await expect.poll(() => {
      const afterDrag = member(host, mobile);
      return host.shots > baselineShots && Math.abs(relativeAngle(beforeDrag.yaw, afterDrag.yaw)) > 0.05 && distance(beforeDrag, afterDrag) > 0.08;
    }, { timeout }).toBe(true);
  } finally {
    await host.page.keyboard.up("w");
    await touch("touchEnd", []);
    await session.detach();
  }
}

async function aimAndFire(host, target, pointer) {
  const origin = member(host);
  const opponent = member(host, target);
  const yaw = Math.atan2(origin.x - opponent.x, origin.z - opponent.z);
  const correction = relativeAngle(origin.yaw, yaw);
  if (Math.abs(correction) > mouseSensitivity) {
    pointer.x += Math.round(-correction / mouseSensitivity);
    await host.page.mouse.move(pointer.x, pointer.y);
  }
  await expect.poll(() => Math.abs(relativeAngle(member(host).yaw, yaw)), { timeout }).toBeLessThan(0.006);
  await host.page.mouse.down();
  await host.page.mouse.up();
}

async function finishRound(host, players, target, nextTarget, pointer) {
  const victimId = member(host, target).id;
  await aimAndFire(host, target, pointer);
  await expect.poll(() => member(host).score, { timeout }).toBe(1);
  assert.equal(member(host, target).alive, false);
  await expect(target.page.getByTestId("baintpall-respawn")).toBeVisible({ timeout });
  await expect.poll(() => member(host, target).alive, { timeout }).toBe(true);
  assert.equal(member(host, target).id, victimId);
  await aimAndFire(host, nextTarget, pointer);
  await expect.poll(() => players.every(({ state }) => state?.phase === "finished"), { timeout }).toBe(true);
  const winnerId = member(host).id;
  const scores = host.state.players.map(({ id, score }) => [id, score]);
  await Promise.all(players.map(async participant => {
    assert.equal(participant.state.winnerId, winnerId);
    assert.deepEqual(participant.state.players.map(({ id, score }) => [id, score]), scores);
    await expect(participant.page.getByTestId("baintpall-winner")).toHaveText(`${host.name} gewinnt`, { timeout });
    await expect(participant.page.getByTestId("baintpall-score").filter({ hasText: host.name }).locator("strong")).toHaveText("2", { timeout });
  }));
}

try {
  const players = await Promise.all([
    openPlayer("Desktop Host", desktop),
    openPlayer("iPhone Touch", phone),
    openPlayer("Android Touch", { ...phone, viewport: { width: 412, height: 480 } }),
    openPlayer("Desktop Ziel", compact),
    openPlayer("Desktop Drei", compact),
    openPlayer("Touch Drei", phone),
    openPlayer("Desktop Vier", compact),
    openPlayer("Touch Vier", phone),
  ]);
  const [host, mobile, reconnecting, target] = players;
  const nextTarget = players[5];
  await host.page.goto(baseURL);
  await host.page.getByRole("link", { name: /Baintpall/i }).click();
  await expect(host.page).toHaveURL(gameURL, { timeout });
  await host.page.waitForLoadState("networkidle");
  await host.page.getByRole("button", { name: "Lobby erstellen", exact: true }).click();
  const create = host.page.getByRole("form", { name: "Lobby erstellen", exact: true });
  await create.getByLabel("Name", { exact: true }).fill(host.name);
  await create.getByLabel("Punkteziel").fill("2");
  await create.getByLabel("Karte", { exact: true }).selectOption("lagerhalle");
  await create.getByRole("checkbox", { name: /In der Lobby-Liste anzeigen/ }).uncheck();
  await create.getByRole("button", { name: "Lobby erstellen", exact: true }).click();
  await expect(host.page.getByRole("heading", { name: "Lobby", exact: true })).toBeVisible({ timeout });
  const code = (await host.page.getByTestId("baintpall-room-code").innerText()).trim();
  const invite = await host.page.getByRole("link", { name: "Einladungslink", exact: true }).getAttribute("href");
  assert.ok(code && invite, "A room has both a manual code and an invitation");

  // Keep join order so both targets start in the host's half of the arena.
  for (const [index, participant] of players.slice(1).entries()) {
    await join(participant, code, index % 2 === 0 ? invite : null);
    await expect(participant.page.getByRole("heading", { name: "Lobby", exact: true })).toBeVisible({ timeout });
    await expect.poll(() => member(host, participant)?.connected, { timeout, message: `${participant.name} joined by WebSocket` }).toBe(true);
  }
  await expect.poll(() => host.state?.players.filter(player => player.connected).length, { timeout }).toBe(8);
  assert.equal(new Set(host.state.players.map(({ id }) => id)).size, 8);
  const ninth = await openPlayer("Neunter Gast", compact);
  await join(ninth, code, invite);
  await expect(ninth.page.getByRole("alert")).toHaveText("Dieser Raum ist voll.", { timeout });
  await ninth.context.close();

  await startRound(host, players, "lagerhalle");
  const beforeReload = member(host, reconnecting);
  const incomingConnections = reconnecting.connections;
  await reconnecting.page.reload();
  await expect.poll(() => reconnecting.connections, { timeout }).toBeGreaterThan(incomingConnections);
  await expect(reconnecting.page.getByTestId("baintpall-minimap")).toHaveAttribute("data-map-id", "lagerhalle", { timeout });
  await expect.poll(() => member(host, reconnecting)?.connected, { timeout }).toBe(true);
  assert.equal(member(host, reconnecting).id, beforeReload.id);

  const warehousePointer = await activateMouse(host);
  await moveAndFireTogether(host, mobile);
  await finishRound(host, players, target, nextTarget, warehousePointer);

  await host.page.getByRole("button", { name: "Zurück zur Lobby", exact: true }).click();
  await expect.poll(() => players.every(({ state }) => state?.phase === "lobby"), { timeout }).toBe(true);
  await selectMap(host, "doppelhof");
  await startRound(host, players, "doppelhof");
  const courtyardPointer = await activateMouse(host);
  await finishRound(host, players, target, nextTarget, courtyardPointer);

  assert.deepEqual(errors, [], "No participant has an uncaught browser error");
  console.log("PASS Baintpall: 8 mixed browser clients, denied ninth seat, touch/desktop input, reload and two synchronized results");
} finally {
  await browser.close();
}
