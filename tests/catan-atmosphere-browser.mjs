// Run with CATAN_QA_FIXTURE=catan-atmosphere.tsx node tests/catan-ux-preview.mjs.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const baseURL = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
const output = new URL("../.wrangler/catan-atmosphere/", import.meta.url).pathname;
const sizes = [[320, 568], [390, 844], [844, 390], [1440, 1000]];
const errors = [];
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });

function monitor(page) {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", message => { if (message.text().includes("SVG-Sparansicht")) console.warn(message.text()); });
  page.on("response", (response) => { if (response.status() >= 400) errors.push(`${response.status()}: ${response.url()}`); });
}

async function qa(page, change) {
  const controls = page.locator(".qa-controls");
  if (!await controls.evaluate((element) => element.open)) await controls.locator("summary").click();
  await change();
  await controls.evaluate((element) => { element.open = false; });
}

async function zoom(page, target) {
  await page.getByRole("button", { name: "Ganze Insel anzeigen und zentrieren", exact: true }).click();
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = Number(await page.locator(".catan-board").getAttribute("data-zoom"));
    if (Math.abs(current - target) < .001) break;
    const box = await page.locator(".catan-board-viewport").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, Math.max(-600, Math.min(600, -Math.log(target / current) / .002)));
    await expect(page.locator(".catan-board-viewport")).toHaveAttribute("data-interacting", "false");
  }
  await expect.poll(async () => Number(await page.locator(".catan-board").getAttribute("data-zoom"))).toBeCloseTo(target, 3);
}

async function selectionThroughScenery(page) {
  await zoom(page, 1);
  await qa(page, () => page.getByLabel("Kartenaktion", { exact: true }).selectOption("robber"));
  const fields = page.getByRole("button", { name: /^Räuber auf Feld/ });
  const fieldIndex = await fields.evaluateAll((nodes) => nodes.findIndex((node) => {
    const rect = node.querySelector(".catan-hex-border").getBoundingClientRect();
    return node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  }));
  assert.ok(fieldIndex >= 0, "There is an unobstructed map selection beneath the decoration.");
  const target = fields.nth(fieldIndex);
  const before = Number(await page.locator("[data-qa-selections]").textContent());
  await target.locator(".catan-hex-border").click();
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-qa-selections]")).toHaveText(String(before + 1));
  await qa(page, () => page.getByLabel("Kartenaktion", { exact: true }).selectOption("road"));
  const roads = page.getByRole("button", { name: /^Straße auf Weg/ });
  const roadIndex = await roads.evaluateAll((nodes) => nodes.findIndex((node) => {
    const rect = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  }));
  assert.ok(roadIndex >= 0, "There is an unobstructed road target beneath the decoration.");
  const road = roads.nth(roadIndex);
  await road.click();
  await expect(road).toHaveAttribute("aria-pressed", "true");
  await qa(page, () => page.getByLabel("Kartenaktion", { exact: true }).selectOption(""));
}

// Observe real draws and which painted atlases are used, without instrumenting
// production code or probing a WebGL drawing buffer between presentations.
function monitorMap() {
  const stats = window.mapStats = { draws: 0, uploads: 0, binds: {} };
  const names = new WeakMap();
  const gl = WebGL2RenderingContext.prototype;
  const { texImage2D, bindTexture, drawArrays } = gl;
  gl.texImage2D = function (...args) {
    const source = args.at(-1);
    if (this.canvas.classList?.contains("catan-map-canvas")) {
      stats.uploads++;
      if (source instanceof HTMLImageElement) {
        names.set(this.getParameter(this.TEXTURE_BINDING_2D), source.src.split("/").pop());
      }
    }
    return texImage2D.apply(this, args);
  };
  gl.bindTexture = function (target, texture) {
    const asset = names.get(texture);
    if (asset) stats.binds[asset] = (stats.binds[asset] ?? 0) + 1;
    return bindTexture.call(this, target, texture);
  };
  gl.drawArrays = function (...args) {
    if (this.canvas.classList?.contains("catan-map-canvas")) stats.draws++;
    return drawArrays.apply(this, args);
  };
}

const map = page => page.locator(".catan-board-viewport");
const stats = page => page.evaluate(() => window.mapStats);
const cloud = "clouds-atlas-v1.png";
const ice = "ice-actors-v1.png";
const choose = (page, kind) => qa(page, () => page.getByLabel("Passiver Effekt", { exact: true }).selectOption(kind));
const toggle = (page, name, checked) => qa(page, () => page.getByLabel(name, { exact: true }).setChecked(checked));

async function moving(page, atlas = cloud) {
  const before = (await stats(page)).binds[atlas] ?? 0;
  await expect.poll(async () => (await stats(page)).binds[atlas] ?? 0,
    { message: "Map animation uses " + atlas }).toBeGreaterThan(before + 1);
}

async function still(page) {
  // Let a pending resize, mode change or pointer event submit its final frame.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const before = await stats(page);
  await page.waitForTimeout(250);
  assert.deepEqual(await stats(page), before, "No idle map draws or texture uploads while the scenery is suspended.");
}

async function gesturePause(page, atlas) {
  const viewport = map(page);
  const box = await viewport.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 28, y + 4);
  await expect(viewport).toHaveAttribute("data-interacting", "true");
  await still(page);
  await page.mouse.up();
  await expect(viewport).toHaveAttribute("data-interacting", "false");
  await moving(page, atlas);
}

async function preferences(page, winter) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await still(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await moving(page);
  await toggle(page, "Insel sichtbar", false);
  await still(page);
  await toggle(page, "Insel sichtbar", true);
  await moving(page);

  await toggle(page, "Wasser beleben", false);
  await moving(page); // Clouds are independent of water reflections.
  await toggle(page, "Insel beleben", false);
  await expect(page.locator(".catan-board")).toHaveAttribute("data-catan-ambient-active", "false");
  await still(page);
  await selectionThroughScenery(page);
  await still(page);

  // Restart in battery mode. Only the standing sheep should load until
  // switching back to the animated map, without remounting its canvas.
  await page.reload();
  if (winter) await toggle(page, "Winterdesign", true);
  await expect(map(page)).toHaveAttribute("data-renderer", "webgl");
  await still(page);
  const { binds } = await stats(page);
  assert.ok(binds[winter ? "ambient-atlas-winter-v1.png" : "ambient-atlas-v1.png"]);
  assert.equal(binds[cloud], undefined);
  await qa(page, async () => {
    await expect(page.getByLabel("Insel beleben", { exact: true })).not.toBeChecked();
    await expect(page.getByLabel("Wasser beleben", { exact: true })).not.toBeChecked();
  });
  await toggle(page, "Insel beleben", true);
  await moving(page);
  await toggle(page, "Wasser beleben", true);
  await moving(page);
}

async function open(width, height, missing = []) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "no-preference" });
  monitor(page);
  await page.addInitScript(monitorMap);
  for (const asset of missing) await page.route("**/catan/" + asset, route => route.abort());
  await page.goto(baseURL);
  await expect(map(page)).toHaveAttribute("data-renderer", "webgl", { timeout: 15_000 });
  await expect(page.locator(".catan-map-canvas")).toHaveCSS("pointer-events", "none");
  await expect(page.locator(".catan-map-canvas")).toHaveAttribute("aria-hidden", "true");
  return page;
}

async function setWinter(page) {
  const board = page.locator(".catan-board");
  const fitted = await board.getAttribute("viewBox");
  await toggle(page, "Winterdesign", true);
  await expect(map(page)).toHaveAttribute("data-renderer", "webgl", { timeout: 15_000 });
  await expect(board).toHaveAttribute("viewBox", fitted);
  await expect(board).toHaveAttribute("data-catan-water-enabled", "false");
}

try {
  for (const [width, height] of sizes) {
    const page = await open(width, height);
    const capture = async name => {
      // Wait out the actors' opening fade before recording reference images.
      if (!name.includes("zoom")) await page.waitForTimeout(400);
      await page.screenshot({ path: output + width + "x" + height + "-" + name + ".png" });
    };
    await moving(page);
    for (const expanded of [false, true]) {
      if (expanded) await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
      await expect(page.locator("[data-qa-expanded]")).toHaveAttribute("data-qa-expanded", String(expanded));
      for (const level of [.55, 1, 3, 6]) {
        await zoom(page, level);
        await moving(page);
        const box = await map(page).boundingBox();
        assert.ok(box.width >= width - 20 && box.height >= height - 80);
        await capture((expanded ? "fullscreen" : "normal") + "-zoom" + level);
      }
    }
    await page.getByRole("button", { name: "Vollbild der Insel schließen", exact: true }).click();
    await zoom(page, 3);
    await gesturePause(page, cloud);
    await zoom(page, 1);
    for (const [kind, atlas] of [["gull", cloud], ["sailboat", "sailboats-directions-v1.png"], ["pirate_ship", "pirate-ships-directions-v1.png"]]) {
      await choose(page, kind);
      await moving(page, atlas);
      await capture(kind);
    }
    await zoom(page, .55);
    for (const kind of ["leviathan", "sea_serpent", "desert_dust", "wind"]) {
      await choose(page, kind);
      await moving(page);
      if (width === 1440 && ["leviathan", "sea_serpent"].includes(kind)) await page.waitForTimeout(2500);
      await capture(kind);
    }
    await selectionThroughScenery(page);
    if (width === 390) await preferences(page, false);

    if (width === 390 || width === 1440) {
      await setWinter(page);
      await moving(page);
      for (const [kind, atlas] of [
        ["ore_wildlife", "wildlife-atlas-winter-v1.png"], ["forest_wildlife", "field-forest-wildlife-winter-v1.png"],
        ["ice_sailboat", ice], ["dog_sled", ice], ["ice_skater", ice],
      ]) {
        await choose(page, kind);
        await moving(page, atlas);
        await capture(kind);
      }
      await gesturePause(page, ice);
      await selectionThroughScenery(page);
      if (width === 390) await preferences(page, true);
    }
    await page.close();
  }

  // Optional images fail independently. Neither an unavailable ship nor a
  // missing winter atlas should force the entire board back to SVG.
  for (const missing of [[cloud], ["sailboats-directions-v1.png"], ["pirate-ships-directions-v1.png"]]) {
    const page = await open(390, 844, missing);
    await choose(page, "sailboat");
    if (!missing.includes("sailboats-directions-v1.png")) await moving(page, "sailboats-directions-v1.png");
    await choose(page, "pirate_ship");
    if (!missing.includes("pirate-ships-directions-v1.png")) await moving(page, "pirate-ships-directions-v1.png");
    if (!missing.includes(cloud)) await moving(page);
    assert.equal((await stats(page)).binds[missing[0]], undefined);
    await selectionThroughScenery(page);
    await page.close();
  }
  const fallback = await open(390, 844, ["ambient-atlas-winter-v1.png", "robber-winter-v1.png", ice]);
  await setWinter(fallback);
  await choose(fallback, "ice_skater");
  await moving(fallback, "ambient-atlas-v1.png");
  assert.equal((await stats(fallback)).binds[ice], undefined);
  await fallback.close();
  assert.deepEqual(errors, [], "Atmosphere fixture browser errors");
  console.log("WebGL atmosphere checks passed across four viewports, fullscreen, zoom .55–6, both seasons and both energy modes.");
} finally {
  await browser.close();
}
