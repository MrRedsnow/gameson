// Run against the local Catan UX preview after building.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { fixture } from "./catan-layout-browser.mjs";
import { openSettings, selectView, settingsPanel } from "./catan-settings-helpers.mjs";

const baseURL = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
const output = new URL("../.wrangler/catan-3d/", import.meta.url).pathname;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const track = page => {
  page.on("pageerror", error => { errors.push(error.message); console.error(error); });
  page.on("console", event => {
    if (event.type() === "error" && !event.text().includes("Failed to load resource")) errors.push(event.text());
    if (event.text().includes("3D-Insel")) console.warn(event.text());
  });
};
const button = page => page.locator("[data-catan-view]");
const board = page => page.locator(".catan-board");
const canvas = page => page.locator(".catan-scene canvas");
const shot = (page, name) => page.screenshot({path: output + name + ".png", style: ".qa-controls{display:none!important}"});
async function ready(page, mode) {
  await expect(button(page)).toHaveAttribute("data-catan-view", mode);
  await expect(button(page)).toHaveAttribute("aria-busy","false",{timeout:20000});
  if (mode === "map" || mode === "battery") await expect(canvas(page)).toHaveCount(0);
  else {
    await expect(board(page)).toHaveAttribute("data-catan-3d","true");
    await expect(canvas(page)).toBeVisible();
  }
}

async function start(page, mode = "detailed") {
  await ready(page,"map");
  await selectView(page, mode);
  await ready(page, mode);
}

async function selectWithKeyboard(page, mode, key) {
  const panel = settingsPanel(page);
  await button(page).press(key);
  await expect(panel).toBeFocused();
  const option = panel.locator(`[data-catan-view-option="${mode}"]`);
  await option.press(key);
  await expect(option).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(button(page)).toBeFocused();
}

async function newGameInSimpleView(page, scenario) {
  const previous = await button(page).getAttribute("data-catan-view");
  await fixture(page,scenario);
  await expect(button(page)).toHaveAttribute("data-catan-view", previous);
  await selectView(page, "simple");
  await ready(page,"simple");
}

async function play(width,height,tier,theme) {
  const page = await browser.newPage({viewport:{width,height}, hasTouch:true});
  page.setDefaultTimeout(9000);
  track(page);
  const grounds = [];
  page.on("request",r=>{if(r.url().includes("/ground/")) grounds.push(r.url())});
  await page.goto(baseURL + "?mapSeed=island&defaultMapTheme=" + theme + "&islandTier=" + tier);
  await ready(page,"detailed");
  const count = await page.locator(".catan-hex-border").count();
  assert.equal(count,{"3-4":19,"5-6":29,"7-8":43}[tier]);
  const sequence = await page.locator(".catan-play").getAttribute("data-catan-sequence");
  assert.ok(grounds.length >= 6 && grounds.every(path => path.includes("/"+theme+"-")));
  await expect(page.locator(".catan-token")).toHaveCount(count-1);
  await expect(page.locator(".catan-harbor-label")).toHaveCount({19:9,29:11,43:15}[count]);
  const harbors = await page.locator(".catan-harbor").evaluateAll(nodes => nodes.map(n=>n.getAttribute("data-catan-harbor")));
  const {width: diameter} = await page.locator(".catan-token-size circle").first().boundingBox();
  assert.ok(diameter >= 14, "The smallest overview tokens must remain readable.");
  await shot(page,theme+"-"+count);
  // Zoom and pan over the projected map, then switch views without losing the camera.
  const box = await board(page).boundingBox();
  const x = box.x+box.width*.5, y = box.y+box.height*.52;
  await page.mouse.move(x,y);
  await page.mouse.wheel(0,-460);
  await expect(board(page)).not.toHaveAttribute("data-zoom","1");
  await page.mouse.down();
  await page.mouse.move(x-box.width*.23,y+box.height*.10,{steps:5});
  await page.mouse.up();
  await expect(page.locator(".catan-board-viewport")).toHaveAttribute("data-interacting","false");
  await shot(page,theme+"-"+count+"-near");
  const frame = await board(page).getAttribute("viewBox");
  await selectWithKeyboard(page, "simple", "Space");
  await ready(page,"simple");
  await expect(board(page)).toHaveAttribute("viewBox",frame);
  await shot(page,theme+"-"+count+"-simple");
  if (tier === "3-4") {
    await page.getByRole("button",{name:"Insel im Vollbild öffnen",exact:true}).click();
    await expect(page.locator(".catan-play")).toHaveClass(/is-board-expanded/);
    await page.locator(".catan-fullscreen-toggle").click();
    await expect(board(page)).toHaveAttribute("viewBox",frame);
  }
  await selectWithKeyboard(page, "map", "Enter");
  await ready(page,"map");
  await expect(page.locator("[data-catan-ground]")).not.toHaveAttribute("transform",/.+/);
  await expect(board(page)).toHaveAttribute("viewBox",frame);
  await expect(page.locator(".catan-play")).toHaveAttribute("data-catan-sequence",sequence);
  // Compare identical game states in the other season, with both renderers.
  await page.getByRole("button",{name:"Ganze Insel anzeigen und zentrieren",exact:true}).click();
  const other = theme === "classic" ? "winter" : "classic";
  await page.locator(".qa-controls summary").click();
  await page.getByLabel("Kartendesign der Lobby").selectOption(other);
  await page.locator(".qa-controls summary").click();
  // Switching back to 2D before the load starts must skip the new season's textures.
  await ready(page,"map");
  const settings = await openSettings(page);
  await settings.evaluate(async panel => {
    for (const mode of ["battery", "detailed", "simple", "map"]) {
      panel.querySelector(`[data-catan-view-option="${mode}"]`).click();
      await Promise.resolve();
    }
  });
  await settings.getByRole("button", { name: "Menü schließen", exact: true }).click();
  await ready(page,"map");
  await page.waitForTimeout(300);
  assert.ok(grounds.every(path => path.includes("/"+theme+"-")));
  await start(page);
  await shot(page,other+"-"+count);
  await selectView(page, "simple");
  await ready(page,"simple");
  await shot(page,other+"-"+count+"-simple");
  assert.deepEqual(await page.locator(".catan-harbor").evaluateAll(nodes => nodes.map(n=>n.getAttribute("data-catan-harbor"))),harbors);
  await selectView(page, "map");
  await ready(page,"map");
  if (tier === "3-4") {
    await start(page, "simple");
    await page.locator('[data-catan-menu-trigger="bauen"]').click();
    const menu = page.locator('[data-catan-menu-panel="bauen"]');
    await menu.locator(".catan-build-choice").filter({has:page.locator("strong",{hasText:/^Stadt$/})}).click();
    await menu.getByRole("button",{name:"Stadt ausbauen",exact:true}).click();
    const city = page.getByRole("button",{name:/^Stadt auf Kreuzung/}).first();
    // The projected roof extends above the circular construction marker.
    const roof = await city.locator(".catan-vertex-target").evaluate(circle => {
      const {x,y} = new DOMPoint(circle.cx.baseVal.value, circle.cy.baseVal.value - 32).matrixTransform(circle.getScreenCTM());
      return {x,y};
    });
    await page.touchscreen.tap(roof.x,roof.y);
    await expect(city).toHaveAttribute("aria-pressed","true");
    await expect(page.locator(".catan-tower-hit-area")).toHaveCount(1);
    await page.getByRole("button",{name:"Bauen bestätigen",exact:true}).click();
    const built = page.getByRole("button",{name:/^Besitzer ansehen: Stadt/});
    await expect(built).toHaveCount(1);
    await page.getByRole("button",{name:/^Besitzer ansehen: Siedlung/}).first().press("Enter");
    await expect(built).toHaveAttribute("aria-expanded","false");
    const flag = await built.locator(".catan-tower-hit-area").boundingBox();
    await page.touchscreen.tap(flag.x + flag.width * .4, flag.y + flag.height * .18);
    await expect(built).toHaveAttribute("aria-expanded","true");
  }
  await newGameInSimpleView(page,"setup");
  const targets = page.locator("[data-catan-build-target]");
  const point = await targets.evaluateAll(nodes => nodes.map((node,index)=>{
    const circle = node.querySelector(".catan-vertex-target");
    const {x,y,width,height} = circle.getBoundingClientRect();
    return {x:x+width/2,y:y+height/2,index};
  }).find(p=>document.elementFromPoint(p.x,p.y)?.closest("[data-catan-build-target]")));
  assert.ok(point);
  await page.touchscreen.tap(point.x,point.y);
  await expect(targets.nth(point.index)).toHaveAttribute("aria-pressed","true");
  await selectView(page, "map");
  await ready(page,"map");
  await expect(targets.nth(point.index)).toHaveAttribute("aria-pressed","true");
  await start(page);
  await page.getByRole("button",{name:"Bauen bestätigen",exact:true}).click();
  await expect(page.locator("[data-catan-building-target]")).toHaveCount(1);
  const road = page.getByRole("button",{name:/^Straße auf Weg/}).first();
  await road.press("Enter");
  await expect(road).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"Bauen bestätigen",exact:true}).click();
  await expect(road).toHaveCount(0);
  await newGameInSimpleView(page,"robber");
  const robber = page.getByRole("button",{name:/^Räuber auf Feld .*Wald/}).first();
  await robber.press("Enter");
  await expect(robber).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"Räuber versetzen",exact:true}).click();
  await expect(robber).toHaveCount(0);
  await page.close();
  console.log("3D, Zoom, Wechsel, Siedlung, Straße und Räuber geprüft", {width,height,tier,theme});
}

async function fallback() {
  const page = await browser.newPage();
  track(page);
  await page.addInitScript(()=>{
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type,...options) {
      return type === "webgl2" ? null : getContext.call(this,type,...options);
    };
  });
  await page.goto(baseURL);
  await expect(page.getByText(/Dieses Gerät unterstützt 3D nicht/)).toBeVisible();
  await ready(page,"map");
  assert.equal(await page.evaluate(() => localStorage.getItem("catan-island-view")), null);
  const settings = await openSettings(page);
  await expect(settings.locator("[data-catan-view-option]")).toHaveCount(2);
  await selectView(page, "battery");
  await ready(page,"battery");
  await expect(button(page)).toHaveAccessibleName("Einstellungen öffnen");
  await selectView(page, "map");
  await ready(page,"map");
  await expect(page.getByText(/Dieses Gerät unterstützt 3D nicht/)).toHaveCount(0);
  await page.close();
  const retry = await browser.newPage();
  track(retry);
  await retry.route("**/ground/**",route=>route.abort());
  await retry.goto(baseURL);
  await expect(retry.getByText(/3D ist gerade nicht verfügbar/)).toBeVisible({timeout:15000});
  await ready(retry,"map");
  assert.equal(await retry.evaluate(() => localStorage.getItem("catan-island-view")), null);
  await retry.unroute("**/ground/**");
  await start(retry, "simple");
  await canvas(retry).evaluate(c=>c.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
  await ready(retry,"map");
  assert.equal(await retry.evaluate(() => localStorage.getItem("catan-island-view")), "simple");
  await fixture(retry, "setup");
  await ready(retry,"simple");
  await retry.close();
}
try {
  await play(1440,1000,"3-4","classic");
  await play(390,844,"7-8","winter");
  await play(844,390,"5-6","classic");
  await fallback();
  assert.deepEqual(errors,[]);
  console.log("Ausfall und erneutes Laden geprüft.");
} finally {
  await browser.close();
}
