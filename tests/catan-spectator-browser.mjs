// Run against a local Catan server: node tests/catan-spectator-browser.mjs [http://localhost:3000]
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, expect, request } from "@playwright/test";
import { legalSettlements } from "../lib/catan.ts";
import { openSettings, selectView } from "./catan-settings-helpers.mjs";

const baseURL = process.argv[2] ?? "http://localhost:3000";
const name = `Zuschauen ${randomUUID().slice(0, 8)}`;
const api = await request.newContext({ baseURL });
const browser = await chromium.launch({ headless: true });

async function post(body, session) {
  const headers = session ? { authorization: `Bearer ${session.token}` } : {};
  const response = await api.post("/api/catan", { data: body, headers });
  const result = await response.json();
  assert.equal(response.status(), 200, result.error);
  return result;
}

async function action(session, state, action, move) {
  return (await post({ action, lobbyId: session.lobbyId, revision: state.lobby.revision, move }, session)).state;
}

try {
  const host = await post({ action: "create", name, playerName: "Anna" });
  const code = host.session.lobbyId;
  const ben = await post({ action: "join", code, playerName: "Ben" });
  const clara = await post({ action: "join", code, playerName: "Clara" });

  const viewer = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  viewer.setDefaultTimeout(15000);
  const pageErrors = [];
  const writes = [];
  viewer.on("pageerror", (error) => pageErrors.push(error.message));
  viewer.on("request", (outgoing) => {
    if (outgoing.method() === "POST" && new URL(outgoing.url()).pathname === "/api/catan") writes.push(outgoing.postData());
  });
  await viewer.goto("/catan");
  await viewer.getByRole("button", { name: /^Lobby beitreten/ }).click();
  await expect(viewer.getByRole("heading", { name: "Laufende Runden", exact: true })).toBeVisible();
  const waiting = viewer.getByRole("button", { name: new RegExp(name) });
  const watch = viewer.getByRole("link", { name: new RegExp(`${name}.*Zuschauen`) });
  const input = viewer.getByLabel("Lobbycode oder Gruppenname");
  await expect(waiting).toBeVisible();
  await expect(viewer.getByText("Lobbyübersicht öffnen", { exact: true })).toHaveCount(0);
  await expect(watch).toHaveCount(0);
  await waiting.click();
  await expect(viewer.getByLabel("Dein Name")).toHaveValue("");
  await expect(viewer.getByRole("button", { name: "Beitreten", exact: true })).toBeVisible();
  await viewer.getByRole("button", { name: "Ändern", exact: true }).click();
  await expect(waiting).toBeVisible();

  assert.equal(clara.state.lobby.spectatorsAllowed, false);
  const hostContext = await browser.newContext({ baseURL, serviceWorkers: "block" });
  await hostContext.addInitScript((session) => localStorage.setItem("gameson-catan-session-v1", JSON.stringify(session)), host.session);
  const waitingHost = await hostContext.newPage();
  await waitingHost.goto(`/catan?lobby=${code}`);
  await waitingHost.getByRole("button", { name: "Einstellungen", exact: true }).click();
  const permission = waitingHost.getByRole("switch", { name: /Zuschauen erlauben/ });
  await expect(permission).not.toBeChecked();
  const response = waitingHost.waitForResponse(item => item.url().endsWith("/api/catan") && item.request().method() === "POST");
  await permission.click();
  await expect(permission).toBeChecked();
  const allowed = await (await response).json();
  await waitingHost.close();
  let state = await action(host.session, allowed.state, "start");
  const gameUrl = `/catan/spectate?lobby=${code}&game=${state.game.id}`;
  // Wait for discovery to observe the HTTP start. None of the three seats is connected yet.
  await expect(waiting).toHaveCount(0, { timeout: 15000 });
  await expect(watch).toHaveCount(0);

  async function openHostTab() {
    const tab = await hostContext.newPage();
    tab.on("pageerror", (error) => pageErrors.push(error.message));
    await tab.goto(`/catan?lobby=${code}`);
    await expect(watch).toHaveAttribute("href", gameUrl, { timeout: 15000 });
    return tab;
  }
  // The spectator's open list follows the last player leaving and rejoining without a move.
  const hostTab = await openHostTab();
  await hostTab.close();
  await expect(watch).toHaveCount(0, { timeout: 15000 });
  const playingHost = await openHostTab();
  await expect(input).toHaveValue("");
  await expect(viewer.getByLabel("Dein Name")).toHaveCount(0);
  await expect(watch).toContainText("3 Personen · Kartenabstimmung");
  await watch.click();
  await expect(viewer).toHaveURL(new URL(gameUrl, baseURL).href);
  await expect(viewer.getByText("Zuschauermodus", { exact: true })).toBeVisible();
  const board = viewer.locator(".catan-board");
  await expect(board).toBeVisible();
  await expect(viewer.getByRole("button", { name: /^(Akzeptieren|Ablehnen|Würfeln|Zug beenden|Bauen bestätigen)$/ })).toHaveCount(0);
  await expect(viewer.getByRole("button", { name: /Handel öffnen|Entwicklungskarten öffnen|Bauen öffnen/ })).toHaveCount(0);
  const settlement = board.locator("[data-catan-building-target]");
  await expect(settlement).toHaveCount(0);
  const view = viewer.locator("[data-catan-view]");
  await expect(board).toHaveAttribute("data-catan-3d", "true", { timeout: 20000 });
  await expect(view).toHaveAttribute("data-catan-view", "detailed");

  const players = [host, ben, clara];
  const vote = { type: "map_vote", mapId: state.game.mapVote.id, accept: true };
  for (const { session } of players) state = await action(session, state, "move", vote);
  const active = state.game.players[state.game.currentPlayer];
  const { session } = players.find(({ state }) => state.me.id === active.id);
  const position = legalSettlements(state.game, active.id, true)[0];
  state = await action(session, state, "move", { type: "build", building: "settlement", position });
  await expect(settlement).toHaveCount(1, { timeout: 15000 });
  await expect(settlement).toHaveAttribute("data-catan-building-target", String(position));
  await expect(view).toHaveAttribute("data-catan-view", "detailed");
  await expect(board).toHaveAttribute("data-catan-3d", "true", { timeout: 20000 });
  await expect(board.locator("[data-catan-build-target]")).toHaveCount(0);
  await selectView(viewer, "simple");
  await expect(view).toHaveAttribute("data-catan-view", "simple");
  await expect(view).toHaveAttribute("aria-busy", "false", { timeout: 20000 });

  await viewer.reload();
  await expect(view).toHaveAttribute("data-catan-view", "simple", { timeout: 15000 });
  await expect(board).toHaveAttribute("data-catan-3d", "true", { timeout: 20000 });
  await expect(settlement).toHaveCount(1);
  await selectView(viewer, "map");
  await expect(view).toHaveAttribute("data-catan-view", "map");
  await expect(viewer.locator(".catan-board-viewport")).toHaveAttribute("data-renderer", "webgl");
  await expect(settlement).toHaveAttribute("data-catan-building-target", String(position));
  await selectView(viewer, "battery");
  await expect(view).toHaveAttribute("data-catan-view", "battery");
  await viewer.getByRole("button", { name: "Übersicht öffnen", exact: true }).click();
  await expect(viewer.getByRole("heading", { name: "Spieler", exact: true })).toBeVisible();
  await expect(viewer.getByRole("button", { name: /^Deine Meldungen/ })).toHaveCount(0);
  await viewer.getByRole("button", { name: "Menü schließen", exact: true }).click();
  await viewer.getByRole("link", { name: "Zur Lobbyübersicht", exact: true }).click();
  await expect(input).toHaveValue(code);
  await expect(watch).toHaveAttribute("href", gameUrl);

  // A hidden game stays out of discovery but opens directly with its code.
  await post({ action: "settings", lobbyId: code, revision: state.lobby.revision, discoverable: false }, host.session);
  const listing = viewer.waitForResponse((response) => response.url().endsWith("/api/catan?nearby=1"));
  await viewer.goto("/catan?join=1");
  await listing;
  await expect(watch).toHaveCount(0);
  await input.fill(` ${code.toLowerCase()} `);
  await expect(watch).toHaveAttribute("href", gameUrl);
  await expect(viewer.getByLabel("Dein Name")).toHaveCount(0);
  await input.clear();
  await expect(watch).toHaveCount(0);
  await expect(viewer.getByLabel("Dein Name")).toHaveCount(0);
  // Submitting before the initial lookup resolves must also use the spectator path.
  await viewer.goto("/catan?join=1");
  await viewer.route("**/api/catan?overview=1&lobby=*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  }, { times: 1 });
  await input.fill(code);
  await input.press("Enter");
  await expect(viewer).toHaveURL(new URL(gameUrl, baseURL).href);
  await expect(board).toBeVisible();
  await viewer.goto(`/catan?lobby=${code}&join=1`);
  await expect(watch).toHaveAttribute("href", gameUrl);
  await expect(viewer.getByLabel("Dein Name")).toHaveCount(0);
  await watch.click();
  await expect(board).toBeVisible();
  const settings = await openSettings(playingHost);
  const livePermission = settings.getByRole("switch", { name: /Zuschauen erlauben/ });
  await expect(livePermission).toBeChecked();
  await livePermission.click();
  await expect(livePermission).not.toBeChecked();
  await expect(board).toHaveCount(0, { timeout: 15000 });
  await expect(viewer.getByRole("main").getByRole("alert")).toContainText("nicht mehr verfügbar");
  assert.equal(await viewer.evaluate(() => localStorage.getItem("gameson-catan-session-v1")), null);
  assert.deepEqual(writes, [], "Watching never sends a move or takes a seat.");
  assert.deepEqual(pageErrors, []);
  console.log("Catan-Lobbyübersicht und Live-Zuschauen im mobilen Browser geprüft.");
} finally {
  await browser.close();
  await api.dispose();
}
