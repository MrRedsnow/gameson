// Run with tests/catan-ux-preview.mjs. Use project textures in place of personal photos.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { fixture } from "./catan-layout-browser.mjs";

const url = new URL("?initialView=map&playerPhotos&mapSeed=photos", process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002");
const jpeg = async name => "data:image/jpeg;base64," +
  await readFile(new URL(`../public/catan/ground/classic-${name}-1.jpg`, import.meta.url), "base64");
const photos = { "qa-0": await jpeg("grain"), "qa-1": await jpeg("wood"), "qa-2": "data:image/jpeg;base64,YQ==" };
const browser = await chromium.launch();
try {
  for (const [width, height] of [[320, 568], [1280, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const requests = [];
    let shared = true;
    await page.route("**/api/catan?avatars=1&lobby=PHOTOS&spectate=preview", async route => {
      requests.push(route.request().headers());
      await route.fulfill({ json: { avatars: shared ? photos : {} }, headers: { ETag: shared ? '"shared"' : '"empty"' } });
    });
    await page.goto(url.href);
    const nav = id => page.locator(`[data-catan-menu-trigger="${id}"]`).click();
    const snapshot = name => page.screenshot({ path: `.wrangler/catan-photos/${width}-${name}.png` });
    const mark = ".catan-player-photo img";
    await expect(page.locator(`.catan-status-main ${mark}`)).toHaveAttribute("src", photos["qa-0"]);
    await nav("uebersicht");
    const cards = page.locator(".catan-player-card");
    await expect(cards.locator(mark)).toHaveCount(2);
    await expect(cards.nth(1).locator(mark)).toHaveAttribute("src", photos["qa-1"]);
    await expect(cards.nth(2).locator(".catan-player-dot")).toBeVisible();
    assert.ok(await cards.evaluateAll(rows => rows.every(row => row.scrollWidth <= row.clientWidth + 1)));
    await snapshot("overview");
    await page.getByRole("button", { name: /Punktetafel/ }).click();
    await expect(page.locator(`[data-catan-scoreboard-player="qa-1"] ${mark}`)).toBeVisible();
    await snapshot("scoreboard");
    await page.keyboard.press("Escape");
    await nav("handel");
    await page.getByRole("button", { name: /^Mitspielende/ }).click();
    await expect(page.locator(`.catan-person-choice ${mark}`)).toHaveCount(1);
    await expect(page.locator(`.catan-person-choice ${mark}`)).toHaveAttribute("src", photos["qa-1"]);
    await fixture(page, "steal");
    const victims = page.locator(".catan-victim-avatar");
    await expect(victims.first().locator(mark)).toBeVisible();
    await expect(victims.nth(1)).toHaveText("C");
    await expect(victims.nth(2)).toHaveText("D");
    await snapshot("robber");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].authorization, undefined);
    shared = false;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(victims.first()).toHaveText("B");
    assert.equal(requests[1]["if-none-match"], '"shared"');
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
