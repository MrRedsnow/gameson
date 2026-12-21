/** Live desktop and touch smoke: node tests/baintpall-browser.mjs [http://localhost:3000] */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { BAINTPALL_MARKERS } from "../lib/baintpall.ts";

const baseURL = process.env.BAINTPALL_BROWSER_URL ?? process.argv[2] ?? "http://localhost:3000";
const gameURL = new URL("/baintpall", baseURL).href;
const roomsURL = new URL("/api/baintpall/rooms", baseURL).href;
const desktopName = `Desktop ${randomUUID().slice(0, 8)}`;
const discoveryTimeout = 12_000;
const browser = await chromium.launch({
  channel: "chromium",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const pageErrors = [];
const mouseSensitivity = 0.0025;

async function device(options, name) {
  const context = await browser.newContext({ ...options, serviceWorkers: "block" });
  const page = await context.newPage();
  const device = { context, page, state: null, shots: [] };
  page.on("pageerror", (error) => pageErrors.push(`${name}: ${error.message}`));
  page.on("websocket", (socket) => {
    if (!/^\/api\/baintpall\/rooms\/[^/]+\/live$/.test(new URL(socket.url()).pathname)) return;
    socket.on("framereceived", ({ payload }) => {
      try {
        const message = JSON.parse(payload);
        if (message.type === "snapshot") device.state = message.state;
        if (message.type === "shot") device.shots.push(message);
      } catch {
        // Only JSON snapshots from the game are relevant here.
      }
    });
  });
  return device;
}

function player(device, name) {
  return device.state?.players.find((entry) => entry.name === name);
}

function listedRoom(page, hostName) {
  return page.getByRole("form", { name: "Lobby beitreten", exact: true }).getByRole("button", { name: new RegExp(hostName) });
}

async function joinByInvitation(device, invitation, code, name) {
  await device.page.goto(new URL(invitation, baseURL).href);
  const joinForm = device.page.getByRole("form", { name: "Lobby beitreten", exact: true });
  await expect(joinForm.getByLabel("Raumcode")).toHaveValue(code);
  await expect(device.page.getByRole("form", { name: "Lobby erstellen", exact: true })).toHaveCount(0);
  await joinForm.getByLabel("Name", { exact: true }).fill(name);
  await joinForm.getByRole("button", { name: "Lobby beitreten", exact: true }).click();
  await expect(device.page.getByRole("heading", { name: "Lobby", exact: true })).toBeVisible();
}

function teamSizes(device) {
  return ["orange", "blue"].map((team) => device.state?.players.filter((entry) => entry.team === team).length ?? 0);
}

function distance(first, second) {
  return Math.hypot(first.x - second.x, first.z - second.z);
}

function angleBetween(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

async function centerOf(locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  assert.ok(box, "The control has a hit area");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function checkMatchHud(page) {
  const match = page.locator(".baintpall-match");
  const header = match.locator(".baintpall-match-header");
  const canvas = match.locator(".baintpall-arena canvas");
  const [viewport, hud, arena] = await Promise.all([match.boundingBox(), header.boundingBox(), canvas.boundingBox()]);
  assert.ok(viewport && hud && arena, "The viewport, HUD, and canvas are visible");
  for (const dimension of ["x", "y", "width", "height"]) {
    assert.ok(Math.abs(viewport[dimension] - arena[dimension]) <= 1, "The canvas fills the viewport beneath the HUD");
  }
  assert.ok(Math.abs(hud.x + hud.width / 2 - viewport.x - viewport.width / 2) <= 1, "The HUD is horizontally centered");
  assert.ok(hud.x >= viewport.x && hud.x + hud.width <= viewport.x + viewport.width &&
    hud.y >= viewport.y && hud.y + hud.height <= viewport.y + viewport.height, "The HUD fits inside the viewport");
  const shape = await header.evaluate((element) => {
    const background = getComputedStyle(element, "::before");
    return { content: background.content, clipPath: background.clipPath };
  });
  assert.notEqual(shape.content, "none", "The HUD has a visible background pseudo-element");
  assert.match(shape.clipPath, /^polygon\(/, "The HUD background uses a polygon clip path");
  return { viewport, hud };
}

async function checkMobileMatchHud(page) {
  const { hud } = await checkMatchHud(page);
  for (const control of [
    page.getByRole("img", { name: "Minikarte", exact: true }),
    page.getByRole("group", { name: "Bewegungsjoystick", exact: true }),
    page.getByRole("button", { name: "Feuern", exact: true }),
  ]) {
    await expect(control).toBeInViewport({ ratio: 0.99 });
    const rect = await control.boundingBox();
    assert.ok(rect, `${control} is visible`);
    assert.ok(rect.x + rect.width <= hud.x || hud.x + hud.width <= rect.x ||
      rect.y + rect.height <= hud.y || hud.y + hud.height <= rect.y, `The HUD leaves ${control} unobstructed`);
  }
}

async function checkMatchFooter(page) {
  const info = page.getByRole("button", { name: /Spielinfo und Rechtliches/ });
  const footer = page.locator(".baintpall-match footer");
  await expect(footer).toBeHidden();
  await info.click();
  for (const name of ["Datenschutz", "Nutzungsbedingungen"]) {
    const link = footer.getByRole("link", { name, exact: true });
    await expect(link).toBeInViewport({ ratio: 1 });
    await expect(link).toHaveAttribute("target", "_blank");
  }
  await info.click();
  await expect(footer).toBeHidden();
}

async function turn(page, pointer, radians) {
  pointer.x += Math.round(-radians / mouseSensitivity);
  await page.mouse.move(pointer.x, pointer.y);
}

async function facePoint(desktop, pointer, target) {
  const shooter = player(desktop, desktopName);
  const targetYaw = Math.atan2(shooter.x - target.x, shooter.z - target.z);
  const correction = angleBetween(shooter.yaw, targetYaw);
  if (Math.abs(correction) > mouseSensitivity) await turn(desktop.page, pointer, correction);
  await expect.poll(() => Math.abs(angleBetween(player(desktop, desktopName).yaw, targetYaw))).toBeLessThan(0.006);
}

async function walkToward(desktop, pointer, target) {
  const start = player(desktop, desktopName);
  const travel = distance(start, target);
  if (travel < 0.45) return;
  await facePoint(desktop, pointer, target);
  await desktop.page.keyboard.down("w");
  try {
    await expect.poll(() => distance(start, player(desktop, desktopName)), { intervals: [50], timeout: 8000 })
      .toBeGreaterThan(travel - 0.35);
  } finally {
    await desktop.page.keyboard.up("w");
  }
}

try {
  const desktop = await device({ viewport: { width: 1280, height: 820 } }, "Desktop");
  const mobile = await device({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  }, "Handy");
  await mobile.page.addInitScript(() => {
    Object.defineProperty(Element.prototype, "requestFullscreen", { configurable: true, value: undefined });
  });
  const observer = await device({ viewport: { width: 850, height: 700 } }, "Lobby-Liste");
  const isDiscovery = (request) => request.url() === roomsURL && request.method() === "GET";
  let discoveryRequests = 0;
  const countDiscovery = (request) => {
    if (isDiscovery(request)) discoveryRequests += 1;
  };
  observer.page.on("request", countDiscovery);
  await observer.page.bringToFront();
  await observer.page.goto(gameURL, { waitUntil: "networkidle" });
  const observerCreateChoice = observer.page.getByRole("button", { name: "Lobby erstellen", exact: true });
  const observerJoinChoice = observer.page.getByRole("button", { name: "Lobby beitreten", exact: true });
  const observerCreateForm = observer.page.getByRole("form", { name: "Lobby erstellen", exact: true });
  const observerJoinForm = observer.page.getByRole("form", { name: "Lobby beitreten", exact: true });
  await expect(observerCreateChoice).toBeVisible();
  await expect(observerJoinChoice).toBeVisible();
  await expect(observerCreateForm).toHaveCount(0);
  await expect(observerJoinForm).toHaveCount(0);
  assert.equal(discoveryRequests, 0, "The entry choices do not load the lobby directory");
  observer.page.off("request", countDiscovery);

  const firstDiscovery = observer.page.waitForResponse((response) => isDiscovery(response.request()));
  await observerJoinChoice.click();
  await expect(observer.page.getByRole("heading", { name: "Offene Lobbys" })).toBeVisible();
  await expect(observerJoinForm).toBeVisible();
  await expect(observerCreateForm).toHaveCount(0);
  assert.ok((await firstDiscovery).ok(), "Available rooms load when opening the join form");
  await expect(listedRoom(observer.page, desktopName)).toHaveCount(0);

  await desktop.page.goto(baseURL);
  await desktop.page.getByRole("button", { name: "Ohne Konto fortfahren" }).click();
  await desktop.page.getByRole("link", { name: /baintpall/i }).click();
  await expect(desktop.page.getByRole("heading", { name: "Baintpall", exact: true })).toBeVisible();
  await desktop.page.waitForLoadState("networkidle");
  await desktop.page.getByRole("button", { name: "Lobby erstellen", exact: true }).click();
  const createForm = desktop.page.getByRole("form", { name: "Lobby erstellen", exact: true });
  await expect(createForm.getByRole("checkbox", { name: /In der Lobby-Liste anzeigen/ })).toBeChecked();
  await createForm.getByLabel("Name", { exact: true }).fill(desktopName);
  await createForm.getByLabel("Punkteziel").fill("2");
  await createForm.getByRole("button", { name: "Lobby erstellen", exact: true }).click();
  await expect(desktop.page.getByRole("heading", { name: "Lobby", exact: true })).toBeVisible();
  const roomCode = (await desktop.page.getByTestId("baintpall-room-code").innerText()).trim();
  assert.ok(roomCode, "Room code is shown in the lobby");

  await expect(listedRoom(observer.page, desktopName)).toBeVisible({ timeout: discoveryTimeout });
  await mobile.page.goto(gameURL, { waitUntil: "networkidle" });
  await mobile.page.bringToFront();
  await mobile.page.getByRole("button", { name: "Lobby beitreten", exact: true }).click();
  const joinForm = mobile.page.getByRole("form", { name: "Lobby beitreten", exact: true });
  const codeInput = joinForm.getByLabel("Raumcode");
  await expect(codeInput).toHaveValue("");
  const publicRoom = listedRoom(mobile.page, desktopName);
  await expect(publicRoom).toBeVisible({ timeout: discoveryTimeout });
  await publicRoom.click();
  await expect(codeInput).toHaveValue(roomCode);
  const joinName = joinForm.getByLabel("Name", { exact: true });
  await expect(joinName).toBeFocused();
  await joinName.fill("Handy");
  await joinForm.getByRole("button", { name: "Lobby beitreten", exact: true }).click();
  await expect(mobile.page.getByRole("heading", { name: "Lobby", exact: true })).toBeVisible();
  assert.ok(await mobile.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "The portrait lobby fits the phone viewport");
  await expect(listedRoom(observer.page, desktopName)).toContainText("2 von 8 Plätzen belegt", { timeout: discoveryTimeout });
  const start = desktop.page.getByRole("button", { name: "Runde starten", exact: true });
  await expect(start).toBeEnabled();
  const guestStart = mobile.page.getByRole("button", { name: "Runde starten", exact: true });
  assert.equal(await guestStart.count() > 0 && await guestStart.isEnabled(), false, "Only the host can start");
  for (const { page } of [desktop, mobile]) {
    await expect(page.getByRole("button", { name: /Spielansicht/ })).toHaveCount(0);
  }
  await start.click();
  await expect.poll(() => [desktop.state?.phase, mobile.state?.phase]).toEqual(["playing", "playing"]);
  await expect(listedRoom(observer.page, desktopName)).toHaveCount(0, { timeout: discoveryTimeout });
  assert.equal(desktop.state.target, 2);
  for (const [device, name] of [[desktop, desktopName], [mobile, "Handy"]]) {
    const { page } = device;
    await expect(page.locator(".baintpall-arena canvas")).toBeVisible();
    const minimap = page.getByTestId("baintpall-minimap");
    await expect(minimap).toBeVisible();
    await expect(minimap).toHaveAttribute("data-map-id", "kistenhof");
    const marker = minimap.getByTestId("baintpall-minimap-marker");
    await expect(marker).toHaveCount(1);
    await expect(marker).toHaveAttribute("data-player-id", player(device, name).id);
  }
  await expect(desktop.page.getByTestId("baintpall-joystick")).toBeHidden();
  const desktopLayout = await checkMatchHud(desktop.page);
  assert.ok(desktopLayout.hud.width < desktopLayout.viewport.width * 0.75, "The desktop HUD uses less than three quarters of the viewport width");
  await checkMobileMatchHud(mobile.page);

  const desktopMatch = desktop.page.locator(".baintpall-match");
  const mobileMatch = mobile.page.locator(".baintpall-match");
  const desktopMenu = desktop.page.getByRole("group", { name: "Spielmenü", exact: true });
  const mobileMenu = mobile.page.getByRole("group", { name: "Spielmenü", exact: true });
  const desktopMaximize = desktopMenu.getByRole("button", { name: "Spielansicht maximieren", exact: true });
  const mobileMaximize = mobileMenu.getByRole("button", { name: "Spielansicht maximieren", exact: true });
  const desktopRestore = desktopMenu.getByRole("button", { name: "Maximierte Spielansicht verlassen", exact: true });
  const mobileRestore = mobileMenu.getByRole("button", { name: "Maximierte Spielansicht verlassen", exact: true });
  const expandedClass = /\bbaintpall-match--expanded\b/;
  await expect(mobileMaximize).toHaveAttribute("aria-pressed", "false");
  await mobileMaximize.tap();
  await expect(mobileRestore).toHaveAttribute("aria-pressed", "true");
  await expect(mobileMatch).toHaveClass(expandedClass);
  assert.equal(await mobile.page.evaluate(() => document.fullscreenElement), null, "The mobile layout expands without native fullscreen");
  await checkMatchFooter(mobile.page);
  await expect(desktopMaximize).toHaveAttribute("aria-pressed", "false");
  await expect(desktopMatch).not.toHaveClass(expandedClass);
  await checkMobileMatchHud(mobile.page);

  await mobile.page.setViewportSize({ width: 844, height: 390 });
  await checkMobileMatchHud(mobile.page);
  const touchSession = await mobile.context.newCDPSession(mobile.page);
  const touch = (type, touchPoints) => touchSession.send("Input.dispatchTouchEvent", { type, touchPoints });
  const mobileArena = mobile.page.locator(".baintpall-arena");
  const stick = { ...await centerOf(mobile.page.getByTestId("baintpall-joystick")), id: 1 };
  const forward = { ...stick, y: stick.y - 35 };
  const fire = { ...await centerOf(mobile.page.getByRole("button", { name: "Feuern", exact: true })), id: 2 };
  const look = { ...await centerOf(mobile.page.getByRole("group", { name: "Umsehen", exact: true })), id: 2 };
  const mobileSpawn = player(desktop, "Handy");
  try {
    await touch("touchStart", [look]);
    await touch("touchMove", [{ ...look, x: look.x - 36 }]);
    await expect.poll(() => Math.abs(angleBetween(mobileSpawn.yaw, player(mobile, "Handy").yaw))).toBeGreaterThan(0.07);
    await touch("touchMove", [look]);
    await touch("touchEnd", []);
    await expect.poll(() => Math.abs(angleBetween(mobileSpawn.yaw, player(mobile, "Handy").yaw))).toBeLessThan(0.005);

    await touch("touchStart", [stick]);
    await touch("touchMove", [forward]);
    await expect.poll(() => distance(player(desktop, "Handy"), mobileSpawn)).toBeGreaterThan(0.15);
    await touch("touchStart", [forward, fire]);
    await expect.poll(() => player(desktop, "Handy").score).toBe(1);
    await expect(desktop.page.getByTestId("baintpall-respawn")).toBeVisible();

    const beforeDrag = player(mobile, "Handy");
    await touch("touchMove", [forward, { ...fire, x: fire.x - 36 }]);
    await expect.poll(() => {
      const afterDrag = player(mobile, "Handy");
      return Math.abs(angleBetween(beforeDrag.yaw, afterDrag.yaw)) > 0.07 && distance(beforeDrag, afterDrag) > 0.1;
    }).toBe(true);
  } finally {
    await touch("touchEnd", []);
    await touchSession.detach();
  }
  await expect(mobileArena).toHaveAttribute("data-forward", "0");
  await expect(mobileArena).toHaveAttribute("data-strafe", "0");
  await expect.poll(() => player(desktop, desktopName).alive).toBe(true);

  await desktop.page.bringToFront();
  const activateMouse = desktop.page.getByRole("button", { name: "Maussteuerung aktivieren", exact: true });
  await desktopMaximize.click();
  await expect(desktopRestore).toHaveAttribute("aria-pressed", "true");
  await expect(desktopMatch).toHaveClass(expandedClass);
  await desktop.page.waitForFunction(() => document.fullscreenElement?.matches(".baintpall-match"));
  await checkMatchFooter(desktop.page);
  await activateMouse.click();
  await desktop.page.waitForFunction(() => document.pointerLockElement?.matches(".baintpall-arena"));
  await desktop.page.evaluate(async () => {
    await document.exitFullscreen();
    document.exitPointerLock();
  });
  await expect(desktopMaximize).toHaveAttribute("aria-pressed", "false");
  await expect(desktopMatch).not.toHaveClass(expandedClass);
  await expect(mobileRestore).toHaveAttribute("aria-pressed", "true");

  await desktopMaximize.click();
  await desktop.page.waitForFunction(() => document.fullscreenElement?.matches(".baintpall-match"));
  const mouseControl = await centerOf(activateMouse);
  const pointer = { x: Math.round(mouseControl.x), y: Math.round(mouseControl.y) };
  await desktop.page.mouse.click(pointer.x, pointer.y);
  await desktop.page.waitForFunction(() => document.pointerLockElement !== null);
  const desktopArena = desktop.page.locator(".baintpall-arena");
  await expect(desktopArena).toHaveAttribute("data-mouse-mode", "locked");
  const desktopSpawn = player(mobile, desktopName);
  await desktop.page.keyboard.down("w");
  try {
    await expect(desktopArena).toHaveAttribute("data-forward", "1");
    await expect.poll(() => distance(player(mobile, desktopName), desktopSpawn)).toBeGreaterThan(0.15);
  } finally {
    await desktop.page.keyboard.up("w");
  }
  await turn(desktop.page, pointer, 0.15);
  await expect.poll(() => Math.abs(angleBetween(desktopSpawn.yaw, player(mobile, desktopName).yaw))).toBeGreaterThan(0.07);

  const shotsBeforeWall = desktop.shots.length;
  await turn(desktop.page, pointer, 0.35);
  await expect.poll(() => Math.abs(angleBetween(player(mobile, desktopName).yaw, desktopSpawn.yaw + 0.5))).toBeLessThan(0.01);
  await desktop.page.mouse.down();
  await desktop.page.mouse.up();
  await expect.poll(() => desktop.shots.slice(shotsBeforeWall).some(shot => shot.wallSplash)).toBe(true);
  await expect(desktopArena).toHaveAttribute("data-wall-splash-count", "1");
  await expect(mobile.page.locator(".baintpall-arena")).toHaveAttribute("data-wall-splash-count", "1");
  await delay(BAINTPALL_MARKERS.single.cooldownMs + 25);

  // Follow the open center lane to get a clear shot after spawning behind cover.
  await walkToward(desktop, pointer, { x: 0, z: player(desktop, desktopName).z });
  await facePoint(desktop, pointer, player(desktop, "Handy"));
  await desktop.page.mouse.down();
  await desktop.page.mouse.up();
  await expect.poll(() => player(mobile, desktopName).score).toBe(1);
  await expect(mobile.page.getByTestId("baintpall-respawn")).toBeVisible();
  await expect.poll(() => player(desktop, "Handy").alive).toBe(true);

  const mobileRespawn = player(desktop, "Handy");
  await walkToward(desktop, pointer, { x: 0, z: mobileRespawn.z });
  await facePoint(desktop, pointer, mobileRespawn);
  await desktop.page.waitForFunction(() => document.fullscreenElement?.matches(".baintpall-match") &&
    document.pointerLockElement?.matches(".baintpall-arena"));
  await desktop.page.mouse.down();
  await desktop.page.mouse.up();
  for (const device of [desktop, mobile]) {
    await expect(device.page.getByTestId("baintpall-winner")).toContainText(desktopName);
    await expect(device.page.locator(".baintpall-match")).toHaveCount(0);
    await expect(device.page.getByRole("button", { name: /Spielansicht/ })).toHaveCount(0);
    await device.page.waitForFunction(() => document.fullscreenElement === null && document.pointerLockElement === null);
    assert.equal(device.state.phase, "finished");
    assert.equal(device.state.winnerId, player(device, desktopName).id);
    assert.equal(player(device, desktopName).score, 2);
    assert.equal(player(device, "Handy").score, 1);
    await expect(device.page.getByTestId("baintpall-score").filter({ hasText: desktopName }).locator("strong")).toHaveText("2");
    await expect(device.page.getByTestId("baintpall-score").filter({ hasText: "Handy" }).locator("strong")).toHaveText("1");
  }

  await desktop.page.getByRole("button", { name: "Zurück zur Lobby", exact: true }).click();
  await expect(mobile.page.getByRole("heading", { name: "Lobby", exact: true })).toBeVisible();
  await mobile.page.getByRole("button", { name: "Raum verlassen", exact: true }).click();
  await expect(listedRoom(observer.page, desktopName)).toContainText("1 von 8 Plätzen belegt", { timeout: discoveryTimeout });

  await observer.page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(observerJoinForm).toHaveCount(0);
  await expect(observerJoinChoice).toBeVisible();
  await observerCreateChoice.click();
  await expect(observerJoinForm).toHaveCount(0);
  await observerCreateForm.getByLabel("Name", { exact: true }).fill("Privater Gastgeber");
  await observerCreateForm.getByRole("checkbox", { name: /In der Lobby-Liste anzeigen/ }).uncheck();
  await observerCreateForm.getByRole("button", { name: "Lobby erstellen", exact: true }).click();
  await expect.poll(() => player(observer, "Privater Gastgeber")?.connected).toBe(true);
  const privateCode = (await observer.page.getByTestId("baintpall-room-code").innerText()).trim();
  const listing = await mobile.context.request.get(roomsURL);
  assert.ok(listing.ok(), "The room list is available");
  const { lobbies } = await listing.json();
  assert.ok(lobbies.some((lobby) => lobby.code === roomCode), "The open room is in the directory");
  assert.ok(!lobbies.some((lobby) => lobby.code === privateCode), "A private room is omitted from the directory");
  const invitation = await observer.page.getByRole("link", { name: "Einladungslink", exact: true }).getAttribute("href");
  assert.ok(invitation, "The private room still has a direct invitation link");
  await joinByInvitation(mobile, invitation, privateCode, "Handy");

  const settings = observer.page.getByRole("form", { name: "Lobby-Einstellungen" });
  await settings.getByLabel("Spielmodus").selectOption({ label: "Zwei Teams" });
  const mapChoice = settings.getByLabel("Karte", { exact: true });
  await expect(mapChoice.locator("option")).toHaveCount(4);
  await mapChoice.selectOption("lagerhalle");
  await settings.getByRole("button", { name: "Einstellungen übernehmen", exact: true }).click();
  await expect.poll(() => mobile.state?.mode).toBe("teams");
  await expect(mobile.page.getByTestId("baintpall-lobby-map")).toHaveAttribute("data-map-id", "lagerhalle");
  await expect(mobile.page.getByRole("form", { name: "Lobby-Einstellungen" })).toHaveCount(0);

  const markerControls = mobile.page.getByRole("group", { name: "Farbmarkierer" });
  await expect(markerControls.getByRole("radio")).toHaveCount(3);
  const rapid = markerControls.getByRole("radio", { name: "Schnellfeuer", exact: true });
  await rapid.focus();
  await rapid.press("Space");
  await expect(rapid).toBeChecked();
  await expect.poll(() => player(observer, "Handy")?.markerId).toBe("rapid");

  await desktop.page.getByRole("button", { name: "Raum verlassen", exact: true }).click();
  await joinByInvitation(desktop, invitation, privateCode, desktopName);
  const fourth = await device({ viewport: { width: 960, height: 700 } }, "Vierter Spieler");
  await joinByInvitation(fourth, invitation, privateCode, "Vierter Spieler");
  await expect.poll(() => observer.state?.players.filter((entry) => entry.connected).length).toBe(4);
  await expect.poll(() => teamSizes(observer)).toEqual([2, 2]);

  const mobileTeam = player(mobile, "Handy").team;
  const targetTeamName = mobileTeam === "orange" ? "Blau" : "Orange";
  await mobile.page.getByRole("button", { name: `Zu Team ${targetTeamName} wechseln`, exact: true }).click();
  const unevenLineup = mobileTeam === "orange" ? [1, 3] : [3, 1];
  await expect.poll(() => teamSizes(observer)).toEqual(unevenLineup);
  await expect(observer.page.getByRole("region", { name: `Team ${targetTeamName}` }).getByRole("listitem")).toHaveCount(3);
  const startTeams = observer.page.getByRole("button", { name: "Runde starten", exact: true });
  await expect(startTeams).toBeEnabled();
  await startTeams.click();
  await expect.poll(() => [observer.state?.phase, mobile.state?.phase]).toEqual(["playing", "playing"]);
  assert.deepEqual(teamSizes(observer), unevenLineup, "A manual uneven lineup survives start");
  await expect(mobile.page.getByTestId("baintpall-team-score")).toHaveCount(2);
  const teamMinimap = mobile.page.getByTestId("baintpall-minimap");
  await expect(teamMinimap).toHaveAttribute("data-map-id", "lagerhalle");
  const teamMarkers = teamMinimap.getByTestId("baintpall-minimap-marker");
  await expect(teamMarkers).toHaveCount(3);
  const mappedIds = await teamMarkers.evaluateAll(markers => markers.map(marker => marker.dataset.playerId).sort());
  const mobileSquad = mobile.state.players.filter(entry => entry.team === player(mobile, "Handy").team);
  assert.deepEqual(mappedIds, mobileSquad.map(entry => entry.id).sort(), "Only the player and their teammates appear on the minimap");

  const rapidSession = await mobile.context.newCDPSession(mobile.page);
  const teamStick = { ...await centerOf(mobile.page.getByTestId("baintpall-joystick")), id: 1 };
  const diagonal = { ...teamStick, x: teamStick.x + 14, y: teamStick.y - 14 };
  const beforeDiagonal = player(observer, "Handy");
  try {
    await rapidSession.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [teamStick] });
    await rapidSession.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [diagonal] });
    await expect.poll(() => mobileArena.evaluate(({ dataset }) => {
      const forward = Number(dataset.forward);
      const strafe = Number(dataset.strafe);
      return forward > 0.08 && strafe > 0.08 && Math.hypot(forward, strafe) < 0.95;
    })).toBe(true);
    await expect.poll(() => {
      const current = player(observer, "Handy");
      const x = current.x - beforeDiagonal.x;
      const z = current.z - beforeDiagonal.z;
      const { yaw } = beforeDiagonal;
      return -x * Math.sin(yaw) - z * Math.cos(yaw) > 0.05 && x * Math.cos(yaw) - z * Math.sin(yaw) > 0.05;
    }).toBe(true);
  } finally {
    await rapidSession.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  }
  await expect(mobileArena).toHaveAttribute("data-forward", "0");
  await expect(mobileArena).toHaveAttribute("data-strafe", "0");
  const rapidFire = { ...await centerOf(mobile.page.getByRole("button", { name: "Feuern", exact: true })), id: 1 };
  const rapidShotCount = () => mobile.shots.filter(shot => shot.markerId === "rapid").length;
  const shotsBeforeHold = rapidShotCount();
  try {
    await rapidSession.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [rapidFire] });
    await expect.poll(rapidShotCount).toBeGreaterThan(shotsBeforeHold + 1);
  } finally {
    await rapidSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await rapidSession.detach();
  }

  assert.deepEqual(pageErrors, [], "No browser has an uncaught page error");
  console.log("PASS Baintpall: lobby discovery, analog joystick and desktop duel, synced wall paint, uneven teams, map and marker selection, private minimap and rapid fire");
} finally {
  await browser.close();
}
