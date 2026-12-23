// Local visual/regression QA: node tests/catan-ux-preview.mjs, then this script.
// A before snapshot can be supplied via CATAN_GLASS_BASELINE for protected UI comparison.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { openSettings } from "./catan-settings-helpers.mjs";
import { auditLayout, fixture } from "./catan-layout-browser.mjs";

const baseURL = new URL(process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002");
baseURL.searchParams.set("defaultMapTheme", "classic");
baseURL.searchParams.set("initialView", "map");
const output = process.env.CATAN_GLASS_OUTPUT ?? new URL("../.wrangler/catan-glass/", import.meta.url).pathname;
const baseline = process.env.CATAN_GLASS_BASELINE ? JSON.parse(await readFile(process.env.CATAN_GLASS_BASELINE, "utf8")) : null;
const browser = await chromium.launch({ headless:true });
const errors = [];
const snapshots = {};
await mkdir(output, { recursive:true });
const panel = (page, id) => page.locator(`[data-catan-menu-panel="${id}"]`);
const trigger = (page, id) => page.locator(`[data-catan-menu-trigger="${id}"]`);
const observe = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const sharedSurface = (page) => page.locator('.catan-board-viewport[data-renderer="webgl"] canvas.catan-map-canvas');
const mapReady = (page) => expect(sharedSurface(page)).toHaveCSS("opacity", "1", { timeout: 15000 });

async function protectedSnapshot(page) {
  return page.locator(".catan-play").evaluate((play) => {
    const props = ["background","backgroundColor","backgroundImage","backdropFilter","border","borderRadius","boxShadow","color","fontFamily","fontSize","fontWeight","lineHeight","padding","gap","display","gridTemplateColumns","gridTemplateRows","height","minHeight","maxHeight","width","minWidth","maxWidth","position","zIndex","overflow","transform"];
    const describe = (element) => {
      const rect = element.getBoundingClientRect(); const style = getComputedStyle(element);
      return { tag:element.tagName, classes:element.className, rect:{x:rect.x,y:rect.y,width:rect.width,height:rect.height}, styles:Object.fromEntries(props.map((prop) => [prop,style[prop]])) };
    };
    return { status:[...play.querySelectorAll(".catan-status,.catan-status *")].map(describe), nav:[...play.querySelectorAll(".catan-nav,.catan-nav *")].map(describe) };
  });
}

async function capture(page, name) {
  await observe(page);
  const snapshot = await protectedSnapshot(page);
  snapshots[name] = snapshot;
  if (baseline?.[name]) for (const region of ["status", "nav"]) {
    const original = baseline[name][region]; const current = snapshot[region];
    assert.equal(current.length, original.length, `${name}: protected ${region} structure changed`);
    for (let i = 0; i < current.length; i++) {
      // The planned quieter nav changes only its decorative border color.
      const currentStyles = { ...current[i].styles }; const originalStyles = { ...original[i].styles };
      if (region === "nav" && i === 0) {
        currentStyles.border = currentStyles.border.replace(/rgba?\([^)]+\)/g, "<nav-edge>");
        originalStyles.border = originalStyles.border.replace(/rgba?\([^)]+\)/g, "<nav-edge>");
      }
      assert.deepEqual(currentStyles, originalStyles, `${name}: protected ${region} styles changed at ${i}`);
      for (const dimension of ["x","y","width","height"]) assert.ok(Math.abs(current[i].rect[dimension] - original[i].rect[dimension]) < .1, `${name}: protected ${region} ${dimension} changed at ${i}`);
    }
  }
  await page.screenshot({ path:`${output}/${name}.png`, style:".qa-controls { visibility:hidden!important; }" });
}

async function auditWorld(page, activeMenu = null) {
  await mapReady(page);
  const result = await page.locator(".catan-world").evaluate((world) => {
    const rect = (element) => { if (!element) return null; const box = element.getBoundingClientRect(); return {left:box.left,top:box.top,right:box.right,bottom:box.bottom,width:box.width,height:box.height}; };
    const sea = world.querySelector(".catan-world-sea");
    const surface = world.querySelector("canvas.catan-map-canvas");
    const active = world.querySelector('.is-game-menu[data-state="active"]');
    const disabledControls = [...(active?.querySelectorAll('button:disabled,[aria-disabled="true"],.is-unavailable') ?? [])];
    const otherDisabledControls = disabledControls.filter((element) => !element.matches(".catan-bank-selection .catan-resource-choices button:disabled, .catan-trade-minus:disabled"));
    return {
      sea:rect(sea), surface:rect(surface), world:rect(world), hand:rect(world.querySelector(".catan-hand-bar")),
      stage:rect(world.querySelector(".catan-menu-stage")), dock:rect(world.querySelector(".catan-island-dock")),
      canvases:world.querySelectorAll(".catan-map-canvas,.catan-sea-surface").length,
      surfacePointerEvents:getComputedStyle(surface).pointerEvents, seaPointerEvents:getComputedStyle(sea).pointerEvents,
      viewportBackground:getComputedStyle(world.querySelector(".catan-board-viewport")).backgroundImage,
      active:active && {opacity:getComputedStyle(active).opacity,radius:getComputedStyle(active).borderTopLeftRadius,filter:getComputedStyle(active).backdropFilter,background:getComputedStyle(active).backgroundColor,border:getComputedStyle(active).borderTopColor,innerFilters:[...active.querySelectorAll(".catan-screen-body *")].map((element) => getComputedStyle(element).backdropFilter)},
      disabledOpacity:otherDisabledControls.map((element) => getComputedStyle(element).opacity),
    };
  });
  assert.equal(result.canvases, 1, "Sea and board share a single WebGL surface");
  for (const edge of ["left", "right", "top", "bottom"]) {
    assert.ok(Math.abs(result.surface[edge] - result.sea[edge]) <= 1, `WebGL and backdrop must share the ${edge} edge`);
  }
  assert.equal(result.surfacePointerEvents, "none", "The shared WebGL surface must not intercept input");
  assert.equal(result.seaPointerEvents, "none", "Decorative sea must not intercept input");
  assert.equal(result.viewportBackground, "none", "Map must not paint another opaque sea layer");
  for (const [name, rect] of Object.entries({world:result.world,hand:result.hand,stage:result.stage,dock:result.dock})) {
    if (!rect) continue; // A waiting player has no action dock.
    assert.ok(result.sea.left <= rect.left + 1 && result.sea.right >= rect.right - 1 && result.sea.top <= rect.top + 1 && result.sea.bottom >= rect.bottom - 1, `Shared sea does not cover ${name}`);
  }
  if (activeMenu) {
    assert.ok(result.active, `${activeMenu} must be open for its material audit`);
    assert.equal(result.active.opacity, "1", "Panel opacity must not dim content");
    assert.equal(result.active.radius, "28px", "Menus share the 28px glass radius");
    assert.match(result.active.filter, /blur\(20px\)/, "Only the shell owns the main blur");
    assert.equal(result.active.background, "rgba(7, 30, 42, 0.72)", "Menus own one dark 72% base");
    assert.equal(result.active.border, "rgba(219, 247, 245, 0.22)", "Decorative outer borders stay quiet");
    assert.ok(result.active.innerFilters.every((value) => value === "none"), "Inner menu cards never add background filters");
    assert.ok(result.disabledOpacity.every((value) => value === "1"), "Other unavailable controls retain full opacity");
  }
  return auditLayout(page, () => observe(page));
}

async function rememberWorld(page) {
  await page.evaluate(() => {
    window.glassWorld = [".catan-board", ".catan-hand-bar", ".catan-world-sea", ".catan-map-canvas"]
      .map(selector => [selector, document.querySelector(selector)]);
  });
}

async function assertPersistentWorld(page, camera, canvasBox) {
  assert.ok(await page.evaluate(() => window.glassWorld.every(([selector, element]) => element && element === document.querySelector(selector))), "Board, resources and sea must retain their DOM instances");
  assert.equal(await page.locator(".catan-board").getAttribute("viewBox"), camera.viewBox, "Opening menus must preserve the panned camera");
  assert.equal(await page.locator(".catan-board").getAttribute("data-zoom"), camera.zoom, "Opening menus must preserve zoom");
  assert.deepEqual(await page.locator(".catan-island-canvas").boundingBox(), canvasBox, "Opening menus must not resize the map");
}

async function preparePage(width, height, reducedMotion = "reduce") {
  const page = await browser.newPage({viewport:{width,height},reducedMotion});
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(baseURL.href); await expect(page.locator(".catan-board")).toBeVisible(); await page.evaluate(() => document.fonts.ready);
  await mapReady(page);
  await expect(page.locator(".catan-nav .sr-only").first()).toHaveCSS("position","absolute");
  return page;
}

try {
  for (const [width,height] of [[320,568],[390,844],[844,390],[1440,1000]]) {
    const page = await preparePage(width,height);
    for (const expanded of [false,true]) {
      if (expanded) await page.getByRole("button", {name:"Insel im Vollbild öffnen",exact:true}).click();
      await rememberWorld(page); await observe(page);
      const camera = {viewBox:await page.locator(".catan-board").getAttribute("viewBox"),zoom:await page.locator(".catan-board").getAttribute("data-zoom")};
      const canvasBox = await page.locator(".catan-island-canvas").boundingBox();
      const prefix = `${width}x${height}-${expanded ? "expanded" : "normal"}`;
      await auditWorld(page); await capture(page, `${prefix}-insel`);
      for (const id of ["karten","bauen","handel","uebersicht","einstellungen"]) {
        await trigger(page,id).click(); await observe(page);
        await auditWorld(page,id); await assertPersistentWorld(page,camera,canvasBox); await capture(page,`${prefix}-${id}`);
        await panel(page,id).getByRole("button", {name:"Menü schließen",exact:true}).click(); await observe(page);
        await assertPersistentWorld(page,camera,canvasBox); await expect(trigger(page,id)).toBeFocused();
      }
    }
    await page.close();
  }

  const page = await preparePage(390,844);
  const board = page.locator(".catan-board");
  const beforeZoom = await board.getAttribute("data-zoom");
  const viewport = await page.locator(".catan-board-viewport").boundingBox();
  await page.mouse.move(viewport.x + viewport.width * .5, viewport.y + viewport.height * .4);
  await page.mouse.wheel(0, -150);
  await expect(board).not.toHaveAttribute("data-zoom", beforeZoom);
  const fixedHand = await page.locator(".catan-hand-bar").boundingBox();
  const beforePan = await board.getAttribute("viewBox");
  await page.mouse.down();
  await page.mouse.move(viewport.x + viewport.width * .7, viewport.y + viewport.height * .55, {steps:8}); await page.mouse.up(); await observe(page);
  assert.notEqual(await board.getAttribute("viewBox"), beforePan, "Map can still be panned");
  assert.deepEqual(await page.locator(".catan-hand-bar").boundingBox(), fixedHand, "Resources remain fixed during map gestures");
  await rememberWorld(page);
  const camera = {viewBox:await page.locator(".catan-board").getAttribute("viewBox"),zoom:await page.locator(".catan-board").getAttribute("data-zoom")};
  const canvasBox = await page.locator(".catan-island-canvas").boundingBox();
  for (const id of ["bauen","karten","handel","uebersicht","einstellungen"]) {
    await trigger(page,id).click(); await observe(page); await assertPersistentWorld(page,camera,canvasBox);
    await panel(page,id).press("Escape"); await observe(page); await assertPersistentWorld(page,camera,canvasBox);
  }

  await fixture(page,"cards"); await trigger(page,"karten").click();
  const cards = panel(page,"karten");
  await expect(cards.locator(".catan-development-choice")).toHaveCount(5); await auditWorld(page,"karten"); await capture(page,"390x844-cards-filled");
  await cards.locator(".catan-development-choice").filter({hasText:"Erfindung"}).click();
  await capture(page,"390x844-card-detail");
  await cards.getByRole("button",{name:"Erfindung ausspielen",exact:true}).click();
  await capture(page,"390x844-card-resource-first"); await auditWorld(page,"karten");
  await cards.getByRole("button",{name:"Weiter: Zweiter Rohstoff",exact:true}).click();
  await capture(page,"390x844-card-resource-second");
  await cards.getByRole("button",{name:"Einen Schritt zurück",exact:true}).click();
  await cards.getByRole("button",{name:"Einen Schritt zurück",exact:true}).click();
  await cards.getByRole("button",{name:"Einen Schritt zurück",exact:true}).click();
  await cards.locator(".catan-development-choice").filter({hasText:"Siegpunkt"}).click();
  await expect(cards.getByText(/bereits in deinem Punktestand enthalten/)).toBeVisible(); await capture(page,"390x844-card-victory-disabled");

  await fixture(page,"poor"); await trigger(page,"bauen").click();
  const build = panel(page,"bauen");
  await expect(build.locator('.catan-build-choice[aria-disabled="true"]')).toHaveCount(4);
  for (const hint of await build.locator(".is-unavailable").all()) await expect(hint).toBeVisible();
  await auditWorld(page,"bauen"); await capture(page,"390x844-build-poor");
  await fixture(page,"rich"); await trigger(page,"bauen").click();
  await build.locator(".catan-build-choice").filter({has:page.locator("strong",{hasText:/^Straße$/})}).click();
  await capture(page,"390x844-build-selected");

  const trade = panel(page,"handel");
  const unavailableTradeOpacity = "0.35";
  const giveWood = trade.getByRole("button",{name:/^Du gibst \d: Holz$/});
  const receiveWood = trade.getByRole("button",{name:/^Du erhältst 1.*: Holz$/});
  const openBank = async (scenario) => {
    await fixture(page,scenario); await trigger(page,"handel").click();
    await trade.getByRole("button",{name:/^Hafen & Bank/}).click();
  };
  await openBank("poor");
  await expect(trade.locator(".catan-resource-choices button:disabled")).toHaveCount(5);
  await expect(giveWood).toHaveCSS("filter","grayscale(1)");
  await expect(giveWood).toHaveCSS("opacity",unavailableTradeOpacity);
  await expect(receiveWood).toHaveCSS("opacity","1");
  await expect(trade.getByRole("button",{name:"Tausch bestätigen"})).toBeDisabled();
  await openBank("empty-bank");
  await expect(trade.locator(".catan-resource-choices:last-child button:disabled")).toHaveCount(5);
  await expect(receiveWood).toHaveCSS("opacity",unavailableTradeOpacity);
  await expect(giveWood).toBeEnabled();
  await expect(giveWood).toHaveCSS("opacity","1");
  await openBank("rich");
  await trade.getByRole("button",{name:/^Du gibst \d: Erz$/}).click();
  await receiveWood.click();
  await expect(trade.locator(".catan-trade-result > div > span > strong")).toHaveText(["Erz","Holz"]);
  await auditWorld(page,"handel"); await capture(page,"390x844-trade-bank");
  await trade.getByRole("button",{name:"Einen Schritt zurück",exact:true}).click();
  await trade.locator(".catan-trade-option").filter({hasText:"Mitspielende"}).click();
  await capture(page,"390x844-trade-recipients"); await trade.locator(".catan-person-choice").first().click();
  await trade.getByRole("button",{name:"Holz: Minus",exact:true}).click();
  await trade.getByRole("button",{name:"Erz: Plus",exact:true}).click();
  await trigger(page,"karten").click(); await trigger(page,"handel").click();
  // Closing Handel clears unsent amounts, even when choosing the same recipient.
  await trade.getByRole("button",{name:/^Mitspielende/}).click();
  await trade.getByRole("button",{name:/^An alle schicken/}).click();
  await expect(trade.getByRole("heading",{name:"Angebot an alle",exact:true})).toBeVisible();
  const loss = trade.getByLabel("Holz: Tauschmenge",{exact:true});
  const gain = trade.getByLabel("Erz: Tauschmenge",{exact:true});
  await expect(loss).toHaveText("0");
  await expect(gain).toHaveText("0");
  await trade.getByRole("button",{name:"Holz: Minus",exact:true}).click();
  await trade.getByRole("button",{name:"Erz: Plus",exact:true}).click();
  await expect(loss).toHaveText("−1");
  await expect(gain).toHaveText("+1");
  assert.ok(Number(await loss.evaluate((element) => getComputedStyle(element).fontWeight)) >= 700, "Trade loss is bold");
  assert.ok(Number(await gain.evaluate((element) => getComputedStyle(element).fontWeight)) >= 700, "Trade gain is bold");
  const lossColor = await loss.evaluate((element) => getComputedStyle(element).color);
  const gainColor = await gain.evaluate((element) => getComputedStyle(element).color);
  assert.notEqual(lossColor, gainColor, "Trade loss and gain have distinct colors");
  await auditWorld(page,"handel"); await capture(page,"390x844-trade-compose");
  await page.getByRole("button",{name:"Bestand leeren",exact:true,includeHidden:true}).evaluate((button) => button.click());
  const woodMinus = trade.getByRole("button",{name:"Holz: Minus",exact:true});
  await expect(woodMinus).toBeDisabled();
  await expect(woodMinus).toHaveCSS("opacity",unavailableTradeOpacity);
  const oreMinus = trade.getByRole("button",{name:"Erz: Minus",exact:true});
  await expect(oreMinus).toHaveCSS("opacity","1");
  await oreMinus.click();
  await expect(gain).toHaveText("0");
  await expect(oreMinus).toBeDisabled();
  await expect(oreMinus).toHaveCSS("opacity",unavailableTradeOpacity);
  await expect(trade.getByRole("button",{name:"Erz: Plus",exact:true})).toHaveCSS("opacity","1");
  await auditWorld(page,"handel");

  for (const scenario of ["incoming","outgoing","discard","setup","robber","steal"]) {
    await fixture(page,scenario);
    if (scenario === "incoming" && !await trade.isVisible()) await trigger(page,"handel").click();
    if (scenario === "discard" && !await cards.isVisible()) await trigger(page,"karten").click();
    if (scenario === "outgoing") { await trigger(page,"handel").click(); await trade.getByRole("button",{name:/^Eigene Angebote/}).click(); }
    await auditWorld(page,["incoming","outgoing"].includes(scenario) ? "handel" : scenario === "discard" ? "karten" : null);
    await capture(page,`390x844-${scenario}`);
  }

  await fixture(page,"history");
  const settings = await openSettings(page);
  const ambient = settings.getByLabel("Lebendige Insel",{exact:true});
  await expect(ambient).toHaveCount(0);
  await settings.locator('[data-catan-view-option="simple"]').click();
  await expect(ambient).toBeChecked();
  const ambientSequence = await page.locator(".catan-play").getAttribute("data-catan-sequence");
  await ambient.uncheck(); await expect(ambient).not.toBeChecked();
  await ambient.check(); await expect(ambient).toBeChecked();
  await expect(page.locator(".catan-play")).toHaveAttribute("data-catan-sequence",ambientSequence);
  const ambientCard = settings.locator(".catan-ambient-preference").filter({ has: page.getByRole("checkbox",{name:"Lebendige Insel",exact:true}) });
  await ambientCard.scrollIntoViewIfNeeded();
  assert.equal(await ambientCard.evaluate((element) => getComputedStyle(element).borderRadius),"16px","Ambient preference shares the inner glass card material");
  await capture(page,"390x844-settings-ambient-preference");
  await settings.locator('[data-catan-view-option="map"]').click();
  await expect(ambient).toHaveCount(0);
  await trigger(page,"uebersicht").click();
  await expect(settings).toBeHidden();
  const overview = panel(page,"uebersicht");
  await expect(overview.locator("select, input[type=checkbox], [data-catan-view-option]")).toHaveCount(0);
  await overview.getByRole("button",{name:"Spielverlauf",exact:true}).click();
  assert.ok(await overview.locator(".catan-log-entry").count() >= 60, "History fixture retains every long log entry");
  assert.ok(await overview.locator(".catan-screen-body").evaluate((element) => element.scrollHeight > element.clientHeight), "Long histories have scrollable content");
  await capture(page,"390x844-overview-history");
  await overview.getByRole("button",{name:"Einen Schritt zurück",exact:true}).click();
  await overview.getByRole("button",{name:"Spielregeln & Baukosten",exact:true}).click();
  await overview.locator(".catan-rule-section").filter({hasText:"Die ersten Siedlungen"}).locator("summary").click();
  await auditWorld(page,"uebersicht"); await capture(page,"390x844-overview-rules");

  for (const [width,height] of [[320,568],[390,844],[844,390],[1440,1000]]) for (const expanded of [false,true]) {
    await page.setViewportSize({width,height}); await fixture(page,"cards",true);
    if (expanded) await page.getByRole("button",{name:"Insel im Vollbild öffnen",exact:true}).click();
    for (const id of ["karten","bauen","handel","uebersicht","einstellungen"]) {
      await trigger(page,id).click(); await observe(page); await auditWorld(page,id);
      await capture(page,`${width}x${height}-${expanded ? "expanded" : "normal"}-${id}-text200`);
      const actions = panel(page,id).locator(".catan-screen-actions");
      if (await actions.count()) {
        await actions.scrollIntoViewIfNeeded(); await observe(page); await auditWorld(page,id);
        const actionBox = await actions.boundingBox();
        assert.ok(actionBox.y >= 0 && actionBox.y + actionBox.height <= height + 1,"Enlarged-text menu actions remain reachable by scrolling");
        await capture(page,`${width}x${height}-${expanded ? "expanded" : "normal"}-${id}-actions-text200`);
      }
      await panel(page,id).getByRole("button",{name:"Menü schließen",exact:true}).focus();
      await expect(panel(page,id).getByRole("button",{name:"Menü schließen",exact:true})).toBeFocused();
      await observe(page); await auditWorld(page,id);
      await panel(page,id).getByRole("button",{name:"Menü schließen",exact:true}).click();
    }
  }
  await page.close();

  const fallback = await preparePage(390,844,"no-preference");
  await expect(fallback.locator(".catan-board")).toHaveAttribute("data-catan-water-enabled","true");
  await sharedSurface(fallback).evaluate(canvas => { window.activeSea = canvas; });
  const world = await fallback.locator(".catan-world").boundingBox(); const hand = await fallback.locator(".catan-hand-bar").boundingBox();
  const seaClip = {x:world.x + 1,y:hand.y + hand.height + 10,width:8,height:64};
  const seaFrame = await fallback.screenshot({clip:seaClip});
  await fallback.waitForTimeout(300);
  assert.notDeepEqual(await fallback.screenshot({clip:seaClip}),seaFrame,"Shared sea waves remain animated");
  await capture(fallback,"390x844-glass-active-sea");
  await trigger(fallback,"handel").click();
  const activeTrade = panel(fallback,"handel");
  await activeTrade.locator(".catan-trade-option").filter({hasText:"Hafen & Bank"}).click();
  await fallback.evaluate(() => {
    const selector = ".catan-resource-flights, .catan-resource-flight";
    let flightMounted = false;
    const observer = new MutationObserver((records) => {
      flightMounted ||= records.some(({ addedNodes }) => Array.from(addedNodes).some((node) => (
        node instanceof Element && (node.matches(selector) || node.querySelector(selector))
      )));
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.finishTradeObservation = () => {
      observer.disconnect();
      return flightMounted;
    };
  });
  await activeTrade.getByRole("button",{name:"Tausch bestätigen",exact:true}).click();
  await expect(fallback.locator('.catan-hand-resource[data-catan-resource="wood"] .catan-hand-loss')).toBeVisible();
  await expect(fallback.locator('.catan-hand-resource[data-catan-resource="brick"] .catan-hand-gain')).toBeVisible();
  const total = fallback.locator(".catan-hand-total");
  await expect(total.locator(".catan-hand-count")).toHaveText("22");
  await expect(total.locator(".catan-hand-feedback")).toHaveCount(0);
  assert.equal(await fallback.evaluate(() => window.finishTradeObservation()), false, "A trade updates the hand without launching resource icons");
  await expect(activeTrade).toBeVisible();
  assert.ok(await sharedSurface(fallback).evaluate(canvas => canvas === window.activeSea), "Confirmed loss/gain feedback retains the active sea");
  await auditWorld(fallback,"handel"); await capture(fallback,"390x844-glass-active-gain-loss");
  await trigger(fallback,"bauen").click();
  await fallback.addStyleTag({content:'.catan-world { --catan-glass-background:#0c303f!important; } .catan-world .is-game-menu { --catan-glass-background:#071e2a!important; } .catan-world :is(.is-game-menu,.catan-island-dock) { backdrop-filter:none!important; -webkit-backdrop-filter:none!important; }'});
  assert.equal(await panel(fallback,"bauen").evaluate((element) => getComputedStyle(element).backdropFilter), "none");
  assert.equal(await panel(fallback,"bauen").evaluate((element) => getComputedStyle(element).backgroundColor), "rgb(7, 30, 42)", "Filter fallback uses an opaque dark surface");
  await auditLayout(fallback,()=>observe(fallback)); await capture(fallback,"390x844-glass-no-filter");
  await fallback.emulateMedia({reducedMotion:"reduce"}); await observe(fallback);
  assert.ok(await panel(fallback,"bauen").evaluate((element) => [element,...element.querySelectorAll("button")].every((node) => getComputedStyle(node).transitionDuration.split(",").every((value) => parseFloat(value) <= .01))), "Reduced motion removes menu transitions");
  await capture(fallback,"390x844-glass-reduced-motion"); await fallback.close();
  assert.deepEqual(errors,[],"Browser errors");
  await writeFile(`${output}/protected-after.json`,JSON.stringify(snapshots,null,2));
  console.log(`Catan glass checks passed: ${Object.keys(snapshots).length} screenshots, protected status/nav${baseline ? " compared to before" : " captured"}, one continuous sea, stable camera/DOM, menu clearance, subviews, 200% text, landscape and fallback.`);
} finally { await browser.close(); }
