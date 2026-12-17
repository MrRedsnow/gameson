// Run against a local Catan server: node tests/catan-color-preference-browser.mjs [http://localhost:3000]
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";

const baseURL = process.argv[2] ?? "http://localhost:3000";
const browser = await chromium.launch();
const colorKey = "gameson-catan-preferred-color-v1";
const wish = (page) => page.getByLabel("Deine Wunschfarbe");
const leaveButton = { name: "Lobby verlassen", exact: true };

async function enter(page, name, expected, code) {
  if (code) await page.goto(`/catan?lobby=${code}&join=1`);
  if (!code) {
    await page.getByRole("button", { name: /^Lobby erstellen/ }).click();
    await page.getByLabel("Gruppenname", { exact: true }).fill(`Farben ${randomUUID().slice(0, 8)}`);
  }
  await page.getByLabel("Dein Name", { exact: true }).fill(name);
  const response = page.waitForResponse((res) => res.url().endsWith("/api/catan") && res.request().method() === "POST");
  await page.getByRole("button", { name: code ? "Beitreten" : "Lobby erstellen", exact: true }).click();
  const { state, error } = await (await response).json();
  assert.ok(state, error);
  assert.equal(state.members.find((member) => member.id === state.me.id).preferredColor, expected);
  await expect(wish(page)).toHaveValue(String(expected ?? ""));
  return state.lobby.id;
}

async function choose(page, value) {
  await wish(page).selectOption(value);
  await expect(wish(page)).toHaveValue(value);
  await expect(wish(page)).toBeEnabled();
}

async function leave(page) {
  await page.getByRole("button", leaveButton).click();
  await page.getByRole("dialog").getByRole("button", leaveButton).click();
  await expect(page.getByRole("button", { name: /^Lobby erstellen/ })).toBeVisible();
}

try {
  // browser.newPage creates an isolated storage context for each client.
  const first = await browser.newPage({ baseURL, serviceWorkers: "block" });
  const second = await browser.newPage({ baseURL, serviceWorkers: "block" });
  await Promise.all([first.goto("/catan"), second.goto("/catan")]);
  await first.evaluate((key) => localStorage.setItem(key, "invalid"), colorKey);
  await enter(first, "Anna", undefined);
  await choose(first, "0");
  await leave(first);

  const code = await enter(second, "Anna", undefined);
  await choose(second, "7");
  await enter(first, "Ben", 0, code);
  await expect(wish(second)).toHaveValue("7");
  await choose(first, "2");
  await first.route("**/api/catan", (route) => route.fulfill({ status: 409, json: { error: "Farbwechsel abgelehnt" } }), { times: 1 });
  await wish(first).selectOption("6");
  await expect(first.getByRole("alert")).toContainText("Farbwechsel abgelehnt");
  await expect(wish(first)).toHaveValue("2");
  await leave(first);
  await first.reload();
  await enter(first, "Clara", 2);
  await choose(first, "");
  await leave(first);

  // A lobby from before the update can still supply the client's own wish.
  await second.evaluate((key) => localStorage.removeItem(key), colorKey);
  await second.reload();
  await expect(wish(second)).toHaveValue("7");
  await leave(second);
  const next = await enter(second, "Anna", 7);
  await enter(first, "Ben", undefined, next);
  await expect(second.getByText("Ben", { exact: true })).toBeVisible();
  await first.evaluate((key) => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Storage unavailable", "QuotaExceededError");
      save.call(this, name, value);
    };
  }, colorKey);
  await choose(first, "3");
  await expect(first.getByRole("alert")).toContainText("bis zum Neuladen");
  await leave(first);
  await expect(second.getByText("Ben", { exact: true })).toHaveCount(0);
  await leave(second);
  await enter(first, "Ben", 3);
  await leave(first);
  console.log("Wunschfarben beim Erstellen, Beitreten, Wechseln, Fortsetzen und Löschen in zwei Browserprofilen geprüft.");
} finally {
  await browser.close();
}
