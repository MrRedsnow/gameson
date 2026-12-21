// Run against `node tests/catan-ux-preview.mjs` (the existing local QA fixture).
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const baseURL = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
const output = new URL("../.wrangler/catan-menu/", import.meta.url).pathname;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const sizes = [[320, 568], [390, 844], [844, 390], [1440, 1000]];
const menu = (page, id) => page.locator(`[data-catan-menu-panel="${id}"]`);
const nav = (page, id) => page.locator(`[data-catan-menu-trigger="${id}"]`);
const tradeRecipients = (trade) => trade.locator(".catan-person-choice");
const tradeAmount = (trade, resource) => trade.getByLabel(`${resource}: Tauschmenge`, { exact: true });
const tradeStep = (trade, resource, direction) => trade.getByRole("button", { name: `${resource}: ${direction}`, exact: true });
async function chooseTradeRecipient(trade, name) {
  await trade.locator(".catan-trade-option").filter({ hasText: "Mitspielende" }).click();
  await tradeRecipients(trade).filter({ hasText: name }).click();
}
async function qa(page, change) {
  await page.locator(".qa-controls summary").click();
  await change();
  await page.locator(".qa-controls").evaluate((element) => { element.open = false; });
}
async function scenario(page, name) {
  await qa(page, () => page.getByLabel("Prüfsituation").selectOption(name));
}
async function loadPreview(page, theme) {
  const url = new URL(baseURL);
  if (theme) url.searchParams.set("defaultMapTheme", theme);
  await page.goto(url.href);
  await expect(page.locator(".catan-board")).toBeVisible();
  await expect(page.locator(".catan-nav .sr-only").first()).toHaveCSS("position","absolute");
}
async function assertStatusControls(page) {
  const bar = page.locator(".catan-status-bar");
  const status = bar.locator(".catan-status");
  const points = status.locator("button.catan-status-points");
  const expectedPoints = await page.locator(".catan-play.is-map-vote").count() ? 0 : 1;
  await expect(status).toBeVisible();
  await expect(status.locator('button:not(.catan-status-points), [role="button"], a, input, select, textarea, [tabindex]')).toHaveCount(0);
  await expect(points).toHaveCount(expectedPoints);
  await expect(bar.getByRole("button")).toHaveCount(expectedPoints);
  await expect(bar.locator(".catan-fullscreen-toggle")).toHaveCount(0);
}
async function visibleInViewport(locator, width, height) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  assert.ok(box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1, `Control clipped: ${JSON.stringify(box)} at ${width}×${height}`);
}
async function assertUnboxedStatusMetric(metric) {
  await expect(metric).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(metric).toHaveCSS("background-image", "none");
  await expect(metric).toHaveCSS("border-color", "rgba(0, 0, 0, 0)");
}
async function assertScoreboard(page, expanded) {
  await scenario(page, "rich");
  await scenario(page, "scoreboard");
  if (expanded) await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
  const play = page.locator(".catan-play");
  const points = play.getByRole("button", { name: /Punktetafel/ });
  const scoreboard = play.getByRole("region", { name: "Punktetafel", exact: true });
  const activeStats = play.locator("[data-catan-status-player-stats]");
  const rows = scoreboard.locator("[data-catan-scoreboard-player]");
  const player = (id) => scoreboard.locator(`[data-catan-scoreboard-player="${id}"]`);
  const board = play.locator(".catan-board");
  const initialViewBox = await board.getAttribute("viewBox");

  await expect(points).toHaveAttribute("aria-expanded", "false");
  await expect(points.getByText("Punkte", { exact: true })).toBeHidden();
  await assertUnboxedStatusMetric(points);
  await expect(activeStats).toHaveAttribute("data-catan-status-player-stats", "qa-0");
  await expect(activeStats.locator("[data-catan-status-player-hand]")).toHaveText("25");
  await expect(activeStats.locator("[data-catan-status-player-points]")).toHaveText("3");
  await points.tap();
  await expect(points).toHaveAttribute("aria-expanded", "true");
  await assertUnboxedStatusMetric(points);
  await expect(points).toHaveAttribute("aria-controls", await scoreboard.getAttribute("id"));
  await visibleInViewport(scoreboard, 320, 568);
  await expect(rows).toHaveCount(4);
  for (const row of await rows.all()) await visibleInViewport(row, 320, 568);
  await expect(player("qa-0").locator("[data-catan-scoreboard-points]")).toHaveText(/^3\b/);
  await expect(player("qa-1").locator("[data-catan-scoreboard-points]")).toHaveText(/^4\b/);
  await expect(player("qa-0").locator("[data-catan-scoreboard-hand]")).toHaveText(/^25\b/);
  await expect(player("qa-1").locator("[data-catan-scoreboard-hand]")).toHaveText(/^5\b/);
  await expect(player("qa-1").locator('[data-catan-scoreboard-award="longestRoad"]')).toBeVisible();
  await expect(player("qa-2").locator('[data-catan-scoreboard-award="largestArmy"]')).toBeVisible();
  await expect(scoreboard.locator("[data-catan-scoreboard-award]")).toHaveCount(2);
  // Simulate an incoming update without a pointer press on the open score view.
  await page.locator(".qa-controls button").filter({ hasText: "Bestand leeren" }).evaluate((button) => button.click());
  await expect(player("qa-0").locator("[data-catan-scoreboard-hand]")).toHaveText(/^0\b/);
  await expect(activeStats.locator("[data-catan-status-player-hand]")).toHaveText("0");
  await expect(board).toHaveAttribute("viewBox", initialViewBox);
  await page.keyboard.press("Escape");
  await expect(scoreboard).toBeHidden();
  await expect(points).toHaveAttribute("aria-expanded", "false");
  await expect(points).toBeFocused();
  if (expanded) await expect(play).toHaveClass(/is-board-expanded/);
  await points.press("Enter");
  await expect(scoreboard).toBeVisible();
  await play.locator(".catan-status-roll").tap();
  await expect(scoreboard).toBeHidden();

  await play.getByRole("button", { name: "Zug beenden", exact: true }).click();
  await expect(play.locator(".catan-status-player-name")).toHaveText("Benjamin Alexander");
  await expect(activeStats).toHaveAttribute("data-catan-status-player-stats", "qa-1");
  await expect(activeStats.locator("[data-catan-status-player-points]")).toHaveText(/^4\b/);
  await expect(activeStats.locator("[data-catan-status-player-hand]")).toHaveText(/^5\b/);
  await expect(activeStats.getByRole("img", { name: "Längste Straße", exact: true })).toBeVisible();
  await expect(activeStats.getByRole("img", { name: "Größte Rittermacht", exact: true })).toHaveCount(0);
}
async function assertSlidingHighlight(page, reducedMotion) {
  await page.emulateMedia({ reducedMotion });
  const highlight = page.locator(".catan-nav-highlight");
  for (const destination of ["uebersicht", "insel"]) {
    const { start, middle, end, target } = await highlight.evaluate(async (element, id) => {
      const button = element.parentElement.querySelector(`[data-catan-menu-trigger="${id}"]`);
      const start = element.getBoundingClientRect().left;
      button.click();
      await new Promise(requestAnimationFrame);
      const slide = element.getAnimations().find((animation) => animation.transitionProperty === "transform");
      let middle = null;
      if (slide) {
        slide.pause();
        slide.currentTime = slide.effect.getTiming().duration / 2;
        middle = element.getBoundingClientRect().left;
        slide.finish();
      }
      return { start, middle, end: element.getBoundingClientRect().toJSON(), target: button.getBoundingClientRect().toJSON() };
    }, destination);
    for (const edge of ["top", "right", "bottom", "left"]) {
      assert.ok(Math.abs(end[edge] - target[edge]) < 1, `Highlight aligns with the selected tab at its ${edge} edge`);
    }
    if (reducedMotion === "reduce") {
      assert.equal(middle, null, "Reduced motion switches the highlight immediately");
    } else {
      assert.ok(middle !== null && middle > Math.min(start, end.left) && middle < Math.max(start, end.left), "The highlight passes through an intermediate position");
    }
  }
}
async function assertResourceHand(page, { expanded, mobile }) {
  const hand = page.getByRole("group", { name: /^Deine Rohstoffe:/ });
  await expect(hand).toHaveAccessibleName(/5 Holz, 5 Lehm, 5 Wolle, 5 Getreide, 5 Erz/);
  const tiles = hand.locator(".catan-hand-resource");
  const total = tiles.last();
  const icons = hand.locator(".catan-hand-resource > svg");
  const counts = hand.locator(".catan-hand-count");
  await expect(icons).toHaveCount(6);
  await expect(counts).toHaveText(["5", "5", "5", "5", "5", "25"]);
  await expect(total).toHaveClass(/\bcatan-hand-total\b/);
  await expect(total).toHaveCSS("background-color", "rgba(12, 48, 63, 0.6)");
  await page.mouse.move(0, 0);
  const background = await total.evaluate((tile) => getComputedStyle(tile).background);
  const border = await page.locator(".catan-fullscreen-toggle").evaluate((tool) => getComputedStyle(tool).border);
  await expect(total).toHaveCSS("border", border);
  for (const tool of [".catan-fullscreen-toggle", ".catan-sound-toggle"]) {
    await expect(page.locator(tool)).toHaveCSS("background", background);
  }
  await expect(total).toHaveAccessibleName(/^25 Rohstoffkarten\./);
  await expect(total.locator("svg")).toHaveClass(/\blucide-wallet-cards\b/);
  await expect(total.locator(".catan-hand-feedback")).toHaveCount(0);
  const labels = hand.locator(".catan-hand-resource > small");
  await expect(labels).toHaveText(["Holz", "Lehm", "Wolle", "Getreide", "Erz", "Karten"]);
  for (const label of await labels.all()) {
    await expect(label).toHaveCSS("font-size", mobile ? "10.5px" : "13px");
  }
  assert.ok(await tiles.evaluateAll((entries) => {
    const boxes = entries.map((entry) => entry.getBoundingClientRect());
    return boxes.every((box, index) => Math.abs(box.top - boxes[0].top) <= 1 && (!index || box.left >= boxes[index - 1].right));
  }), "The six tiles fit side by side in one row");
  assert.ok(await labels.evaluateAll((entries) => entries.every((label) => {
    const bounds = label.getBoundingClientRect();
    const icon = label.parentElement.querySelector("svg").getBoundingClientRect();
    const count = label.previousElementSibling.getBoundingClientRect();
    const gap = bounds.top - Math.max(icon.bottom, count.bottom);
    return getComputedStyle(label).visibility === "visible" && bounds.width > 1 && bounds.height > 1 && gap >= 0 && gap <= 3;
  })), "Each resource name is visible directly beneath its icon and count");
  const { x, width, height } = await hand.boundingBox();
  if (expanded || !mobile) {
    const status = await page.locator(".catan-status-bar").boundingBox();
    assert.ok(Math.abs(x - status.x) <= 1 && Math.abs(x + width - status.x - status.width) <= 1, "The resource hand aligns with both edges of the status bar");
  }
  if (!mobile) {
    await expect(icons.first()).toHaveCSS("width", "28px");
    await expect(counts.first()).toHaveCSS("font-size", "22px");
    assert.ok(height >= 56 && height <= 62, "Desktop tiles leave room for the larger icon, count and label");
  } else if (expanded) {
    assert.ok(width >= page.viewportSize().width - 12, "The fullscreen hand fills the viewport inside its side padding");
    assert.ok(height >= 42 && height <= 46, "Fullscreen mobile tiles leave room above and below their contents");
  } else {
    assert.ok(width <= 400 && height === 44, "The compact mobile row retains its 44px tiles in normal view");
  }
  assert.ok(await tiles.evaluateAll((entries) => entries.every((tile) => {
    const style = getComputedStyle(tile);
    return style.borderWidth === "1px" && !style.boxShadow.includes("inset");
  })), "Each resource tile has a uniform border without an inner highlight");
}
async function assertFullscreenChrome(page, width, height) {
  const exit = page.getByRole("button", { name: "Vollbild der Insel schließen", exact: true });
  await visibleInViewport(exit, width, height);
  await expect(exit).toBeFocused();
  await expect(page.getByRole("button", { name: "Insel vergrößern", exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Insel verkleinern", exact: true })).toBeHidden();
  await visibleInViewport(page.getByRole("button", { name: "Ganze Insel anzeigen und zentrieren", exact: true }), width, height);
  const roll = page.locator(".catan-status-roll");
  await expect(roll.getByRole("img", { name: "Würfel: 3 und 3, Summe 6", exact: true })).toBeVisible();
  await expect(roll).toHaveText("");
}
async function assertCheatMenu() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  page.on("pageerror", (error) => errors.push(error.message));
  await loadPreview(page);
  const hand = page.locator(".catan-hand-strip");
  const cards = hand.locator(".catan-hand-total");
  const counter = page.locator("[data-catan-status-player-hand] svg");
  const tapCards = async (count = 5, target = cards) => {
    for (let i = 0; i < count; i++) await target.tap();
  };
  const panel = page.getByRole("dialog", { name: "Mogeln", exact: true });
  const confirm = panel.getByRole("button", { name: "Mogeln", exact: true });
  const more = (name) => panel.getByRole("button", { name: `Aus der Bank: mehr ${name}`, exact: true });
  const hint = page.locator(".catan-status-hint");
  const original = await hint.textContent();
  const oldSequence = ["Holz", "Lehm", "Wolle", "Getreide", "Erz", "Karten", "Erz", "Getreide", "Wolle", "Lehm", "Holz"];
  for (const name of oldSequence) await hand.getByText(name, { exact: true }).tap();
  await expect(panel).toHaveCount(0);
  await tapCards(4);
  await expect(panel).toHaveCount(0);
  await hand.getByText("Holz", { exact: true }).tap();
  await tapCards(4);
  await expect(panel).toHaveCount(0);
  await cards.getByText("Karten", { exact: true }).tap();
  await expect(panel).toBeFocused();
  await expect(confirm).toBeDisabled();
  await expect(panel).toContainText("10 Sekunden");
  await expect(panel).toContainText("doppelt so viele Karten");
  await expect(panel).toContainText("maximal 3");
  await page.screenshot({ path: `${output}mogeln-start.png` });
  await more("Lehm").tap();
  await expect(panel).toContainText("2 eigene Karten");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(cards).toBeFocused();
  await expect(hint).toHaveText(original);

  // Simulate mobile browsers that skip the compatibility click after a tap.
  await tapCards(4, counter);
  await expect(panel).toHaveCount(0);
  await page.evaluate(() => window.addEventListener("click", event => event.stopPropagation(), { capture: true, once: true }));
  await counter.tap();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cards).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");

  await page.locator(".catan-fullscreen-toggle").tap();
  await tapCards();
  await expect(confirm).toBeDisabled();
  for (const name of ["Holz", "Holz", "Erz"]) await more(name).tap();
  await expect(panel).toContainText("6 eigene Karten");
  await expect(more("Lehm")).toBeDisabled();
  await page.screenshot({ path: `${output}cheat-menu.png` });
  await confirm.tap();
  await expect(panel).toHaveCount(0);
  const unchanged = ["5", "5", "5", "5", "5", "25"];
  const report = page.getByRole("button", { name: "Hat gemogelt", exact: true });
  await expect(hand.locator("b")).toHaveText(unchanged);
  await expect(hint).toHaveText("Hat gemogelt");
  await expect(report).toHaveCount(0);
  await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-1"));
  await visibleInViewport(report, 390, 844);
  await expect(cards).toBeDisabled();
  await expect(page.locator(".catan-event-notice")).toBeHidden();
  await page.screenshot({ path: `${output}cheat-status.png` });
  await report.tap();
  await expect(report).toHaveCount(0);
  const notice = page.locator(".catan-cheat-notice [role=alert]");
  await expect(notice).toContainText("Benjamin Alexander hat Anna beim Mogeln erwischt!");
  await expect(notice).toContainText("Anna wollte 2 Holz und 1 Erz nehmen und muss jetzt 6 eigene Karten abgeben.");
  await page.screenshot({ path: `${output}cheat-caught.png` });
  await page.getByRole("button", { name: "Meldung schließen", exact: true }).tap();
  await expect(notice).toHaveCount(0);
  await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-0"));
  await expect(hand.locator("b")).toHaveText(unchanged);
  await expect(notice).toHaveCount(0);

  const discard = page.getByRole("dialog", { name: "Rohstoffe abgeben", exact: true });
  const submit = discard.getByRole("button", { name: "Abgabe bestätigen", exact: true });
  await expect(discard).toBeVisible();
  await expect(discard.getByRole("alert")).toContainText("2 Holz und 1 Erz");
  await page.screenshot({ path: `${output}mogeln-abgabe.png` });
  for (let i = 0; i < 5; i++) await discard.getByRole("button", { name: "Abgeben: mehr Lehm" }).tap();
  await expect(submit).toBeDisabled();
  await discard.getByRole("button", { name: "Abgeben: mehr Wolle" }).tap();
  await submit.tap();
  await expect(discard).toHaveCount(0);
  const afterPenalty = ["5", "0", "4", "5", "5", "19"];
  await expect(hand.locator("b")).toHaveText(afterPenalty);

  await tapCards();
  await more("Erz").tap();
  await confirm.tap();
  await expect(hint).toHaveText("Hat gemogelt");
  await expect(hand.locator("b")).toHaveText(afterPenalty);
  await expect(hand.locator("b")).toHaveText(["5", "0", "4", "5", "6", "20"], { timeout: 13000 });
  await expect(hint).toHaveText(original);
  await expect(cards).toBeEnabled();

  await page.getByRole("button", { name: "Zug beenden", exact: true }).tap();
  await expect(cards).toBeDisabled();
  await tapCards(5, counter);
  await expect(panel).toHaveCount(0);
  await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-1"));
  await expect(cards.locator("b")).toHaveText("5");
  await tapCards();
  await more("Holz").tap();
  await more("Lehm").tap();
  await expect(panel).toContainText("4 eigene Karten");
  await expect(more("Erz")).toBeDisabled();
  await expect(confirm).toBeEnabled();
  await page.keyboard.press("Escape");

  await scenario(page, "poor");
  await expect(cards.locator("b")).toHaveText("0");
  await tapCards();
  await expect(panel).toContainText("Bei leerer Hand entfällt die Strafe");
  await more("Holz").tap();
  await expect(more("Lehm")).toBeDisabled();
  await expect(confirm).toBeEnabled();
  await page.close();
}
async function assertTradeEditor() {
  const tradePage = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  tradePage.on("pageerror", (error) => errors.push(error.message));
  await loadPreview(tradePage);
  await nav(tradePage, "handel").click();
  const trade = menu(tradePage, "handel");
  await chooseTradeRecipient(trade, "Benjamin Alexander");
  const submit = trade.getByRole("button", { name: "Handel anbieten", exact: true });
  const woodMinus = tradeStep(trade, "Holz", "Minus");
  const woodPlus = tradeStep(trade, "Holz", "Plus");
  const orePlus = tradeStep(trade, "Erz", "Plus");
  await expect(trade.getByRole("heading", { name: "Angebot an Benjamin Alexander", exact: true })).toBeVisible();
  await woodPlus.click();
  await expect(tradeAmount(trade, "Holz")).toHaveText("+1");
  await woodMinus.click();
  await expect(tradeAmount(trade, "Holz")).toHaveText("0");
  for (let i = 0; i < 5; i++) await woodMinus.click();
  await expect(tradeAmount(trade, "Holz")).toHaveText("−5");
  await expect(woodMinus).toBeDisabled();
  for (let i = 0; i < 19; i++) await orePlus.click();
  await expect(tradeAmount(trade, "Erz")).toHaveText("+19");
  await expect(orePlus).toBeDisabled();
  for (let i = 0; i < 18; i++) await tradeStep(trade, "Erz", "Minus").click();
  for (let i = 0; i < 3; i++) await woodPlus.click();
  await expect(tradeAmount(trade, "Holz")).toHaveText("−2");
  await expect(tradeAmount(trade, "Erz")).toHaveText("+1");
  await trade.getByRole("button", { name: "Einen Schritt zurück", exact: true }).click();
  await tradeRecipients(trade).filter({ hasText: "Benjamin Alexander" }).click();
  await expect(tradeAmount(trade, "Holz")).toHaveText("−2");
  await expect(tradeAmount(trade, "Erz")).toHaveText("+1");
  await qa(tradePage, () => tradePage.getByLabel("Aktion ablehnen", { exact: true }).check());
  await expect(trade).toBeHidden();
  await nav(tradePage, "handel").click();
  await chooseTradeRecipient(trade, "Benjamin Alexander");
  await submit.click();
  await expect(tradePage.getByRole("alert")).toContainText("Die Aktion wurde abgelehnt");
  await expect(tradeAmount(trade, "Holz")).toHaveText("−2");
  await expect(tradeAmount(trade, "Erz")).toHaveText("+1");
  await qa(tradePage, () => tradePage.getByLabel("Aktion ablehnen", { exact: true }).uncheck());
  await nav(tradePage, "handel").click();
  await chooseTradeRecipient(trade, "Benjamin Alexander");
  await submit.click();
  await trade.getByRole("button", { name: /^Eigene Angebote/ }).click();
  await trade.getByRole("button", { name: "Ändern", exact: true }).click();
  await expect(tradeAmount(trade, "Holz")).toHaveText("−2");
  await expect(tradeAmount(trade, "Erz")).toHaveText("+1");
  await woodMinus.click();
  await trade.getByRole("button", { name: "Änderung senden", exact: true }).click();
  await qa(tradePage, () => tradePage.getByLabel("Perspektive").selectOption("qa-1"));
  await expect(trade.getByRole("heading", { name: "Angebot von Anna", exact: true })).toBeVisible();
  await trade.getByRole("button", { name: "Gegenangebot", exact: true }).click();
  await expect(trade.getByRole("heading", { name: "Angebot an Anna", exact: true })).toBeVisible();
  await expect(tradeAmount(trade, "Holz")).toHaveText("+3");
  await expect(tradeAmount(trade, "Erz")).toHaveText("−1");
  await tradeStep(trade, "Holz", "Plus").click();
  await trade.getByRole("button", { name: "Gegenangebot senden", exact: true }).click();
  await qa(tradePage, () => tradePage.getByLabel("Perspektive").selectOption("qa-0"));
  await expect(trade.getByRole("heading", { name: "Angebot von Benjamin Alexander", exact: true })).toBeVisible();
  await expect(trade.locator(".catan-exchange")).toContainText(/Du gibst\s*4 Holz/);
  await expect(trade.locator(".catan-exchange")).toContainText(/Du erhältst\s*1 Erz/);

  for (const [width, height] of [[320, 568], [844, 390]]) for (const expanded of [false, true]) {
    await scenario(tradePage, "poor");
    await scenario(tradePage, "rich");
    await tradePage.setViewportSize({ width, height });
    await qa(tradePage, () => tradePage.getByLabel("Text 200%").check());
    if (expanded) await tradePage.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
    await nav(tradePage, "handel").click();
    await chooseTradeRecipient(trade, "An alle schicken");
    await woodMinus.click();
    await orePlus.click();
    await expect(submit).toBeEnabled();
    await submit.click({ trial: true });
    await visibleInViewport(submit, width, height);
    assert.ok(await trade.locator(".catan-screen-body").evaluate((body) => body.scrollWidth <= body.clientWidth + 1), "Trade editor fits horizontally at 200% text");
    await qa(tradePage, () => tradePage.getByRole("button", { name: "Bestand leeren", exact: true }).click());
    await nav(tradePage, "handel").click();
    await chooseTradeRecipient(trade, "An alle schicken");
    await expect(submit).toBeDisabled();
    await expect(tradeAmount(trade, "Holz")).toHaveText("−1");
    await woodPlus.click();
    await expect(tradeAmount(trade, "Holz")).toHaveText("0");
  }
  await tradePage.close();
}

async function assertOneSidedTrades() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  page.on("pageerror", (error) => errors.push(error.message));
  await loadPreview(page);
  const trade = menu(page, "handel");
  const hand = page.getByRole("group", { name: /^Deine Rohstoffe:/ });
  await nav(page, "handel").click();
  await chooseTradeRecipient(trade, "Benjamin Alexander");
  await tradeStep(trade, "Holz", "Minus").click();
  await trade.getByRole("button", { name: "Geschenk anbieten", exact: true }).click();
  await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-1"));
  await expect(trade.getByText("Geschenk", { exact: true })).toBeVisible();
  await expect(trade.locator(".catan-exchange")).toContainText(/Du gibst\s*Keine Rohstoffe/);
  await expect(trade.locator(".catan-exchange")).toContainText(/Du erhältst\s*1 Holz/);
  await trade.getByRole("button", { name: "Geschenk annehmen", exact: true }).click();
  await expect(trade).toBeHidden();
  await expect(hand).toHaveAccessibleName(/2 Holz, 1 Lehm, 1 Wolle, 1 Getreide, 1 Erz/);

  await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-0"));
  await nav(page, "handel").click();
  await chooseTradeRecipient(trade, "Benjamin Alexander");
  await tradeStep(trade, "Erz", "Plus").click();
  await trade.getByRole("button", { name: "Rohstoffe anfragen", exact: true }).click();
  await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-1"));
  await expect(trade.getByText("Rohstoffanfrage", { exact: true })).toBeVisible();
  await expect(trade.locator(".catan-exchange")).toContainText(/Du gibst\s*1 Erz/);
  await expect(trade.locator(".catan-exchange")).toContainText(/Du erhältst\s*Keine Rohstoffe/);
  await trade.getByRole("button", { name: "Rohstoffe geben", exact: true }).click();
  await expect(trade).toBeHidden();
  await expect(hand).toHaveAccessibleName(/2 Holz, 1 Lehm, 1 Wolle, 1 Getreide, 0 Erz/);
  await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-0"));
  await expect(hand).toHaveAccessibleName(/4 Holz, 5 Lehm, 5 Wolle, 5 Getreide, 6 Erz/);
  await page.close();
}
try {
  await assertCheatMenu();
  for (const [width, height] of sizes) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
    page.on("pageerror", (error) => errors.push(error.message));
    // Exercise the supported expanded layout even without native fullscreen.
    await page.addInitScript(() => Object.defineProperty(document, "fullscreenEnabled", { value: false }));
    await loadPreview(page, "classic");
    await expect(page.locator(".catan-board")).toBeVisible();
    await page.evaluate(() => {
      window.qaBoard = document.querySelector(".catan-board");
      window.qaHand = document.querySelector(".catan-hand-bar");
      window.qaFullscreenToggle = document.querySelector(".catan-fullscreen-toggle");
    });
    for (const expanded of [false, true]) {
      if (expanded) {
        await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
        await assertFullscreenChrome(page, width, height);
      } else {
        await visibleInViewport(page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }), width, height);
        await expect(page.getByRole("button", { name: "Insel vergrößern", exact: true })).toBeHidden();
        await expect(page.getByRole("button", { name: "Insel verkleinern", exact: true })).toBeHidden();
        await visibleInViewport(page.getByRole("button", { name: "Ganze Insel anzeigen und zentrieren", exact: true }), width, height);
        const roll = page.locator(".catan-status-roll");
        await expect(roll.getByRole("img", { name: "Würfel: 3 und 3, Summe 6", exact: true })).toBeVisible();
        await expect(roll).toHaveText("");
      }
      await assertSlidingHighlight(page, "no-preference");
      await assertSlidingHighlight(page, "reduce");
      await assertResourceHand(page, { expanded, mobile: width < 900 });
      const development = nav(page, "karten");
      await expect(development.locator(".catan-nav-label")).toHaveText("Entw.");
      await expect(development.locator(".catan-nav-icon > svg")).toHaveClass(/\blucide-file-badge\b/);
      await expect(development.locator(".catan-nav-badge")).toHaveText("0");
      await expect(development).toHaveAccessibleName("Entwicklungskarten öffnen, 0 Entwicklungskarten");
      const activeName = page.locator(".catan-status-player-name");
      await expect(activeName).toBeVisible();
      await expect(activeName).toHaveText("Anna");
      const fullscreenToggle = page.locator(".catan-island-tools > .catan-fullscreen-toggle");
      const soundToggle = page.locator(".catan-island-tools > .catan-sound-toggle");
      await visibleInViewport(fullscreenToggle, width, height);
      await visibleInViewport(soundToggle, width, height);
      const fullscreenBox = await fullscreenToggle.boundingBox();
      const soundBox = await soundToggle.boundingBox();
      assert.ok(fullscreenBox.x === soundBox.x && fullscreenBox.y + fullscreenBox.height < soundBox.y, "Fullscreen and sound controls stack in the map toolbar");
      assert.ok(await page.evaluate(() => window.qaFullscreenToggle === document.querySelector(".catan-fullscreen-toggle")), "Entering fullscreen must preserve the toggle instance");
      await assertUnboxedStatusMetric(page.locator(".catan-status-roll"));
      const points = page.getByRole("button", { name: /Punktetafel/ });
      await points.hover();
      await assertUnboxedStatusMetric(points);
      const endTurn = page.getByRole("button", { name: "Zug beenden", exact: true });
      await visibleInViewport(endTurn, width, height);
      await page.mouse.move(1, 1);
      await expect(endTurn).toHaveCSS("background-color", "rgb(239, 209, 138)");
      await expect(endTurn).toHaveCSS("color", "rgb(28, 43, 49)");
      await expect(endTurn).toHaveCSS("border-radius", "12px");
      await expect(page.locator(".catan-board-panel")).toHaveCSS("border-radius", expanded ? "0px" : "18px");
      await expect(page.locator(".catan-status .catan-end-turn")).toHaveCount(0);
      const endTurnBox = await endTurn.boundingBox();
      const actionsBox = await page.locator(".catan-island-toolbar > .catan-screen-actions").boundingBox();
      assert.ok(Math.abs(endTurnBox.x + endTurnBox.width / 2 - actionsBox.x - actionsBox.width / 2) < 1, "End turn must be centered in the space reserved for turn actions");
      for (const id of ["bauen", "handel", "karten", "uebersicht"]) {
        await nav(page, id).click();
        await assertStatusControls(page);
        const panel = menu(page, id);
        await expect(panel).toBeVisible();
        await expect(endTurn).toBeHidden();
        await expect(fullscreenToggle).toBeHidden();
        await expect(page.locator(".catan-island-dock")).toHaveAttribute("data-menu-hidden", "true");
        await expect(page.locator(".catan-island-dock")).toHaveAttribute("inert", "");
        await expect(page.locator(".catan-island-dock")).toHaveAttribute("aria-hidden", "true");
        await expect(page.locator(".catan-board")).toBeVisible();
        await expect(panel.locator(".catan-screen-heading .catan-menu-close")).toBeVisible();
        assert.ok(await page.evaluate(() => window.qaBoard === document.querySelector(".catan-board") && window.qaHand === document.querySelector(".catan-hand-bar")), "Map and resource hand must retain their instances");
        await visibleInViewport(page.locator(".catan-nav"), width, height);
        await visibleInViewport(panel.locator(".catan-menu-close"), width, height);
        const footer = panel.locator(".catan-screen-actions");
        if (await footer.count()) await visibleInViewport(footer, width, height);
        if (id === "bauen") {
          await expect(panel.locator(".catan-build-choice").first()).toHaveCSS("border-radius", "16px");
          await expect(panel.locator(".catan-build-choice").first()).toHaveCSS("box-shadow", "none");
        }
        if (width >= 1024) {
          const fitting = await panel.evaluate((element) => {
            const body = element.querySelector(".catan-screen-body");
            const heading = element.querySelector(".catan-screen-heading");
            const footer = element.querySelector(".catan-screen-actions");
            return { height:element.getBoundingClientRect().height, cap:parseFloat(getComputedStyle(element).maxHeight), bodyHeight:body.clientHeight, contentHeight:body.scrollHeight, headingHeight:heading.getBoundingClientRect().height, footerHeight:footer?.getBoundingClientRect().height ?? 0 };
          });
          assert.ok(fitting.height <= fitting.cap + 1, "Desktop menu respects its existing height budget");
          assert.ok(fitting.bodyHeight <= fitting.contentHeight + 1, "Short desktop menu does not inflate its content area");
          if (id === "bauen" || id === "handel") assert.ok(fitting.height < fitting.cap - 20, "Short desktop menu fits its content instead of filling the height cap");
        }
        if (expanded) {
          const hand = await page.locator(".catan-hand-bar").boundingBox();
          const sheet = await panel.boundingBox();
          assert.ok(hand.y + hand.height <= sheet.y + 1, "Fullscreen resources must clear the menu");
        }
        await page.screenshot({ path: `${output}${width}x${height}-${expanded ? "expanded" : "normal"}-${id}.png` });
        if (id === "handel") {
          await panel.getByRole("button", { name: /^Hafen & Bank/ }).click();
          await expect(panel.getByRole("heading", { name: "Hafen & Bank", exact: true })).toBeVisible();
        }
        await panel.getByRole("button", { name: "Menü schließen", exact: true }).click();
        await expect(panel).toBeHidden();
        await expect(endTurn).toBeVisible();
        await expect(fullscreenToggle).toBeVisible();
        await expect(nav(page, id)).toBeFocused();
        if (id === "handel") {
          await nav(page, id).click();
          await expect(panel.getByRole("heading", { name: "Handeln", exact: true })).toBeVisible();
          await nav(page, id).click();
        }
      }
    }
    await scenario(page, "rich");
    await nav(page, "handel").click();
    const trade = menu(page, "handel");
    await trade.locator(".catan-trade-option").filter({ hasText: "Mitspielende" }).click();
    const recipients = tradeRecipients(trade);
    await expect(recipients).toHaveCount(4);
    await expect(recipients.first()).toContainText("An alle schicken");
    await page.screenshot({ path: `${output}${width}x${height}-trade-recipients.png` });
    await recipients.first().click();
    await expect(trade.getByRole("heading", { name: "Angebot an alle", exact: true })).toBeVisible();
    await expect(trade.locator(".catan-trade-quantity")).toHaveCount(5);
    await expect(trade.getByText("− Du gibst ab", { exact: true })).toBeVisible();
    await expect(trade.getByText("+ Du erhältst", { exact: true })).toBeVisible();
    const submit = trade.getByRole("button", { name: "Handel anbieten", exact: true });
    await expect(submit).toBeDisabled();
    await tradeStep(trade, "Holz", "Minus").click();
    await expect(tradeAmount(trade, "Holz")).toHaveText("−1");
    await expect(trade.getByRole("button", { name: "Geschenk anbieten", exact: true })).toBeEnabled();
    await tradeStep(trade, "Erz", "Plus").click();
    await expect(tradeAmount(trade, "Erz")).toHaveText("+1");
    await expect(trade.getByText("−1 Holz", { exact: true })).toBeVisible();
    await expect(trade.getByText("+1 Erz", { exact: true })).toBeVisible();
    await visibleInViewport(submit, width, height);
    await submit.click();
    await trade.getByRole("button", { name: /^Eigene Angebote/ }).click();
    await expect(trade.getByRole("heading", { name: "Angebot an alle", exact: true })).toBeVisible();
    await expect(trade.getByText(/Benjamin Alexander, Clara, Dominik Maximilian können dein Angebot annehmen/)).toBeVisible();
    await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-1"));
    await expect(trade.getByRole("heading", { name: "Angebot von Anna", exact: true })).toBeVisible();
    await trade.getByRole("button", { name: "Ablehnen", exact: true }).click();
    await expect(trade.getByText(/Du hast dieses Angebot abgelehnt/)).toBeVisible();
    await expect(trade.getByRole("button", { name: "Annehmen", exact: true })).toHaveCount(0);
    await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-2"));
    await expect(trade.getByRole("heading", { name: "Angebot von Anna", exact: true })).toBeVisible();
    await expect(trade.locator(".catan-exchange")).toContainText(/Du gibst\s*1 Erz/);
    await expect(trade.locator(".catan-exchange")).toContainText(/Du erhältst\s*1 Holz/);
    await trade.getByRole("button", { name: "Annehmen", exact: true }).click();
    await expect(trade).toBeHidden();
    await expect(nav(page, "insel")).toHaveAttribute("aria-pressed", "true");
    await qa(page, () => page.getByLabel("Perspektive").selectOption("qa-3"));
    await nav(page, "handel").click();
    await trade.locator(".catan-trade-option").filter({ hasText: "Mitspielende" }).click();
    await expect(trade.getByRole("heading", { name: "Angebot an Anna", exact: true })).toBeFocused();
    await expect(trade.locator(".catan-person-choice")).toHaveCount(0);
    await trade.getByRole("button", { name: "Einen Schritt zurück", exact: true }).click();
    await expect(trade.getByRole("heading", { name: "Handeln", exact: true })).toBeFocused();
    await page.close();
  }

  await assertTradeEditor();
  await assertOneSidedTrades();

  const desktop = await browser.newPage({ viewport:{width:1440,height:1000}, reducedMotion:"reduce" });
  desktop.on("pageerror", (error) => errors.push(error.message));
  await loadPreview(desktop);
  for (const expanded of [false,true]) {
    await scenario(desktop,"rich");
    await scenario(desktop,"history");
    if (expanded) await desktop.getByRole("button", { name:"Insel im Vollbild öffnen", exact:true }).click();
    const board = desktop.locator(".catan-island-canvas"); const boardBox = await board.boundingBox();
    await nav(desktop,"uebersicht").click();
    const overview = menu(desktop,"uebersicht");
    await overview.getByRole("button", {name:"Spielverlauf",exact:true}).click();
    const body = overview.locator(".catan-screen-body");
    assert.ok(await body.evaluate((element) => element.scrollHeight > element.clientHeight + 100), "Long desktop histories scroll inside the capped menu");
    const heading = overview.locator(".catan-screen-heading"); const headingBox = await heading.boundingBox();
    const footer = overview.locator(".catan-screen-actions"); const footerBox = await footer.count() ? await footer.boundingBox() : null;
    await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    assert.deepEqual(await heading.boundingBox(),headingBox,"Scrolling long desktop history keeps its heading fixed");
    if (footerBox) assert.deepEqual(await footer.boundingBox(),footerBox,"Scrolling keeps the footer fixed");
    assert.deepEqual(await board.boundingBox(),boardBox,"A long desktop menu preserves island dimensions");
    await visibleInViewport(heading,1440,1000);
    if (footerBox) await visibleInViewport(footer,1440,1000);
    await desktop.screenshot({path:`${output}1440x1000-${expanded ? "expanded" : "normal"}-history.png`});
    await qa(desktop, () => desktop.getByLabel("Text 200%").check());
    await nav(desktop,"bauen").click();
    const build = menu(desktop,"bauen"); const buildBody = build.locator(".catan-screen-body");
    assert.ok(await buildBody.evaluate((element) => element.scrollHeight > element.clientHeight + 10), "Enlarged desktop build options scroll at the cap");
    const buildHeading = build.locator(".catan-screen-heading"); const buildFooter = build.locator(".catan-screen-actions");
    const buildHeadingBox = await buildHeading.boundingBox(); const buildFooterBox = await buildFooter.boundingBox();
    await buildBody.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    assert.deepEqual(await buildHeading.boundingBox(),buildHeadingBox,"Enlarged-text desktop heading stays fixed");
    assert.deepEqual(await buildFooter.boundingBox(),buildFooterBox,"Enlarged-text desktop confirmation stays fixed");
    await visibleInViewport(buildFooter,1440,1000);
    await desktop.screenshot({path:`${output}1440x1000-${expanded ? "expanded" : "normal"}-build-text200.png`});
    await qa(desktop, () => desktop.getByLabel("Text 200%").uncheck());
  }
  await desktop.close();

  const widePhone = await browser.newPage({ viewport: { width: 956, height: 440 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  widePhone.on("pageerror", (error) => errors.push(error.message));
  await widePhone.addInitScript(() => Object.defineProperty(document, "fullscreenEnabled", { value: false }));
  await loadPreview(widePhone, "classic");
  await widePhone.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
  await assertResourceHand(widePhone, { expanded: true, mobile: true });
  await widePhone.close();

  const scoreboardPhone = await browser.newPage({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  scoreboardPhone.on("pageerror", (error) => errors.push(error.message));
  await loadPreview(scoreboardPhone);
  for (const expanded of [false, true]) await assertScoreboard(scoreboardPhone, expanded);
  await scoreboardPhone.close();

  console.log("Catan menu layouts passed at four viewport sizes, with fullscreen resources also checked on a wide landscape phone.");
  const statusPage = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  statusPage.on("pageerror", (error) => errors.push(error.message));
  await loadPreview(statusPage);
  for (const expanded of [false, true]) for (const name of ["map-vote", "map-waiting", "map-tie", "map-tie-guest", "setup", "setup-road", "roll", "rich", "discard", "robber", "steal", "free-roads", "incoming", "outgoing", "waiting", "finished"]) {
    await scenario(statusPage, name);
    await nav(statusPage, "insel").click();
    if (expanded) await statusPage.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
    const victoryTitle = statusPage.locator(".catan-status .catan-victory-title");
    if (expanded && name === "finished") {
      await expect(victoryTitle).toHaveText("Sieg! Anna gewinnt");
      await expect(statusPage.locator(".catan-status-points")).toHaveText("12 / 12");
      await statusPage.locator(".catan-status-points").click();
      const scores = statusPage.getByRole("region", { name: "Punktetafel" });
      await expect(scores.getByText("Partie beendet")).toBeVisible();
      await expect(scores.locator("[data-catan-scoreboard-points]").first()).toHaveText("12 / 12");
      await statusPage.keyboard.press("Escape");
    } else {
      await expect(victoryTitle).toHaveCount(0);
    }
    if (name === "waiting") await expect(statusPage.locator(".catan-status-player-name")).toHaveText("Anna");
    for (const local of [false, true]) {
      await qa(statusPage, () => statusPage.getByLabel("Lokales Spiel", { exact: true }).setChecked(local));
      await assertStatusControls(statusPage);
      for (const id of ["karten", "bauen", "handel", "uebersicht"]) {
        if (await nav(statusPage, id).isDisabled()) continue;
        await nav(statusPage, id).click();
        await expect(menu(statusPage, id)).toBeVisible();
        await assertStatusControls(statusPage);
      }
      await qa(statusPage, async () => {
        await statusPage.getByLabel("Aktion blockieren", { exact: true }).check();
        await statusPage.getByRole("checkbox", { name: "Verbindung unterbrochen", exact: true }).check();
      });
      await nav(statusPage, "uebersicht").click();
      await assertStatusControls(statusPage);
      await expect(statusPage.locator(".catan-status-offline")).toBeVisible();
      await qa(statusPage, async () => {
        await statusPage.getByLabel("Aktion blockieren", { exact: true }).uncheck();
        await statusPage.getByRole("checkbox", { name: "Verbindung unterbrochen", exact: true }).uncheck();
      });
    }
  }

  console.log("Catan status controls passed for all phases with open menus, local/online play and normal/expanded layouts.");
  // Opening a menu during an active placement used to insert a header button.
  for (const expanded of [false, true]) for (const [name, building] of [["rich", "Straße"], ["build-settlement", "Siedlung"], ["rich", "Stadt"]]) {
    await scenario(statusPage, name);
    await nav(statusPage, "insel").click();
    if (expanded) await statusPage.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
    await nav(statusPage, "bauen").click();
    await menu(statusPage, "bauen").locator(".catan-build-choice").filter({ has: statusPage.locator("strong", { hasText: new RegExp(`^${building}$`) }) }).click();
    await menu(statusPage, "bauen").getByRole("button", { name: "Auswählen", exact: true }).press("Enter");
    const firstPlacement = statusPage.getByRole("button", { name: new RegExp(`^${building} auf (Weg|Kreuzung)`) }).first();
    await expect(firstPlacement).toBeVisible();
    await expect(firstPlacement).toBeFocused();
    for (const id of ["karten", "bauen", "handel", "uebersicht"]) {
      await nav(statusPage, id).click();
      await assertStatusControls(statusPage);
    }
    await nav(statusPage, "insel").click();
    await statusPage.getByRole("button", { name: "Abbrechen", exact: true }).click();
    await expect(menu(statusPage, "bauen")).toBeVisible();
  }

  console.log("Catan status controls passed during road, settlement and city placement.");
  // Privacy controls live in Overview and still close fullscreen before handoff.
  for (const [width, height] of sizes) for (const expanded of [false, true]) for (const name of ["rich", "map-vote"]) {
    await statusPage.setViewportSize({ width, height });
    await scenario(statusPage, name);
    await nav(statusPage, "insel").click();
    if (expanded) await statusPage.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
    await qa(statusPage, () => statusPage.getByLabel("Lokales Spiel", { exact: true }).check());
    await nav(statusPage, "uebersicht").click();
    const hide = menu(statusPage, "uebersicht").getByRole("button", { name: name === "map-vote" ? "Gerät weitergeben" : "Handkarten verdecken", exact: true });
    await hide.scrollIntoViewIfNeeded();
    await visibleInViewport(hide, width, height);
    await visibleInViewport(menu(statusPage, "uebersicht").getByRole("link", { name: "Zur Spielauswahl", exact: true }), width, height);
    await statusPage.screenshot({ path: `${output}${width}x${height}-${expanded ? "expanded" : "normal"}-${name}-local-overview.png` });
    const count = Number(await statusPage.locator('output[aria-label="Verdeckte Handkarten"]').textContent());
    await hide.click();
    await expect(statusPage.locator('output[aria-label="Verdeckte Handkarten"]')).toHaveText(String(count + 1));
    await expect(statusPage.locator(".catan-play")).not.toHaveClass(/is-board-expanded/);
    await assertStatusControls(statusPage);
    await qa(statusPage, () => statusPage.getByLabel("Lokales Spiel", { exact: true }).uncheck());
    await nav(statusPage, "uebersicht").click();
    await expect(menu(statusPage, "uebersicht").locator(".catan-hide-button")).toHaveCount(0);
  }
  await statusPage.close();

  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => Object.defineProperty(document, "fullscreenEnabled", { value: false }));
  await loadPreview(page, "classic");
  const build = menu(page, "bauen");
  const road = build.locator(".catan-build-choice").filter({ has: page.locator("strong", { hasText: /^Straße$/ }) });
  const development = build.locator(".catan-build-choice").filter({ hasText: "Entwicklungskarte kaufen" });
  await nav(page, "bauen").click();
  await expect(build.getByRole("button", { name: "Auswählen", exact: true })).toBeDisabled();
  await expect(build.getByRole("button", { name: "Auswählen", exact: true })).toHaveCSS("opacity", "1");
  await road.hover();
  await expect(road).toHaveCSS("background-color", "rgba(255, 255, 255, 0.07)");
  const sequence = await page.locator(".catan-play").getAttribute("data-catan-sequence");
  await road.click();
  await expect(road).toHaveAttribute("aria-pressed", "true");
  await expect(road).toHaveCSS("background-color", "rgba(242, 211, 139, 0.12)");
  await page.mouse.move(1, 1);
  await expect(build.getByRole("button", { name: "Auswählen", exact: true })).toHaveCSS("background-color", "rgb(239, 209, 138)");
  await expect(build.getByRole("button", { name: "Auswählen", exact: true })).toHaveCSS("color", "rgb(28, 43, 49)");
  await expect(page.locator(".catan-play")).toHaveAttribute("data-catan-sequence", sequence);
  await expect(build).toBeVisible();
  await nav(page, "karten").click();
  await nav(page, "bauen").click();
  await expect(road).toHaveAttribute("aria-pressed", "true");
  await nav(page, "insel").click();
  await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
  await nav(page, "bauen").click();
  await expect(road).toHaveAttribute("aria-pressed", "true");
  await build.getByRole("button", { name: "Auswählen", exact: true }).click();
  await expect(build).toBeHidden();
  await expect(page.getByRole("button", { name: /^Straße auf Weg/ }).first()).toBeVisible();
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(road).toHaveAttribute("aria-pressed", "false");
  await development.click();
  await qa(page, () => page.getByLabel("Aktion ablehnen").check());
  await nav(page, "bauen").click();
  await build.getByRole("button", { name: "Auswählen", exact: true }).click();
  await expect(development).toHaveAttribute("aria-pressed", "true");
  await expect(build).toBeVisible();
  await qa(page, () => page.getByLabel("Aktion ablehnen").uncheck());
  await qa(page, () => page.getByLabel("Aktion blockieren").check());
  await nav(page, "bauen").click();
  await expect(build.getByRole("button", { name: "Auswählen", exact: true })).toBeDisabled();
  await qa(page, () => page.getByLabel("Aktion blockieren").uncheck());
  await nav(page, "bauen").click();
  await build.getByRole("button", { name: "Auswählen", exact: true }).click();
  await expect(build).toBeHidden();
  await expect(page.locator(".catan-hand-total .catan-hand-count")).toHaveText("22");
  await expect(nav(page, "karten").locator(".catan-nav-badge")).toHaveText("1");
  await expect(nav(page, "karten")).toHaveAccessibleName("Entwicklungskarten öffnen, 1 Entwicklungskarte");
  await nav(page, "karten").click();
  await expect(menu(page, "karten").getByRole("heading", { name: "Entwicklungskarten", exact: true })).toBeVisible();
  await expect(menu(page, "karten").locator(".catan-development-choice")).toHaveCount(1);
  await nav(page, "handel").click();
  const developmentInventory = menu(page, "handel").locator(".catan-trade-development");
  await expect(developmentInventory).toHaveText("1 Entwicklungskarte");
  await expect(developmentInventory.locator("svg")).toHaveClass(/\blucide-file-badge\b/);

  await scenario(page, "poor");
  const fullscreenBorder = await page.locator(".catan-fullscreen-toggle").evaluate((tool) => getComputedStyle(tool).border);
  await expect(page.locator(".catan-hand-total")).toHaveCSS("border", fullscreenBorder);
  await nav(page, "bauen").click();
  await expect(build.locator(".catan-build-choice[aria-disabled=true]")).toHaveCount(4);
  await expect(build.locator(".catan-cost b.is-missing")).toHaveCount(11);
  await road.click({ force: true });
  await expect(road).toHaveAttribute("aria-pressed", "false");
  await expect(build.getByRole("button", { name: "Auswählen", exact: true })).toBeDisabled();

  await scenario(page, "rich");
  await nav(page, "handel").click();
  const trade = menu(page, "handel");
  await expect(trade.locator(".catan-trade-option")).toHaveCount(2);
  await expect(trade.getByRole("button", { name: /^Eigene Angebote/ })).toHaveCount(0);
  await trade.getByRole("button", { name: /^Hafen & Bank/ }).press("Enter");
  await expect(trade.getByRole("heading", { name: "Hafen & Bank", exact: true })).toBeFocused();
  await expect(trade.getByRole("button", { name: /^Du gibst \d: Holz$/ })).toHaveAccessibleDescription(/in deiner Hand/);
  await trade.getByRole("button", { name: "Einen Schritt zurück", exact: true }).press("Enter");
  await expect(trade.getByRole("heading", { name: "Handeln", exact: true })).toBeFocused();
  await scenario(page, "outgoing");
  await expect(trade.locator(".catan-trade-option")).toHaveCount(1);
  await trade.getByRole("button", { name: /^Eigene Angebote/ }).click();
  await expect(trade.getByRole("button", { name: "Zurückziehen", exact: true })).toBeVisible();
  await scenario(page, "incoming");
  await expect(trade).toBeVisible();
  const acceptTrade = trade.getByRole("button", { name: "Annehmen", exact: true });
  const rejectAction = page.getByLabel("Aktion ablehnen", { exact: true });
  await rejectAction.evaluate((input) => input.click());
  await acceptTrade.click();
  await expect(page.getByRole("alert")).toContainText("Die Aktion wurde abgelehnt");
  await expect(acceptTrade).toBeEnabled();
  await rejectAction.evaluate((input) => input.click());
  await acceptTrade.press("Enter");
  await expect(trade).toBeHidden();
  await expect(nav(page, "handel")).toHaveAttribute("aria-expanded", "false");
  await expect(nav(page, "handel")).toBeFocused();
  await scenario(page, "discard");
  await expect(nav(page, "karten")).toHaveAccessibleName("Rohstoffe abgeben, 0 Entwicklungskarten");
  await expect(nav(page, "karten").locator(".catan-nav-badge")).toHaveText("0");
  await expect(page.locator(".catan-hand-total")).toHaveAccessibleName("25 Rohstoffkarten. Jetzt 12 Karten abgeben.");
  await expect(page.locator(".catan-hand-total")).toHaveCSS("border", fullscreenBorder);
  await expect(menu(page, "karten").getByRole("heading", { name: "Rohstoffe abgeben", exact: true })).toBeVisible();

  // Close the menu to reach the island action; the header keeps the scoreboard shortcut.
  await scenario(page, "roll");
  await nav(page, "bauen").click();
  await assertStatusControls(page);
  await nav(page, "insel").click();
  const roll = page.locator(".catan-status-roll");
  await expect(roll).toHaveText("Würfeln");
  await assertUnboxedStatusMetric(roll);
  const beforeRoll = await roll.boundingBox();
  const label = await roll.getByText("Würfeln", { exact: true }).boundingBox();
  assert.ok(Math.abs(label.x + label.width / 2 - beforeRoll.x - beforeRoll.width / 2) < 1, "The roll label is centered in the dice dock");
  await page.locator(".catan-island-dock").getByRole("button", { name: "Würfeln", exact: true }).click();
  await expect(roll.getByRole("img", { name: "Würfel: 3 und 3, Summe 6", exact: true })).toBeVisible();
  await expect(roll).toHaveText("");
  await assertUnboxedStatusMetric(roll);
  assert.equal((await roll.boundingBox()).width, beforeRoll.width, "The dice dock keeps its width after a roll");
  await expect(build.getByText("Würfle zuerst.", { exact: true })).toHaveCount(0);
  await scenario(page, "rich");
  await nav(page, "bauen").click();
  await road.click();
  await nav(page, "insel").click();
  await page.locator(".catan-island-screen").getByRole("button", { name: "Zug beenden", exact: true }).click();
  await expect(page.locator(".catan-status-player-name")).toHaveText("Benjamin Alexander");
  await nav(page, "bauen").click();
  await expect(road).toHaveAttribute("aria-pressed", "false");
  await expect(build.getByText("Du kannst in deinem eigenen Zug bauen.", { exact: true })).toBeVisible();

  await scenario(page, "rich");
  await nav(page, "bauen").click();
  await build.press("Escape");
  await expect(build).toBeHidden();
  await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
  await nav(page, "bauen").click();
  await build.press("Escape");
  await expect(page.locator(".catan-play")).toHaveClass(/is-board-expanded/);
  await nav(page, "bauen").press("Escape");
  await expect(page.locator(".catan-play")).not.toHaveClass(/is-board-expanded/);
  await nav(page, "bauen").click();
  await road.click();
  await qa(page, () => page.getByRole("button", { name: "Bestand leeren", exact: true }).click());
  await nav(page, "bauen").click();
  await expect(road).toHaveAttribute("aria-pressed", "false");
  await expect(build.getByRole("button", { name: "Auswählen", exact: true })).toBeDisabled();
  await scenario(page, "rich");
  const board = page.locator(".catan-board");
  const beforeZoom = await board.getAttribute("data-zoom");
  const viewport = await page.locator(".catan-board-viewport").boundingBox();
  await page.mouse.move(viewport.x + viewport.width * .6, viewport.y + viewport.height * .45);
  await page.mouse.wheel(0, -150);
  await expect(board).not.toHaveAttribute("data-zoom", beforeZoom);
  const beforePan = await board.getAttribute("viewBox");
  await page.mouse.down();
  await page.mouse.move(viewport.x + viewport.width * .7, viewport.y + viewport.height * .55, { steps: 8 });
  await page.mouse.up();
  await expect(board).not.toHaveAttribute("viewBox", beforePan);
  await nav(page, "bauen").click();
  await expect(build).toBeVisible();
  await expect(page.locator(".catan-fullscreen-toggle")).toBeHidden();
  await build.getByRole("button", { name: "Menü schließen", exact: true }).click();
  await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
  await nav(page, "bauen").hover();
  await expect(build).toBeHidden();
  await page.mouse.move(1, 1);
  await nav(page, "bauen").click();
  await page.mouse.move(1, 1);
  await expect(build).toBeVisible();
  await expect(page.locator(".catan-fullscreen-toggle")).toBeHidden();
  await build.getByRole("button", { name: "Menü schließen", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Vollbild der Insel schließen", exact: true }).press("Enter");
  await expect(page.locator(".catan-play")).not.toHaveClass(/is-board-expanded/);
  await expect(page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true })).toBeFocused();
  await qa(page, () => page.getByLabel("Text 200%").check());
  await nav(page, "bauen").click();
  await visibleInViewport(build.getByRole("button", { name: "Auswählen", exact: true }), 390, 844);
  await visibleInViewport(page.locator(".catan-nav"), 390, 844);
  const content = await build.locator(".catan-screen-body").boundingBox();
  assert.ok(content.height >= 40, "Enlarged text still needs scrollable menu content");
  await page.screenshot({ path: `${output}390x844-large-text.png` });
  // Check the same enlarged-text menu in fullscreen.
  await build.getByRole("button", { name: "Menü schließen", exact: true }).click();
  await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
  await nav(page, "bauen").click();
  await visibleInViewport(build.getByRole("button", { name: "Auswählen", exact: true }), 390, 844);
  await visibleInViewport(page.locator(".catan-nav"), 390, 844);
  const expandedContent = await build.locator(".catan-screen-body").boundingBox();
  assert.ok(expandedContent.height >= 40, "Expanded menu remains usable with enlarged text");
  await page.screenshot({ path: `${output}390x844-expanded-large-text.png` });
  await page.setViewportSize({ width: 844, height: 390 });
  const select = build.getByRole("button", { name: "Auswählen", exact: true });
  await select.scrollIntoViewIfNeeded();
  await visibleInViewport(select, 844, 390);
  await visibleInViewport(page.locator(".catan-nav"), 844, 390);
  await page.screenshot({ path: `${output}844x390-expanded-large-text.png` });
  await page.close();
  assert.deepEqual(errors, [], "Browser errors");
  console.log("Catan menu browser checks passed: four sizes, status controls in every phase, scoreboard, normal/expanded layouts, local handoff, selection, trade, mandatory tasks, keyboard and 200% text.");
} finally {
  await browser.close();
}
