// Run against the local Catan UX preview after building the application.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { fixture } from "./catan-layout-browser.mjs";

const url = new URL("?initialView=map", process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002").href;
const output = new URL("../.wrangler/catan-statistics/", import.meta.url).pathname;
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const errors = [];

async function reportPage(width, height, count, large) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(7500);
  const shot = name => page.screenshot({
    path: output + [width, height, count, large ? "large" : "normal", name].join("-") + ".png",
    style: ".qa-controls{visibility:hidden!important}",
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const checkFit = async name => {
    await shot(name);
    const overflow = await page.locator(".catan-statistics").evaluate(node => {
      const body = node.parentElement;
      return Math.max(body.scrollWidth - body.clientWidth, node.scrollWidth - node.clientWidth);
    });
    assert.ok(overflow <= 1, name + " overflows at " + width + "px by " + overflow);
  };
  await page.goto(url);
  await expect(page.locator(".catan-victory-report")).toHaveCount(0);
  await fixture(page, "statistics-" + count, large);
  const range = page.getByRole("slider", { name: "Zug auswählen" });
  return { page, button, checkFit, shot, range };
}

async function exercise(width, height, count, large = false) {
  const { page, button, checkFit, shot, range } = await reportPage(width, height, count, large);
  const report = button("Statistiken & Auszeichnungen");
  if (!await report.isVisible()) await page.locator('[data-catan-menu-trigger="uebersicht"]').click();
  await expect(report).toBeVisible();
  await shot("victory");
  await report.click();
  const dice = page.locator(".catan-dice-distribution li");
  await expect(dice).toHaveCount(11);
  const total = (await dice.locator(".catan-dice-bar span").allTextContents()).reduce((a,b) => a + Number(b), 0);
  assert.ok(total > 0);
  await expect(page.locator(".catan-dice-distribution h3 + span")).toHaveText(total + " Würfe");
  await checkFit("history");
  const names = page.locator(".catan-score-players button");
  await expect(names).toHaveCount(count);
  await range.press("Home");
  await expect(range).toHaveValue("0");
  assert.ok((await names.locator("strong").allTextContents()).every(score => score.startsWith("2 ")));
  await expect(page.locator(".catan-dice-distribution h3 + span")).toHaveText("0 Würfe");
  await button("Zum Ende").click();
  assert.ok(Math.max(...(await names.locator("strong").allTextContents()).map(score => parseInt(score))) >= 12);
  await names.last().click();
  await expect(names.last()).toHaveAttribute("aria-pressed", "true");
  await shot("score");
  await button("Bilanz").click();
  const totals = page.locator(".catan-stat-resources tfoot td");
  const aggregate = (await totals.allTextContents()).map(Number);
  assert.ok(aggregate[0] > 0);
  await checkFit("resources");
  const individuals = [0,0,0];
  for (let i = 1; i <= count; i++) {
    await page.getByLabel("Rohstoffbilanz für", { exact: true }).selectOption({ index: i });
    (await totals.allTextContents()).forEach((value, j) => { individuals[j] += Number(value); });
  }
  assert.deepEqual(individuals, aggregate);
  await expect(page.locator(".catan-stat-trades tbody tr")).toHaveCount(count);
  await expect(page.locator(".catan-stat-trades tfoot td").first()).toHaveText("3");
  const direct = (await page.locator('.catan-stat-trades tbody [data-label="Direkt"]').allTextContents()).map(Number);
  assert.equal(direct.reduce((a,b) => a+b, 0), 6);
  await page.locator(".catan-stat-trades tfoot").scrollIntoViewIfNeeded();
  await checkFit("trades");
  await button("Ehrungen").click();
  await expect(page.locator(".catan-honors article").first()).toBeVisible();
  const leaders = page.locator(".catan-honors article").filter({ hasText: "Meiste direkte Tauschgeschäfte" });
  await expect(leaders.locator(".catan-stat-name")).toHaveCount(direct.filter(n => n === Math.max(...direct)).length);
  await checkFit("awards");
  await button("Einen Schritt zurück").click();
  await expect(report).toBeFocused();
  await button("Punktestand & Spielverlauf").click();
  await expect(page.getByRole("heading", { name: "Endstand", exact: true })).toBeVisible();
  await page.close();
  console.log("Statistics passed", width, height, count, large);
}

async function exerciseLive(width, height, large = false) {
  const { page, button, checkFit, shot, range } = await reportPage(width, height, "live", large);
  const overview = page.locator('[data-catan-menu-trigger="uebersicht"]');
  const open = button("Live-Statistiken");
  const rolls = page.locator(".catan-dice-distribution h3 + span");
  const simulate = name => page.locator(".qa-controls button").filter({ hasText: name }).evaluate(node => node.click());
  await overview.click();
  await expect(open).toBeInViewport();
  await shot("overview");
  await open.click();
  await expect(page.getByRole("heading", { name: "Live-Statistiken", exact: true })).toBeVisible();
  await expect(range).toHaveValue("13");
  await expect(rolls).toHaveText("12 Würfe");
  await expect(button("Live")).toBeDisabled();
  await checkFit("history");
  const plot = page.locator(".catan-score-plot svg");
  const bounds = await plot.boundingBox();
  await plot.click({ position: { x: bounds.width * 4 / 13, y: 10 } });
  await expect(range).toHaveValue("4");
  await expect(rolls).toHaveText("4 Würfe");
  await button("Live").click();
  await button("Vorheriger Zug").click();
  await expect(range).toHaveValue("12");
  await range.press("Home");
  await expect(rolls).toHaveText("0 Würfe");
  await button("Bilanz").click();
  const totals = page.locator(".catan-stat-resources tfoot td");
  await expect(totals).toHaveText(["0", "0", "0"]);
  await expect(page.locator(".catan-stat-trades tfoot td")).toHaveText(["0", "0", "–"]);
  const loss = page.locator('.catan-stat-resources tbody [data-label="Verlust"]').first();
  const filter = page.getByLabel("Rohstoffbilanz für", { exact: true });
  await expect(loss).toHaveText("–");
  await filter.selectOption({ index: 4 });
  await expect(loss).toHaveText("0");
  await filter.selectOption({ index: 1 });
  await expect(loss).toHaveText("–");
  await checkFit("balance");
  await button("Ehrungen").click();
  await expect(page.locator(".catan-honors")).toContainText("Noch keine Auszeichnungen");
  await button("Nächster Zug").click();
  await expect(range).toHaveValue("1");
  await simulate("Zug simulieren");
  await expect(range).toHaveAttribute("max", "14");
  await expect(range).toHaveValue("1");
  await button("Verlauf").click();
  await expect(rolls).toHaveText("1 Wurf");
  await button("Live").click();
  await expect(rolls).toHaveText("13 Würfe");
  await simulate("Zug simulieren");
  await expect(range).toHaveValue("15");
  await expect(rolls).toHaveText("14 Würfe");
  await button("Ehrungen").click();
  await expect(page.locator(".catan-honors h3")).toHaveText("Vorläufige Auszeichnungen");
  await expect(page.locator(".catan-honors article").first()).toBeVisible();
  await checkFit("awards");
  await button("Einen Schritt zurück").click();
  await expect(open).toBeFocused();
  await open.click();
  await simulate("Sieg auslösen");
  await button("Statistiken & Auszeichnungen").click();
  await expect(button("Zum Ende")).toBeDisabled();
  await expect(rolls).toHaveText("14 Würfe");
  await page.close();
  console.log("Live statistics passed", width, height, large);
}

async function exerciseLegacy() {
  const { page, button, range } = await reportPage(390, 844, "legacy", false);
  await page.locator('[data-catan-menu-trigger="uebersicht"]').click();
  await button("Live-Statistiken").click();
  await expect(page.locator(".catan-stat-timeline")).toHaveCount(0);
  await range.press("Home");
  await expect(page.locator(".catan-score-axis strong")).toHaveText("Gründung");
  await expect(page.locator(".catan-dice-distribution h3 + span")).toHaveText("12 Würfe");
  await page.close();
}

async function exerciseFounding() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(url);
  await fixture(page, "setup");
  await page.locator('[data-catan-menu-trigger="uebersicht"]').click();
  await page.getByRole("button", { name: "Live-Statistiken", exact: true }).click();
  await expect(page.getByRole("slider", { name: "Zug auswählen" })).toBeDisabled();
  await expect(page.locator(".catan-dice-distribution h3 + span")).toHaveText("0 Würfe");
  const plot = await page.locator(".catan-score-plot svg").boundingBox();
  assert.ok(plot.height > 100 && plot.height < 300, "The empty timeline fits even before turn one");
  await page.close();
}

try {
  await exerciseLive(1280, 900);
  await exerciseLive(390, 844);
  await exerciseLive(320, 568, true);
  await exerciseFounding();
  await exerciseLegacy();
  await exercise(1280, 900, 4);
  await exercise(390, 844, 8);
  await exercise(320, 568, 4);
  await exercise(568, 320, 8);
  await exercise(320, 568, 8, true);
  assert.deepEqual(errors, []);
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
