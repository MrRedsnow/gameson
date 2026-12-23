// Run against node tests/catan-ux-preview.mjs.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const url = new URL(process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002");
url.searchParams.set("mapSeed", "trade-shortcuts"); // Same game and viewer after a reload.
url.searchParams.set("initialView", "map");
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(7500);
  const trade = page.locator('[data-catan-menu-panel="handel"]');
  const button = (name) => trade.getByRole("button", { name });
  const choices = trade.locator(".catan-person-choice");
  const quantity = (name) => trade.getByLabel(`${name}: Tauschmenge`, { exact: true });
  const nav = (id) => page.locator(`[data-catan-menu-trigger="${id}"]`).click();
  const checkEmptyOffer = async (index) => {
    await nav("handel");
    await button(/^Mitspielende/).click();
    await choices.nth(index).click();
    await expect(trade.locator(".catan-trade-quantity output")).toHaveText(["0", "0", "0", "0", "0"]);
    await expect(button("Handel anbieten")).toBeDisabled();
    await button("Menü schließen").click();
  };
  const shortcut = async (resource, action) => {
    await page.locator(`.catan-hand-resource[data-catan-resource="${resource}"]`).click();
    await page.locator(".catan-resource-actions").getByRole("button", { name: action }).click();
  };
  const qa = async (label, value) => {
    await page.locator(".qa-controls summary").click();
    await page.getByLabel(label).selectOption(value);
    await page.locator(".qa-controls summary").click();
  };
  await page.goto(url.href);
  const wood = page.locator('.catan-hand-resource[data-catan-resource="wood"]');
  await wood.press("Enter");
  const resourceDialog = page.getByRole("dialog", { name: "Holz" });
  await expect(resourceDialog).toBeFocused();
  await expect(resourceDialog).toContainText(/(Bank|Hafen)kurs [234]:1/);
  await page.keyboard.press("Escape");
  await expect(resourceDialog).toHaveCount(0);
  await expect(wood).toBeFocused();

  await shortcut("wood", "Anbieten");
  const name = await choices.nth(1).locator("strong").innerText();
  await choices.nth(1).click();
  await expect(quantity("Holz")).toHaveText("−1");
  await button("Erz: Plus").click();
  // Going back preserves input only while the same recipient remains selected.
  await button("Einen Schritt zurück").click();
  await choices.nth(1).click();
  await expect(quantity("Holz")).toHaveText("−1");
  await expect(quantity("Erz")).toHaveText("+1");
  await button("Einen Schritt zurück").click();
  await choices.nth(2).click();
  await expect(quantity("Holz")).toHaveText("0");
  await expect(quantity("Erz")).toHaveText("0");
  await button("Einen Schritt zurück").click();
  await choices.nth(1).click();
  await expect(quantity("Holz")).toHaveText("0");
  await expect(quantity("Erz")).toHaveText("0");
  await button("Wolle: Plus").click();
  await button("Menü schließen").click();
  await checkEmptyOffer(1);

  await shortcut("grain", "Anfragen");
  await choices.nth(1).click();
  await expect(quantity("Getreide")).toHaveText("+1");
  await page.reload();
  await checkEmptyOffer(1);
  await shortcut("grain", "Anfragen");
  await choices.nth(1).click();
  await expect(quantity("Holz")).toHaveText("0");
  await expect(quantity("Getreide")).toHaveText("+1");
  await button("Rohstoffe anfragen").click();
  await button(/^Eigene Angebote/).click();
  await expect(trade.getByRole("heading", { name: `Angebot an ${name}` })).toBeVisible();
  await button("Zurückziehen").click();
  await button("Menü schließen").click();

  await shortcut("ore", /Erz tauschen/);
  await expect(button(/^Du gibst \d: Erz$/)).toHaveAttribute("aria-pressed", "true");
  await expect(button(/^Du erhältst 1.*: Erz$/)).toHaveAttribute("aria-pressed", "false");
  await button("Menü schließen").click();

  await qa("Prüfsituation", "build-mixed");
  await nav("bauen");
  const build = page.locator('[data-catan-menu-panel="bauen"]');
  const option = (name) => build.locator(".catan-build-option").filter({ has: page.getByText(name, { exact: true }) });
  const settlement = option("Siedlung");
  assert.doesNotMatch(await build.innerText(), /Noch\s+\d|Du brauchst zusätzlich|Dir fehlen/);
  const rgb = (locator, property) => locator.evaluate((el, key) => getComputedStyle(el)[key].match(/\d+/g).slice(0, 3).map(Number), property);
  const [roadRed, roadGreen] = await rgb(option("Straße"), "borderTopColor");
  const [blockedRed, blockedGreen] = await rgb(settlement, "borderTopColor");
  assert.ok(roadGreen > roadRed && blockedRed > blockedGreen, "Baubare Karten haben einen grünen, gesperrte einen roten Rahmen.");
  const missing = settlement.locator(".catan-cost b.is-missing");
  await expect(missing).toHaveCount(1);
  await expect(missing).toBeVisible();
  await expect(missing).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(missing).toHaveCSS("background-image", "none");
  const [red, green, blue] = await rgb(missing, "color");
  assert.ok(red > 220 && green < 130 && blue < 130, "Die fehlende Wolle ist deutlich rot markiert.");
  await expect(option("Stadt").locator(".catan-cost b.is-missing")).toHaveText(["2", "3"]);
  await build.getByRole("button", { name: "1 Getreide, 1 Erz für Stadt anfragen" }).click();
  await choices.first().click();
  await expect(quantity("Getreide")).toHaveText("+1");
  await expect(quantity("Erz")).toHaveText("+1");
  await button("Menü schließen").click();

  await qa("Prüfsituation", "poor");
  await wood.click();
  await expect(page.getByRole("button", { name: "Anbieten", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Anfragen", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Holz tauschen/ })).toBeDisabled();
  await wood.click();
  await expect(page.getByRole("dialog", { name: "Holz" })).toHaveCount(0);
  await nav("bauen");
  await page.getByRole("button", { name: /für Stadt anfragen/ }).click();
  await choices.first().click();
  await expect(quantity("Getreide")).toHaveText("+2");
  await expect(quantity("Erz")).toHaveText("+3");
  await button("Menü schließen").click();
  await checkEmptyOffer(0);

  // Only the active player is a legal recipient when someone else takes a turn.
  await qa("Perspektive", { index: 1 });
  await shortcut("ore", "Anfragen");
  await expect(choices).toHaveCount(0);
  await expect(quantity("Erz")).toHaveText("+1");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
