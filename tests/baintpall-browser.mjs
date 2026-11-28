/** Live desktop and touch smoke: node tests/baintpall-browser.mjs [http://localhost:3000] */
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const baseURL = process.env.BAINTPALL_BROWSER_URL ?? process.argv[2] ?? "http://localhost:3000";
const browser = await chromium.launch({
  channel: "chromium",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const pageErrors = [];
const mouseSensitivity = 0.0025;

async function device(options, name) {
  const context = await browser.newContext({ ...options, serviceWorkers: "block" });
  const page = await context.newPage();
  const device = { context, page, state: null };
  page.on("pageerror", (error) => pageErrors.push(`${name}: ${error.message}`));
  page.on("websocket", (socket) => {
    if (!/^\/api\/baintpall\/rooms\/[^/]+\/live$/.test(new URL(socket.url()).pathname)) return;
    socket.on("framereceived", ({ payload }) => {
      try {
        const message = JSON.parse(payload);
        if (message.type === "snapshot") device.state = message.state;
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

async function turn(page, pointer, radians) {
  pointer.x += Math.round(-radians / mouseSensitivity);
  await page.mouse.move(pointer.x, pointer.y);
}

async function faceMobile(desktop, pointer) {
  const shooter = player(desktop, "Desktop");
  const opponent = player(desktop, "Handy");
  const targetYaw = Math.atan2(shooter.x - opponent.x, shooter.z - opponent.z);
  const correction = angleBetween(shooter.yaw, targetYaw);
  if (Math.abs(correction) > mouseSensitivity) await turn(desktop.page, pointer, correction);
  await expect.poll(() => Math.abs(angleBetween(player(desktop, "Desktop").yaw, targetYaw))).toBeLessThan(0.006);
}

try {
  const desktop = await device({ viewport: { width: 1280, height: 820 } }, "Desktop");
  const mobile = await device({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  }, "Handy");

  await desktop.page.goto(baseURL);
  await desktop.page.getByRole("link", { name: /baintpall/i }).click();
  await expect(desktop.page.getByRole("heading", { name: "Baintpall", exact: true })).toBeVisible();
  const createForm = desktop.page.getByRole("form", { name: "Raum erstellen" });
  await createForm.getByLabel("Name", { exact: true }).fill("Desktop");
  await createForm.getByLabel("Punkteziel").fill("2");
  await createForm.getByRole("button", { name: "Raum erstellen", exact: true }).click();
  await expect(desktop.page.getByRole("heading", { name: "Lobby", exact: true })).toBeVisible();
  const roomCode = (await desktop.page.getByTestId("baintpall-room-code").innerText()).trim();
  assert.ok(roomCode, "Room code is shown in the lobby");

  await mobile.page.goto(new URL("/baintpall", baseURL).href);
  const joinForm = mobile.page.getByRole("form", { name: "Raum beitreten" });
  const codeInput = joinForm.getByLabel("Raumcode");
  await expect(codeInput).toBeEditable();
  await expect(codeInput).toHaveValue("");
  const invitation = await desktop.page.getByRole("link", { name: "Einladungslink", exact: true }).getAttribute("href");
  assert.ok(invitation, "The host can send a direct room link");
  await mobile.page.goto(new URL(invitation, baseURL).href);
  await expect(codeInput).toHaveValue(roomCode);
  await codeInput.clear();
  await codeInput.fill(roomCode);
  await joinForm.getByLabel("Name", { exact: true }).fill("Handy");
  await joinForm.getByRole("button", { name: "Raum beitreten", exact: true }).click();
  await expect(mobile.page.getByRole("heading", { name: "Lobby", exact: true })).toBeVisible();
  assert.ok(await mobile.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "The portrait lobby fits the phone viewport");
  const start = desktop.page.getByRole("button", { name: "Runde starten", exact: true });
  await expect(start).toBeEnabled();
  const guestStart = mobile.page.getByRole("button", { name: "Runde starten", exact: true });
  assert.equal(await guestStart.count() > 0 && await guestStart.isEnabled(), false, "Only the host can start");
  await start.click();
  await expect.poll(() => [desktop.state?.phase, mobile.state?.phase]).toEqual(["playing", "playing"]);
  assert.equal(desktop.state.target, 2);
  for (const { page } of [desktop, mobile]) {
    await expect(page.locator(".baintpall-arena canvas")).toBeVisible();
  }

  await mobile.page.setViewportSize({ width: 844, height: 390 });
  const touchSession = await mobile.context.newCDPSession(mobile.page);
  const touch = (type, touchPoints) => touchSession.send("Input.dispatchTouchEvent", { type, touchPoints });
  const forward = { ...await centerOf(mobile.page.getByRole("button", { name: "Vorwärts", exact: true })), id: 1 };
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

    await touch("touchStart", [forward]);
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
  await expect.poll(() => player(desktop, "Desktop").alive).toBe(true);

  await desktop.page.bringToFront();
  const mouseControl = await centerOf(desktop.page.getByRole("button", { name: "Maussteuerung aktivieren", exact: true }));
  const pointer = { x: Math.round(mouseControl.x), y: Math.round(mouseControl.y) };
  await desktop.page.mouse.click(pointer.x, pointer.y);
  await desktop.page.waitForFunction(() => document.pointerLockElement !== null);
  const desktopArena = desktop.page.locator(".baintpall-arena");
  await expect(desktopArena).toHaveAttribute("data-mouse-mode", "locked");
  const desktopSpawn = player(mobile, "Desktop");
  await desktop.page.keyboard.down("w");
  try {
    await expect(desktopArena).toHaveAttribute("data-forward", "1");
    await expect.poll(() => distance(player(mobile, "Desktop"), desktopSpawn)).toBeGreaterThan(0.15);
  } finally {
    await desktop.page.keyboard.up("w");
  }
  await turn(desktop.page, pointer, 0.15);
  await expect.poll(() => Math.abs(angleBetween(desktopSpawn.yaw, player(mobile, "Desktop").yaw))).toBeGreaterThan(0.07);

  await faceMobile(desktop, pointer);
  await desktop.page.mouse.down();
  await desktop.page.mouse.up();
  await expect.poll(() => player(mobile, "Desktop").score).toBe(1);
  await expect(mobile.page.getByTestId("baintpall-respawn")).toBeVisible();
  await expect.poll(() => player(desktop, "Handy").alive).toBe(true);

  await faceMobile(desktop, pointer);
  await desktop.page.mouse.down();
  await desktop.page.mouse.up();
  for (const device of [desktop, mobile]) {
    await expect(device.page.getByTestId("baintpall-winner")).toContainText("Desktop");
    assert.equal(device.state.phase, "finished");
    assert.equal(device.state.winnerId, player(device, "Desktop").id);
    assert.equal(player(device, "Desktop").score, 2);
    assert.equal(player(device, "Handy").score, 1);
    await expect(device.page.getByTestId("baintpall-score").filter({ hasText: "Desktop" }).locator("strong")).toHaveText("2");
    await expect(device.page.getByTestId("baintpall-score").filter({ hasText: "Handy" }).locator("strong")).toHaveText("1");
  }
  assert.deepEqual(pageErrors, [], "Neither browser has an uncaught page error");
  console.log("PASS Baintpall: live room, touch movement and fire, desktop controls, respawn and shared result");
} finally {
  await browser.close();
}
