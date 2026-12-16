// Run against a local Catan server: node tests/catan-spectator-browser.mjs [http://localhost:3000]
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, expect, request } from "@playwright/test";
import { legalSettlements } from "../lib/catan.ts";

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
  await expect(viewer.getByRole("heading", { name: "Bestehende Lobbys", exact: true })).toBeVisible();
  await viewer.getByLabel("Lobbycode oder Gruppenname").fill(code.toLowerCase());
  await expect(viewer.getByLabel("Dein Name")).toHaveValue("");
  await viewer.getByRole("link", { name: "Lobbyübersicht öffnen", exact: true }).click();
  await expect(viewer.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(viewer.getByRole("heading", { name: "Laufende Runden", exact: true })).toBeVisible();
  await expect(viewer.getByText("In dieser Lobby läuft gerade keine Runde.")).toBeVisible();
  await expect(viewer.getByRole("link", { name: "Lobby beitreten", exact: true })).toBeVisible();
  await expect(viewer.getByRole("link", { name: /Zuschauen/ })).toHaveCount(0);

  let state = await action(host.session, clara.state, "start");
  const gameUrl = `/catan/spectate?lobby=${code}&game=${state.game.id}`;
  const watch = viewer.getByRole("link", { name: /Zuschauen/ });
  await expect(watch).toHaveAttribute("href", gameUrl, { timeout: 15000 });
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
  await expect(view).toHaveAttribute("data-catan-view", "map");
  await view.click();
  await expect(view).toHaveAttribute("data-catan-view", "battery");
  await view.click();
  await expect(board).toHaveAttribute("data-catan-3d", "true", { timeout: 20000 });
  await expect(view).toHaveAttribute("data-catan-view", "detailed");

  const players = [host, ben, clara];
  const vote = { type: "map_vote", mapId: state.game.mapVote.id, accept: true };
  for (const { session } of players) state = await action(session, state, "move", vote);
  const active = state.game.players[state.game.currentPlayer];
  const { session } = players.find(({ state }) => state.me.id === active.id);
  const position = legalSettlements(state.game, active.id, true)[0];
  await action(session, state, "move", { type: "build", building: "settlement", position });
  await expect(settlement).toHaveCount(1, { timeout: 15000 });
  await expect(settlement).toHaveAttribute("data-catan-building-target", String(position));
  await expect(view).toHaveAttribute("data-catan-view", "detailed");
  await expect(board).toHaveAttribute("data-catan-3d", "true", { timeout: 20000 });
  await expect(board.locator("[data-catan-build-target]")).toHaveCount(0);
  await view.click();
  await expect(view).toHaveAttribute("data-catan-view", "simple");
  await expect(view).toHaveAttribute("aria-busy", "false", { timeout: 20000 });

  await viewer.reload();
  await expect(view).toHaveAttribute("data-catan-view", "simple", { timeout: 15000 });
  await expect(board).toHaveAttribute("data-catan-3d", "true", { timeout: 20000 });
  await expect(settlement).toHaveCount(1);
  await view.click();
  await expect(view).toHaveAttribute("data-catan-view", "map");
  await expect(viewer.locator(".catan-board-viewport")).toHaveAttribute("data-renderer", "webgl");
  await expect(settlement).toHaveAttribute("data-catan-building-target", String(position));
  await viewer.getByRole("button", { name: "Übersicht öffnen", exact: true }).click();
  await expect(viewer.getByRole("heading", { name: "Spieler", exact: true })).toBeVisible();
  await expect(viewer.getByRole("button", { name: /^Deine Meldungen/ })).toHaveCount(0);
  await viewer.getByRole("button", { name: "Menü schließen", exact: true }).click();
  await viewer.getByRole("link", { name: "Zur Lobbyübersicht", exact: true }).click();
  await expect(watch).toHaveAttribute("href", gameUrl);
  assert.equal(await viewer.evaluate(() => localStorage.getItem("gameson-catan-session-v1")), null);
  assert.deepEqual(writes, [], "Watching never sends a move or takes a seat.");
  assert.deepEqual(pageErrors, []);
  console.log("Catan-Lobbyübersicht und Live-Zuschauen im mobilen Browser geprüft.");
} finally {
  await browser.close();
  await api.dispose();
}
