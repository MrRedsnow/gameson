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

async function exercise(width, height, count, large = false) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(7500);
  const shot = name => page.screenshot({
    path: output + [width, height, count, large ? "large" : "normal", name].join("-") + ".png",
    style: ".qa-controls{visibility:hidden!important}",
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const report = button("Statistiken & Auszeichnungen");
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
  const range = page.getByRole("slider", { name: "Zug auswählen" });
  const names = page.locator(".catan-score-players button");
  await expect(names).toHaveCount(count);
  await range.press("Home");
  await expect(range).toHaveValue("0");
  assert.ok((await names.locator("strong").allTextContents()).every(score => score.startsWith("2 ")));
  await range.press("End");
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

try {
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
